/**
 * bot.js: Bengi duyurularını WhatsApp Topluluğu'nun duyuru grubuna atar.
 *
 * Nasıl çalışır: birkaç dakikada bir uye.bengi.org.tr/api/genel/duyurular.php'ye bakar
 * (anahtarsız, yalnız yayındaki duyurular; bengi.org.tr'nin gösterdiğinin aynısı).
 * Daha önce atmadığı bir duyuru görünce metnini (sunucunun hazırladığı `whatsapp_metni`)
 * ve varsa görselini tek gruba yollar. Gönderdiklerini veri klasöründeki durum.json'da tutar.
 * İlk açılışta o an yayında olan duyuruları "gönderildi" sayar, eskileri gruba boca etmez.
 *
 * Site modu (önerilen): .env'de SITE_ANAHTARI varsa bot her şeyi uye.bengi.org.tr'deki yönetim panelinden alır
 * (Yönetim > Komuta > WhatsApp Botu): numarayı panelde QR ile bağlarsın, grupları orada seçersin, duyurular ve
 * panelden yazılan mesajlar oradaki sıradan gelir. Bot iki gruba (topluluk ve ekip duyuru) yazar, özel mesaj atmaz.
 * Siteyle tek uçtan konuşur: SITE_API (api/whatsapp/bot.php), X-Bengi-Bot-Anahtar başlığıyla.
 * Site modunda WHATSAPP_GRUP ve durum.json kullanılmaz.
 *
 * Komutlar (ayrıntı README.md):
 *   node --env-file=.env bot.js           botu çalıştırır (ilk seferde QR ya da eşleştirme kodu verir)
 *   node --env-file=.env bot.js gruplar   bağlanır, numaranın gruplarını kimlikleriyle yazar, çıkar
 *   node --env-file=.env bot.js dene      WhatsApp'a bağlanmaz, şu an neyin gideceğini ekrana yazar
 *   node --env-file=.env bot.js tektur    tek tur: yeni duyuru yoksa WhatsApp'a hiç bağlanmadan çıkar,
 *                                          varsa bağlanır, gönderir, çıkar (Plesk zamanlanmış görevi için)
 *
 * Gruptaki komutlar (site modunda, GRUP_KOMUTLARI=0 değilse): `!yardim`, `!anlat-bana`.
 * Turda bir süre bağlı kalıp yalnız bu komutlara cevap verir; serbest sohbete karışmaz.
 * Metinler komutlar.js içinde.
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
import { readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { komutlariDinle, dinlemeZamani } from './komut-dinleyici.js';

/* Kütüphaneler ilk gerektiğinde yüklenir: yeni bir şey yokken tur bir saniyede biter (dakikada bir çalışabilsin) */
let K = null;
async function kutuphane() {
    if (K) return K;
    const b = await import('baileys');
    const pino = (await import('pino')).default;
    K = {
        makeWASocket: b.default?.default ?? b.default ?? b.makeWASocket,
        areJidsSameUser: b.areJidsSameUser,
        Browsers: b.Browsers,
        DisconnectReason: b.DisconnectReason,
        useMultiFileAuthState: b.useMultiFileAuthState,
        pino,
    };
    return K;
}
/* DisconnectReason kodları (Baileys): kütüphaneyi yüklemeden karşılaştırabilmek için */
const KOD = { loggedOut: 401, connectionReplaced: 440, restartRequired: 515 };

