/**
 * bot.js: Bengi duyurularını WhatsApp Topluluğu'nun duyuru grubuna atar.
 *
 * Nasıl çalışır: birkaç dakikada bir uye.bengi.org.tr/api/genel/duyurular.php'ye bakar
 * (anahtarsız, yalnız yayındaki duyurular; bengi.org.tr'nin gösterdiğinin aynısı).
 * Daha önce atmadığı bir duyuru görünce metnini (sunucunun hazırladığı `whatsapp_metni`)
 * ve varsa görselini tek gruba yollar. Gönderdiklerini veri klasöründeki durum.json'da tutar.
 * İlk açılışta o an yayında olan duyuruları "gönderildi" sayar, eskileri gruba boca etmez.
 *
 * Komutlar (ayrıntı README.md):
 *   node --env-file=.env bot.js           botu çalıştırır (ilk seferde QR ya da eşleştirme kodu verir)
 *   node --env-file=.env bot.js gruplar   bağlanır, numaranın gruplarını kimlikleriyle yazar, çıkar
 *   node --env-file=.env bot.js dene      WhatsApp'a bağlanmaz, şu an neyin gideceğini ekrana yazar
 *   node --env-file=.env bot.js tektur    tek tur: yeni duyuru yoksa WhatsApp'a hiç bağlanmadan çıkar,
 *                                          varsa bağlanır, gönderir, çıkar (Plesk zamanlanmış görevi için)
 *
 * Çıkış kodu 2: insan gerekiyor (ayar eksik, oturum kapandı, başka kopya açık); systemd
 * bu kodla yeniden başlatmaz (RestartPreventExitStatus=2), yoksa boşuna döner durur.
 *
 * Gayriresmi bir kütüphane (Baileys) kullanır: WhatsApp'ın kurallarına aykırıdır, numara
 * kapatılabilir. Yalnız yan numarayla kullan.
 */
import { mkdir, open, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import makeWASocket, { areJidsSameUser, Browsers, DisconnectReason, useMultiFileAuthState } from 'baileys';
import pino from 'pino';
import qrcode from 'qrcode-terminal';

const env = process.env;
const AYAR = {
    api: env.DUYURU_API || 'https://uye.bengi.org.tr/api/genel/duyurular.php',
    grup: (env.WHATSAPP_GRUP || '').trim(),
    aralikDk: Math.max(1, Number(env.KONTROL_ARALIGI_DK || 5)),
    turBasinaEnFazla: Math.max(1, Number(env.TUR_BASINA_EN_FAZLA || 3)),
    gorselGonder: env.GORSEL_GONDER !== '0',
    veriKlasoru: env.VERI_KLASORU || join(homedir(), '.bengi-whatsapp-bot'),
    eslestirmeNumarasi: (env.ESLESTIRME_NUMARASI || '').replace(/\D/g, ''),
};
const OTURUM = join(AYAR.veriKlasoru, 'oturum');
const DURUM = join(AYAR.veriKlasoru, 'durum.json');
const komut = process.argv[2] || 'calis';

const yaz = (...a) => console.log(new Date().toISOString().replace('T', ' ').slice(0, 19), ...a);
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- Durum: hangi duyurular gönderildi ---------- */

async function durumOku() {
    try {
        const d = JSON.parse(await readFile(DURUM, 'utf8'));
        return { ilk: false, gonderilenler: new Set((d.gonderilenler || []).map(Number)) };
    } catch (h) {
        if (h.code === 'ENOENT') return { ilk: true, gonderilenler: new Set() };
        throw new Error(`durum.json okunamadı (${h.message}). Elle bozulduysa sil: bot o anki duyuruları gönderilmiş sayıp baştan başlar.`);
    }
}

async function durumYaz(gonderilenler) {
    await mkdir(AYAR.veriKlasoru, { recursive: true, mode: 0o700 });
    const liste = [...gonderilenler].slice(-500); // en yeni 500 yeter
    const gecici = DURUM + '.yeni';
    await writeFile(gecici, JSON.stringify({ gonderilenler: liste, guncellendi: new Date().toISOString() }, null, 2));
    await rename(gecici, DURUM);
}

/* ---------- Duyuruları çekmek ---------- */

/** Sunucu eskiyse (whatsapp_metni yoksa) kaba bir düz metin. */
function yedekMetin(d) {
    const govde = String(d.govde_html || '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
        .replace(/\n{3,}/g, '\n\n').trim();
    return `*${String(d.baslik || '').trim()}*` + (govde ? `\n\n${govde}` : '');
}

async function duyurulariCek() {
    const yanit = await fetch(AYAR.api, {
        headers: { 'User-Agent': 'BengiWhatsAppBot/1.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(20000),
    });
    if (!yanit.ok) throw new Error(`API ${yanit.status} döndü`);
    const json = await yanit.json();
    if (!json.ok || !Array.isArray(json.veri?.duyurular)) throw new Error('API yanıtı beklenen biçimde değil');
    return json.veri.duyurular
        .filter((d) => Number.isInteger(d.id))
        .map((d) => ({ ...d, metin: (d.whatsapp_metni || yedekMetin(d)).slice(0, 60000) }))
        /* eskiden yeniye, grupta yayın sırasıyla görünsün */
        .sort((a, b) => String(a.yayin_tarihi || '').localeCompare(String(b.yayin_tarihi || '')) || a.id - b.id);
}

/* ---------- WhatsApp bağlantısı ---------- */

function grupKimligiDogruMu(jid) {
    return /^[0-9-]+@g\.us$/.test(jid);
}

async function baglan({ hazirOlunca, kapaninca }) {
    await mkdir(OTURUM, { recursive: true, mode: 0o700 });
    const { state, saveCreds } = await useMultiFileAuthState(OTURUM);
    if (!state.creds.me && !process.stdout.isTTY) {
        /* systemd altında QR'ı kimse göremez; eşleştirme terminalden yapılır */
        yaz('Numara henüz bağlı değil. Önce terminalde "npm run gruplar" ile eşleştir, sonra servisi başlat.');
        process.exit(2);
    }
    let kodIstendi = false;

    const sock = makeWASocket({
        auth: state,
        logger: pino({ level: env.KUTUPHANE_GUNLUGU || 'silent' }),
        browser: Browsers.ubuntu('Bengi Duyuru'),
        markOnlineOnConnect: false, // telefondaki bildirimler susmasın
        syncFullHistory: false, // eski mesajları istemez; varsayılan senkron kalır (LID eşleşmeleri için gerekli)
    });
    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
        if (qr) {
            if (AYAR.eslestirmeNumarasi && !kodIstendi) {
                kodIstendi = true;
                try {
                    const kod = await sock.requestPairingCode(AYAR.eslestirmeNumarasi);
                    yaz(`Eşleştirme kodu: ${kod}`);
                    yaz('Yan numaranın telefonunda: WhatsApp > Bağlı cihazlar > Cihaz bağla > "Telefon numarasıyla bağla" ve bu kodu gir.');
                } catch (h) {
                    yaz('Eşleştirme kodu alınamadı, QR ile dene:', h.message);
                }
            } else if (!AYAR.eslestirmeNumarasi) {
                yaz('Yan numaranın telefonunda: WhatsApp > Bağlı cihazlar > Cihaz bağla, sonra bu QR\'ı okut:');
                qrcode.generate(qr, { small: true });
            }
        }
        if (connection === 'open') {
            yaz(`Bağlandı: ${sock.user?.id ?? 'bilinmeyen numara'}`);
            await hazirOlunca(sock);
        }
        if (connection === 'close') {
            const kod = lastDisconnect?.error?.output?.statusCode;
            kapaninca(kod);
        }
    });
    return sock;
}

/* ---------- Gönderme (sürekli mod ve tek tur ortak) ---------- */

async function gonder(sock, grup, yeni, durum) {
    for (const d of yeni) {
        let gitti = false;
        if (d.gorsel && AYAR.gorselGonder) {
            try {
                await sock.sendMessage(AYAR.grup, { image: { url: d.gorsel }, caption: d.metin });
                gitti = true;
            } catch (h) {
                yaz(`#${d.id} görselle gitmedi, yalnız metin deneniyor:`, h.message);
            }
        }
        if (!gitti) await sock.sendMessage(AYAR.grup, { text: d.metin });
        durum.gonderilenler.add(d.id);
        await durumYaz(durum.gonderilenler);
        yaz(`#${d.id} "${d.baslik}" → ${grup.subject}`);
        await bekle(4000 + Math.random() * 4000); // art arda yağdırmasın
    }
}

/* ---------- Komutlar ---------- */

async function gruplariListele() {
    await baglan({
        hazirOlunca: async (sock) => {
            const gruplar = Object.values(await sock.groupFetchAllParticipating());
            const benler = [sock.user?.id, sock.user?.lid].filter(Boolean);
            const benMiyim = (p) => benler.some((b) => areJidsSameUser(p.id, b) || (p.phoneNumber && areJidsSameUser(p.phoneNumber, b)) || (p.lid && areJidsSameUser(p.lid, b)));
            yaz(`${gruplar.length} grup bulundu. WHATSAPP_GRUP'a yazacağın kimlik soldaki:`);
            for (const g of gruplar.sort((a, b) => a.subject.localeCompare(b.subject, 'tr'))) {
                const ben = g.participants.find(benMiyim);
                const etiket = [
                    g.isCommunity && 'topluluk (buraya yazılmaz)',
                    g.isCommunityAnnounce && 'TOPLULUK DUYURU GRUBU',
                    g.announce && !g.isCommunityAnnounce && 'yalnız yöneticiler yazar',
                    ben?.admin ? 'sen yöneticisin' : (g.announce ? 'sen yönetici DEĞİLSİN' : null),
                ].filter(Boolean).join(', ');
                console.log(`  ${g.id}  ${g.subject}${etiket ? `  [${etiket}]` : ''}`);
            }
            await sock.end(undefined);
            process.exit(0);
        },
        kapaninca: (kod) => {
            if (kod === DisconnectReason.restartRequired) return gruplariListele(); // ilk eşleşmeden sonra olağan
            yaz('Bağlantı kapandı, kod:', kod);
            process.exit(1);
        },
    });
}

async function dene() {
    const { ilk, gonderilenler } = await durumOku();
    const duyurular = await duyurulariCek();
    yaz(`API'de yayında ${duyurular.length} duyuru var.`);
    if (ilk) yaz('Henüz durum.json yok: bot ilk açılışta bunların hepsini gönderilmiş sayar, hiçbirini atmaz.');
    const yeni = ilk ? [] : duyurular.filter((d) => !gonderilenler.has(d.id));
    yaz(`Gönderilecek: ${yeni.length} (turda en fazla ${AYAR.turBasinaEnFazla})`);
    for (const d of yeni.slice(0, AYAR.turBasinaEnFazla)) {
        console.log(`\n----- #${d.id}${d.gorsel && AYAR.gorselGonder ? ` (görsel: ${d.gorsel})` : ''} -----\n${d.metin}`);
    }
}

async function calis() {
    if (!grupKimligiDogruMu(AYAR.grup)) {
        console.error('WHATSAPP_GRUP eksik ya da yanlış (biçim: 1203630...@g.us). Önce "npm run gruplar" ile kimliği bul.');
        process.exit(2);
    }
    let durum = await durumOku();
    if (durum.ilk) {
        const mevcut = await duyurulariCek();
        durum = { ilk: false, gonderilenler: new Set(mevcut.map((d) => d.id)) };
        await durumYaz(durum.gonderilenler);
        yaz(`İlk açılış: şu an yayında olan ${mevcut.length} duyuru gönderilmiş sayıldı, bundan sonrakiler gidecek.`);
    }

    let sock = null;
    let hazir = false;
    let calisiyor = false;
    let bekleme = 5000;

    async function tur() {
        if (!hazir || calisiyor) return;
        calisiyor = true;
        try {
            let grup;
            try {
                grup = await sock.groupMetadata(AYAR.grup);
            } catch (h) {
                yaz('Grup okunamadı, bu tur atlandı (numara grupta mı?):', h.message);
                return;
            }
            const duyurular = await duyurulariCek();
            const yeni = duyurular.filter((d) => !durum.gonderilenler.has(d.id)).slice(0, AYAR.turBasinaEnFazla);
            await gonder(sock, grup, yeni, durum);
        } catch (h) {
            yaz('Tur hatası (sonraki turda yeniden denenir):', h.message);
        } finally {
            calisiyor = false;
        }
    }

    async function ac() {
        sock = await baglan({
            hazirOlunca: async () => {
                hazir = true;
                bekleme = 5000;
                await tur();
            },
            kapaninca: (kod) => {
                hazir = false;
                if (kod === DisconnectReason.loggedOut) {
                    yaz(`Oturum kapandı (numara bağlı cihazlardan çıkarılmış ya da engellenmiş olabilir). Yeniden eşleştirmek için ${OTURUM} klasörünü sil ve botu yeniden başlat.`);
                    process.exit(2);
                }
                if (kod === DisconnectReason.connectionReplaced) {
                    yaz('Aynı oturum başka bir yerde açıldı. Botu iki yerde birden çalıştırma; bu kopya kapanıyor.');
                    process.exit(2);
                }
                const gecikme = kod === DisconnectReason.restartRequired ? 0 : bekleme;
                bekleme = Math.min(bekleme * 2, 5 * 60 * 1000);
                yaz(`Bağlantı koptu (kod ${kod ?? '?'}), ${Math.round(gecikme / 1000)} sn sonra yeniden bağlanılıyor.`);
                setTimeout(() => ac().catch((h) => { yaz('Yeniden bağlanamadı:', h.message); process.exit(1); }), gecikme);
            },
        });
    }

    await ac();
    setInterval(tur, AYAR.aralikDk * 60 * 1000);
    yaz(`Bot çalışıyor: ${AYAR.aralikDk} dakikada bir bakar, grup ${AYAR.grup}.`);

    const kapat = async () => { yaz('Kapanıyor.'); try { await sock?.end(undefined); } catch {} process.exit(0); };
    process.on('SIGINT', kapat);
    process.on('SIGTERM', kapat);
}

/**
 * Tek tur (Plesk zamanlanmış görevi için): sürekli açık kalmaz.
 * Yeni duyuru yoksa WhatsApp'a hiç bağlanmadan çıkar; varsa bağlanır, gönderir, kapanır.
 * Aynı anda iki tur çalışmasın diye veri klasöründe kilit dosyası tutar.
 */
async function tekTur() {
    if (!grupKimligiDogruMu(AYAR.grup)) {
        console.error('WHATSAPP_GRUP eksik ya da yanlış (biçim: 1203630...@g.us). Önce "npm run gruplar" ile kimliği bul.');
        process.exit(2);
    }
    await mkdir(AYAR.veriKlasoru, { recursive: true, mode: 0o700 });
    const kilit = join(AYAR.veriKlasoru, 'tur.kilit');
    try {
        const k = await stat(kilit);
        if (Date.now() - k.mtimeMs < 10 * 60 * 1000) { yaz('Önceki tur hâlâ sürüyor, bu tur atlandı.'); return; }
        await unlink(kilit); // 10 dakikadan eski kilit: önceki tur yarıda kalmış
    } catch (h) { if (h.code !== 'ENOENT') throw h; }
    const kilitDosyasi = await open(kilit, 'wx');
    await kilitDosyasi.close();
    const bitir = async (kod) => { try { await unlink(kilit); } catch {} process.exit(kod); };
    setTimeout(() => { yaz('Tur 3 dakikada bitmedi, kapanıyor.'); bitir(1); }, 3 * 60 * 1000).unref();

    try {
        let durum = await durumOku();
        const duyurular = await duyurulariCek();
        if (durum.ilk) {
            durum = { ilk: false, gonderilenler: new Set(duyurular.map((d) => d.id)) };
            await durumYaz(durum.gonderilenler);
            yaz(`İlk tur: şu an yayında olan ${duyurular.length} duyuru gönderilmiş sayıldı, bundan sonrakiler gidecek.`);
            return bitir(0);
        }
        const yeni = duyurular.filter((d) => !durum.gonderilenler.has(d.id)).slice(0, AYAR.turBasinaEnFazla);
        if (!yeni.length) return bitir(0); // sessizce çık: günlüğü doldurmasın

        yaz(`${yeni.length} yeni duyuru var, WhatsApp'a bağlanılıyor.`);
        const ac = () => baglan({
            hazirOlunca: async (sock) => {
                try {
                    const grup = await sock.groupMetadata(AYAR.grup);
                    await gonder(sock, grup, yeni, durum);
                    await bekle(3000); // son mesaj yola çıksın
                } catch (h) {
                    yaz('Gönderilemedi (sonraki turda yeniden denenir):', h.message);
                    await sock.end(undefined).catch(() => {});
                    return bitir(1);
                }
                await sock.end(undefined).catch(() => {});
                bitir(0);
            },
            kapaninca: (kod) => {
                if (kod === DisconnectReason.restartRequired) return ac();
                if (kod === DisconnectReason.loggedOut) {
                    yaz(`Oturum kapandı. Yeniden eşleştirmek için ${OTURUM} klasörünü sil ve README'deki eşleştirme adımını yap.`);
                    return bitir(2);
                }
                if (kod === DisconnectReason.connectionReplaced) {
                    yaz('Aynı oturum başka bir yerde açık. Botu iki yerde birden çalıştırma.');
                    return bitir(2);
                }
                if (kod !== undefined) { yaz('Bağlantı kapandı, kod:', kod, '(sonraki turda yeniden denenir)'); bitir(1); }
            },
        });
        await ac();
    } catch (h) {
        yaz('Tur hatası (sonraki turda yeniden denenir):', h.message);
        bitir(1);
    }
}

const komutlar = { calis, gruplar: gruplariListele, dene, tektur: tekTur };
if (!komutlar[komut]) {
    console.error(`Bilinmeyen komut: ${komut}. Kullanılabilenler: ${Object.keys(komutlar).join(', ')}`);
    process.exit(1);
}
komutlar[komut]().catch((h) => { console.error(h.message || h); process.exit(1); });