const SURUM = (() => { try { return JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version; } catch { return '?'; } })();
const env = process.env;
const AYAR = {
    api: env.DUYURU_API || 'https://uye.bengi.org.tr/api/genel/duyurular.php',
    grup: (env.WHATSAPP_GRUP || '').trim(),
    aralikDk: Math.max(1, Number(env.KONTROL_ARALIGI_DK || 5)),
    turBasinaEnFazla: Math.max(1, Number(env.TUR_BASINA_EN_FAZLA || 3)),
    gorselGonder: env.GORSEL_GONDER !== '0',
    veriKlasoru: env.VERI_KLASORU || join(homedir(), '.bengi-whatsapp-bot'),
    eslestirmeNumarasi: (env.ESLESTIRME_NUMARASI || '').replace(/\D/g, ''),
    siteApi: (env.SITE_API || 'https://uye.bengi.org.tr/api/whatsapp/bot.php').trim(),
    siteAnahtari: (env.SITE_ANAHTARI || '').trim(),
    grupKomutlari: env.GRUP_KOMUTLARI !== '0',
    /* Komutlar için her dakika bağlanmıyoruz: en fazla bu aralıkta bir kısa pencere açılır. */
    komutAraligiDk: Math.max(1, Number(env.KOMUT_ARALIGI_DK || 5)),
    komutPencereSn: Math.min(45, Math.max(15, Number(env.KOMUT_PENCERE_SN || 25))),
    komutBeklemeSn: (() => {
        /* Yeni ayar saniye (varsayılan 10). Eski KOMUT_BEKLEME_DK doluysa o da saygı görür. */
        const sn = env.KOMUT_BEKLEME_SN;
        if (sn !== undefined && String(sn).trim() !== '') return Math.max(0, Number(sn) || 0);
        if (env.KOMUT_BEKLEME_DK) return Math.max(0, Math.round(Number(env.KOMUT_BEKLEME_DK) * 60) || 0);
        return 10;
    })(),
    komutDebug: env.KOMUT_DEBUG === '1',
    /* Slash komutları (site defteri) yalnız bu grupta çalışır. Boşsa kapalıdır (güvenli varsayılan). */
    ekipGrup: (env.EKIP_GRUP_JID || '').trim(),
};

/** Slash komutunu siteye sorar; cevap metni döner (boşsa cevap yok). Yalnız ekip grubunda. */
async function siteKomutSor(metin, jid) {
    if (!SITE_MODU || !AYAR.ekipGrup || jid !== AYAR.ekipGrup) return '';
    const url = AYAR.siteApi.replace(/bot\.php(\?.*)?$/, 'komut.php');
    try {
        const r = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Bengi-Bot-Anahtar': AYAR.siteAnahtari },
            body: JSON.stringify({ metin, grup: 'ekip' }),
        });
        if (!r.ok) return '';
        const j = await r.json();
        return (j && typeof j.cevap === 'string') ? j.cevap : '';
    } catch {
        return '';
    }
}
const SITE_MODU = AYAR.siteAnahtari !== '';
const OTURUM = join(AYAR.veriKlasoru, 'oturum');
const DURUM = join(AYAR.veriKlasoru, 'durum.json');
const SON_DINLEME = join(AYAR.veriKlasoru, 'dinleme.json');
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

/**
 * @param {object|null} kanca  Verilirse `messages.upsert` olayları bağlantı kurulur
 *   kurulmaz toplanır (kanca.olaylar). Bağlanma anında gelen çevrimdışı mesajlar
 *   dinleyici sonradan takıldığı için kaybolabiliyordu; bu kanca onları tutar.
 */
async function baglan({ hazirOlunca, kapaninca, eslestirme = null, kanca = null }) {
    const { makeWASocket, Browsers, useMultiFileAuthState, pino } = await kutuphane();
    await mkdir(OTURUM, { recursive: true, mode: 0o700 });
    const { state, saveCreds } = await useMultiFileAuthState(OTURUM);
    if (!state.creds.me && !process.stdout.isTTY && !eslestirme) {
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

    if (kanca) {
        const topla = (olay) => kanca.olaylar.push(olay);
        sock.ev.on('messages.upsert', topla);
        kanca.birak = () => sock.ev.off('messages.upsert', topla);
    }

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
        if (qr && eslestirme) {
            /* Site modu: QR'ı ya da kodu panele yolla, Eser oradan okutur */
            try {
                if (eslestirme.yontem === 'kod' && eslestirme.numara) {
                    if (!kodIstendi) { kodIstendi = true; await eslestirme.kodGeldi(await sock.requestPairingCode(eslestirme.numara)); }
                } else {
                    await eslestirme.qrGeldi(qr);
                }
            } catch (h) {
                yaz('Eşleştirme bilgisi panele gönderilemedi:', h.message);
            }
        } else if (qr) {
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
                (await import('qrcode-terminal')).default.generate(qr, { small: true });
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
    const { areJidsSameUser } = await kutuphane();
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
            if (kod === KOD.restartRequired) return gruplariListele(); // ilk eşleşmeden sonra olağan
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
                if (kod === KOD.loggedOut) {
                    yaz(`Oturum kapandı (numara bağlı cihazlardan çıkarılmış ya da engellenmiş olabilir). Yeniden eşleştirmek için ${OTURUM} klasörünü sil ve botu yeniden başlat.`);
                    process.exit(2);
                }
                if (kod === KOD.connectionReplaced) {
                    yaz('Aynı oturum başka bir yerde açıldı. Botu iki yerde birden çalıştırma; bu kopya kapanıyor.');
                    process.exit(2);
                }
                const gecikme = kod === KOD.restartRequired ? 0 : bekleme;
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
                if (kod === KOD.restartRequired) return ac();
                if (kod === KOD.loggedOut) {
                    yaz(`Oturum kapandı. Yeniden eşleştirmek için ${OTURUM} klasörünü sil ve README'deki eşleştirme adımını yap.`);
                    return bitir(2);
                }
                if (kod === KOD.connectionReplaced) {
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


/* ================= Site modu (panelden yönetim) ================= */

async function siteIstek(islem, veri = {}) {
    const yanit = await fetch(AYAR.siteApi, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Bengi-Bot-Anahtar': AYAR.siteAnahtari, 'User-Agent': `BengiWhatsAppBot/${SURUM}` },
        body: JSON.stringify({ islem, ...veri }),
        signal: AbortSignal.timeout(20000),
    });
    let json;
    try { json = await yanit.json(); } catch { throw new Error(`site ${yanit.status} döndü`); }
    if (!json.ok) throw new Error(`site: ${json.hata || yanit.status}`);
    return json.veri;
}

/** Siteye sorunu bildirir; o da olmazsa yalnız günlüğe yazar. */
async function siteyeHata(mesaj) {
    yaz(mesaj);
    try { await siteIstek('hata', { mesaj: String(mesaj).slice(0, 480) }); } catch {}
}

/** Kayıtlı oturum: numara bağlı mı, hangi numara. */
async function oturumBilgisi() {
    try {
        const c = JSON.parse(await readFile(join(OTURUM, 'creds.json'), 'utf8'));
        return c?.me?.id ? { eslesmis: true, numara: c.me.id } : { eslesmis: false, numara: null };
    } catch {
        return { eslesmis: false, numara: null };
    }
}

async function oturumuSil() {
    await rm(OTURUM, { recursive: true, force: true });
}

/** Numaranın grupları, panelde seçmek için. */
async function gruplariBildir(sock) {
    const { areJidsSameUser } = await kutuphane();
    const benler = [sock.user?.id, sock.user?.lid].filter(Boolean);
    const benMiyim = (p) => benler.some((b) => areJidsSameUser(p.id, b) || (p.phoneNumber && areJidsSameUser(p.phoneNumber, b)) || (p.lid && areJidsSameUser(p.lid, b)));
    const gruplar = Object.values(await sock.groupFetchAllParticipating()).map((g) => ({
        id: g.id,
        ad: g.subject || '',
        uye: g.size || g.participants?.length || 0,
        duyuru: Boolean(g.isCommunityAnnounce || g.announce),
        yonetici: Boolean(g.participants?.find(benMiyim)?.admin),
        topluluk: Boolean(g.isCommunity),
    }));
    await siteIstek('gruplar', { gruplar });
    yaz(`${gruplar.length} grup panele bildirildi.`);
}

/** Sıradaki mesajları gönderir, her birinin sonucunu siteye bildirir. */
async function siteGonder(sock, gonderimler, gorselAcik) {
    for (const g of gonderimler) {
        try {
            let gitti = false;
            if (g.gorsel && gorselAcik) {
                try {
                    await sock.sendMessage(g.grup, { image: { url: g.gorsel }, caption: g.metin });
                    gitti = true;
                } catch (h) {
                    yaz(`#${g.id} görselle gitmedi, yalnız metin deneniyor:`, h.message);
                }
            }
            if (!gitti) await sock.sendMessage(g.grup, { text: g.metin });
            await siteIstek('sonuc', { id: g.id, basarili: true });
            yaz(`#${g.id} gönderildi → ${g.grup}`);
        } catch (h) {
            yaz(`#${g.id} gönderilemedi:`, h.message);
            await siteIstek('sonuc', { id: g.id, basarili: false, hata: String(h.message || h).slice(0, 400) }).catch(() => {});
        }
        await bekle(3000 + Math.random() * 3000); // art arda yağdırmasın
    }
}

/** En son hangi saniyede komut dinlediğimiz (yoksa 0). */
async function sonDinlemeOku() {
    try {
        const d = JSON.parse(await readFile(SON_DINLEME, 'utf8'));
        return Number(d?.son) || 0;
    } catch {
        return 0;
    }
}

/** Dinleme zamanını yaz: çöküp her dakika yeniden bağlanma döngüsü olmasın. */
async function sonDinlemeYaz() {
    try {
        await mkdir(AYAR.veriKlasoru, { recursive: true, mode: 0o700 });
        const gecici = SON_DINLEME + '.yeni';
        await writeFile(gecici, JSON.stringify({ son: Math.floor(Date.now() / 1000) }));
        await rename(gecici, SON_DINLEME);
    } catch {
        /* yazamazsak da tur devam etsin: en kötü ihtimalle bir sonraki turda yine dinler */
    }
}

/**
 * Bir site turu: siteye "buradayım" der, cevaba göre ya hiçbir şey yapmadan çıkar ya da WhatsApp'a bağlanıp
 * eşleşir / grupları bildirir / sıradakileri gönderir / bağlantıyı keser. Dönüş: çıkış kodu.
 */
async function siteTuru() {
    const oturum = await oturumBilgisi();
    const cevap = await siteIstek('nabiz', { surum: SURUM, eslesmis: oturum.eslesmis, numara: oturum.numara });

    if (cevap.cikis) {
        if (oturum.eslesmis) {
            yaz('Panelden bağlantıyı kes denmiş, numaranın oturumu kapatılıyor.');
            await new Promise((bitti) => {
                const zaman = setTimeout(bitti, 60000);
                baglan({
                    hazirOlunca: async (sock) => { try { await sock.logout(); } catch {} clearTimeout(zaman); bitti(); },
                    kapaninca: () => { clearTimeout(zaman); bitti(); },
                }).catch(() => { clearTimeout(zaman); bitti(); });
            });
        }
        await oturumuSil();
        await siteIstek('oturum_kapandi', { mesaj: 'Bağlantı panelden kesildi.' });
        return 0;
    }

    if (!oturum.eslesmis) {
        if (!cevap.eslestir) return 0; // eşleştirme istenmemiş: sessizce çık
        return await siteEslestir(cevap.eslestir);
    }

    const gonderimler = Array.isArray(cevap.gonderimler) ? cevap.gonderimler : [];
    const komutAcik = AYAR.grupKomutlari && cevap.acik !== false; // panelde gönderim kapalıysa cevap da yok

    /* İş yoksa WhatsApp'a bağlanmıyoruz. Grup komutları için de her dakika bağlanmak yerine
       KOMUT_ARALIGI_DK'da bir kısa pencere açıyoruz. İş varsa zaten bağlıyız; o turda dinlemek
       ek bağlantı getirmez. */
    const isVar = cevap.gruplari_yenile || gonderimler.length > 0;
    const dinlenecek = komutAcik && (isVar || dinlemeZamani(await sonDinlemeOku(), AYAR.komutAraligiDk));
    if (!isVar && !dinlenecek) return 0; // yapacak iş yok: WhatsApp'a hiç bağlanma
    if (dinlenecek) await sonDinlemeYaz();

    /* Komut penceresi tur başından sayılır: gönderim uzarsa dinleme kısalır, tur 60 saniyeyi aşmaz. */
    const dinlemeSonu = Date.now() + AYAR.komutPencereSn * 1000;

    /* Bağlanırken gelen mesajları kaçırmamak için erken kanca */
    const kanca = dinlenecek ? { olaylar: [], birak: null } : null;

    yaz(`WhatsApp'a bağlanılıyor (${gonderimler.length} mesaj${cevap.gruplari_yenile ? ', grup listesi' : ''}${dinlenecek ? ', komutlar dinlenecek' : ''}).`);
    return await new Promise((bitti) => {
        const ac = () => baglan({
            kanca,
            hazirOlunca: async (sock) => {
                let kod = 0;
                try {
                    if (cevap.gruplari_yenile) await gruplariBildir(sock);
                    if (gonderimler.length) await siteGonder(sock, gonderimler, cevap.gorsel !== false);
                    if (dinlenecek) {
                        await komutlariDinle({
                            sock, sonZaman: dinlemeSonu, bekle, yaz, kutuphane,
                            veriKlasoru: AYAR.veriKlasoru, beklemeSn: AYAR.komutBeklemeSn,
                            debug: AYAR.komutDebug,
                            tampon: kanca ? kanca.olaylar : [],
                            birak: kanca ? kanca.birak : null,
                            siteKomut: siteKomutSor,
                            surum: SURUM,
                        });
                    }
                    else await bekle(2500); // son mesaj yola çıksın
                } catch (h) {
                    await siteyeHata(`Tur yarıda kaldı: ${h.message}`);
                    kod = 1;
                }
                await sock.end(undefined).catch(() => {});
                bitti(kod);
            },
            kapaninca: async (kod) => {
                if (kod === KOD.restartRequired) return ac();
                if (kod === KOD.loggedOut) {
                    await oturumuSil();
                    await siteIstek('oturum_kapandi', { mesaj: 'WhatsApp numaranın oturumunu kapattı (bağlı cihazlardan çıkarılmış ya da engellenmiş olabilir). Panelden yeniden eşleştir.' }).catch(() => {});
                    return bitti(2);
                }
                if (kod === KOD.connectionReplaced) { await siteyeHata('Aynı oturum başka bir yerde açık. Botu iki yerde birden çalıştırma.'); return bitti(2); }
                if (kod !== undefined) { await siteyeHata(`WhatsApp bağlantısı kapandı (kod ${kod}), sonraki turda yeniden denenecek.`); bitti(1); }
            },
        }).catch(async (h) => { await siteyeHata(`Bağlanılamadı: ${h.message}`); bitti(1); });
        ac();
    });
}

/** Panelden eşleştirme: QR'ları (ya da kodu) panele yollar, numara bağlanana ya da süre dolana kadar bekler. */
async function siteEslestir({ yontem, numara, sure_sn: sureSn }) {
    await oturumuSil(); // yarım kalmış eski bir eşleşme kalıntısı olmasın
    const sure = Math.min(Math.max(Number(sureSn) || 240, 60), 270) * 1000;
    yaz(`Eşleştirme başladı (${yontem === 'kod' ? 'kodla' : 'QR ile'}), ${Math.round(sure / 1000)} sn beklenecek.`);
    let sonQr = null;
    return await new Promise((bitti) => {
        let bitmis = false;
        const son = async (kod, mesaj) => {
            if (bitmis) return;
            bitmis = true;
            clearTimeout(zaman);
            if (mesaj) await siteyeHata(mesaj);
            bitti(kod);
        };
        let soket = null;
        const zaman = setTimeout(async () => {
            try { soket?.end(undefined); } catch {}
            await oturumuSil();
            son(0, 'QR okutulmadı, süre doldu. Panelde eşleştirme sürüyorsa bot bir sonraki turunda yeni QR getirir.');
        }, sure);
        const ac = () => baglan({
            eslestirme: {
                yontem,
                numara: String(numara || '').replace(/\D/g, ''),
                qrGeldi: async (qr) => { if (qr !== sonQr) { sonQr = qr; await siteIstek('qr', { qr }); yaz('Yeni QR panele gönderildi.'); } },
                kodGeldi: async (kod) => { await siteIstek('kod', { kod }); yaz('Eşleştirme kodu panele gönderildi.'); },
            },
            hazirOlunca: async (sock) => {
                try {
                    await siteIstek('eslesti', { numara: sock.user?.id || '' });
                    yaz('Numara bağlandı, panele bildirildi.');
                    await bekle(4000); // ilk senkron otursun
                    await gruplariBildir(sock).catch((h) => yaz('Gruplar alınamadı (sonraki turda yeniden):', h.message));
                } catch (h) {
                    yaz('Panele bildirilemedi:', h.message);
                }
                await sock.end(undefined).catch(() => {});
                son(0);
            },
            kapaninca: async (kod) => {
                if (bitmis) return;
                if (kod === KOD.restartRequired) { soket = await ac(); return; } // QR okutulunca olağan
                if (kod === KOD.loggedOut) { await oturumuSil(); return son(1, 'WhatsApp eşleşmeyi kabul etmedi. Panelde yeniden dene.'); }
                if (kod !== undefined) { await oturumuSil(); return son(1, `Eşleştirme sırasında bağlantı kapandı (kod ${kod}). Bot bir sonraki turunda yeniden dener.`); }
            },
        });
        ac().then((s) => { soket = s; }).catch((h) => son(1, `Eşleştirme başlatılamadı: ${h.message}`));
    });
}

/** Kilitli tek tur (Plesk zamanlanmış görevi): site modunda siteTuru, yoksa eski tekTur. */
async function kilitliTur(is, enFazlaDk) {
    await mkdir(AYAR.veriKlasoru, { recursive: true, mode: 0o700 });
    const kilit = join(AYAR.veriKlasoru, 'tur.kilit');
    try {
        const k = await stat(kilit);
        if (Date.now() - k.mtimeMs < 10 * 60 * 1000) { yaz('Önceki tur hâlâ sürüyor, bu tur atlandı.'); return 0; }
        await unlink(kilit); // 10 dakikadan eski kilit: önceki tur yarıda kalmış
    } catch (h) { if (h.code !== 'ENOENT') throw h; }
    const kilitDosyasi = await open(kilit, 'wx');
    await kilitDosyasi.close();
    const birak = async () => { try { await unlink(kilit); } catch {} };
    setTimeout(async () => { yaz(`Tur ${enFazlaDk} dakikada bitmedi, kapanıyor.`); await birak(); process.exit(1); }, enFazlaDk * 60 * 1000).unref();
    try {
        return await is();
    } finally {
        await birak();
    }
}

async function siteTekTur() {
    try {
        process.exit(await kilitliTur(siteTuru, 6));
    } catch (h) {
        await siteyeHata(`Tur hatası (sonraki turda yeniden denenir): ${h.message}`);
        process.exit(1);
    }
}

/** Sürekli açık sunucuda site modu: dakikada bir tur. */
async function siteCalis() {
    yaz(`Bot site modunda çalışıyor (${AYAR.siteApi}), dakikada bir bakar.`);
    for (;;) {
        try { await kilitliTur(siteTuru, 6); } catch (h) { await siteyeHata(`Tur hatası: ${h.message}`); }
        await bekle(60000);
    }
}

/** Site modunda "dene": bağlantıyı ve anahtarı sınar, hiçbir şeyi değiştirmez. */
async function siteDene() {
    const o = await oturumBilgisi();
    yaz(`Site: ${AYAR.siteApi}`);
    yaz(`Numara: ${o.eslesmis ? o.numara : 'bağlı değil (panelden eşleştir)'}`);
    const v = await siteIstek('kontrol', { surum: SURUM });
    yaz(`Anahtar doğru. Gönderim ${v.acik ? 'açık' : 'kapalı'}, sırada ${v.sirada} mesaj${v.eslestirme ? ', panelde eşleştirme bekleniyor' : ''}.`);
}

const komutlar = SITE_MODU
    ? { calis: siteCalis, gruplar: gruplariListele, dene: siteDene, tektur: siteTekTur }
    : { calis, gruplar: gruplariListele, dene, tektur: tekTur };
if (!komutlar[komut]) {
    console.error(`Bilinmeyen komut: ${komut}. Kullanılabilenler: ${Object.keys(komutlar).join(', ')}`);
    process.exit(1);
}
komutlar[komut]().catch((h) => { console.error(h.message || h); process.exit(1); });
