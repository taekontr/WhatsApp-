/**
 * komut-dinleyici.js: tur içinde gruptaki `!komut` mesajlarını dinler ve cevaplar.
 *
 * Bot mimarisi "tur atıp çık" olduğu için cevap anında değil, bir sonraki turda gelir
 * (en fazla ~1 dakika). Bu modül bağımlılıklarını dışarıdan alır: böylece WhatsApp'a
 * bağlanmadan, sahte bir soketle test edilebiliyor.
 *
 * Kurallar (gürültü ve ban riski için):
 *   - Yalnız grup sohbetleri; özelden cevap yok
 *   - Yalnız tur başladıktan sonra gelen mesajlar (yeniden bağlanınca geçmiş gelebiliyor)
 *   - Yalnız `!` ile başlayan, komutlar.js'de tanımlı komutlar
 *   - Gönderen başına `beklemeDk`da bir cevap
 *   - Tur başına en fazla `enFazlaCevap`
 */
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { komutCoz, komutMetni, mesajMetni } from './komutlar.js';

const DURUM_ADI = 'komut.json';
const GECMIS_SN = 20;          // saat kaymasına pay
const KAYIT_OMRU_SN = 7 * 86400;

/** {jid: sonCevapSaniyesi}; 7 günden eskiler atılır. Bozuk dosya = sıfırdan başla. */
async function bekleyenleriOku(dosya) {
    try {
        const d = JSON.parse(await readFile(dosya, 'utf8'));
        const simdi = Math.floor(Date.now() / 1000);
        const temiz = {};
        for (const [jid, sn] of Object.entries(d || {})) {
            if (Number.isFinite(sn) && simdi - sn < KAYIT_OMRU_SN) temiz[jid] = sn;
        }
        return temiz;
    } catch {
        return {};
    }
}

async function bekleyenleriYaz(dosya, liste) {
    await mkdir(join(dosya, '..'), { recursive: true, mode: 0o700 });
    const gecici = dosya + '.yeni';
    await writeFile(gecici, JSON.stringify(liste));
    await rename(gecici, dosya);
}

/**
 * Komut penceresi açılmalı mı? `sonSn`: en son dinleme (saniye), `aralikDk`: en az bekleme.
 * Hiç dinlenmediyse (0/undefined) hemen açılır. Saf fonksiyon: test edilebilir.
 */
export function dinlemeZamani(sonSn, aralikDk, simdiSn = Math.floor(Date.now() / 1000)) {
    const aralik = Math.max(1, Number(aralikDk) || 5) * 60;
    const son = Number(sonSn) || 0;
    return son <= 0 || simdiSn - son >= aralik;
}

/**
 * @param {object}   p
 * @param {object}   p.sock            Baileys soketi (sendMessage, ev.on/off, user)
 * @param {number}   p.sonZaman        Dinlemenin biteceği an (ms)
 * @param {Function} p.bekle           (ms) => Promise
 * @param {Function} p.yaz             Günlük yazıcı
 * @param {Function} p.kutuphane       async () => ({ areJidsSameUser })
 * @param {string}   p.veriKlasoru     komut.json'un duracağı klasör
 * @param {number}  [p.beklemeDk=5]    Gönderen başına bekleme (dakika)
 * @param {number}  [p.enFazlaCevap=5] Tur başına en fazla cevap
 * @returns {Promise<{cevap: number, atlanan: number}>}
 */
export async function komutlariDinle({
    sock, sonZaman, bekle, yaz, kutuphane, veriKlasoru,
    beklemeDk = 5, enFazlaCevap = 5,
}) {
    const { areJidsSameUser } = await kutuphane();
    const benler = [sock.user?.id, sock.user?.lid].filter(Boolean);
    const benMiyim = (jid) => benler.some((b) => areJidsSameUser(jid, b));

    const dosya = join(veriKlasoru, DURUM_ADI);
    const baslangicSn = Math.floor(Date.now() / 1000) - GECMIS_SN;
    const islenen = new Set();
    const bekleyenler = await bekleyenleriOku(dosya);
    const isler = [];
    let cevap = 0;
    let atlanan = 0;
    let degisti = false;

    const isle = async (m) => {
        if (!m?.key || m.key.fromMe) return;
        const jid = String(m.key.remoteJid || '');
        if (!jid.endsWith('@g.us')) return;                        // özelden cevap yok
        if (m.key.id) {
            if (islenen.has(m.key.id)) return;                     // aynı mesaj iki kez
            islenen.add(m.key.id);
        }
        if ((Number(m.messageTimestamp) || 0) < baslangicSn) return; // geçmiş/tekrar gelen
        const gonderen = String(m.key.participant || m.participant || '');
        if (!gonderen || benMiyim(gonderen)) return;                // kendi mesajımız

        const ad = komutCoz(mesajMetni(m));
        if (!ad) return;                                           // tanınmayan: sessiz

        const simdi = Math.floor(Date.now() / 1000);
        if (simdi - (bekleyenler[gonderen] || 0) < beklemeDk * 60) { atlanan++; return; }
        if (cevap >= enFazlaCevap) { atlanan++; return; }

        const metin = komutMetni(ad);
        if (!metin) return;

        cevap++;
        bekleyenler[gonderen] = simdi;
        degisti = true;
        try {
            await sock.sendMessage(jid, { text: metin }, { quoted: m });
            yaz(`Komut cevaplandı: !${ad}`);
        } catch (h) {
            yaz(`Komut cevabı gitmedi (!${ad}):`, h.message);
        }
    };

    const dinleyici = ({ messages, type } = {}) => {
        if (type !== 'notify' || !Array.isArray(messages)) return;
        for (const m of messages) {
            isler.push(isle(m).catch((h) => yaz('Komut işlenemedi:', h.message)));
        }
    };

    sock.ev.on('messages.upsert', dinleyici);
    const kalan = Math.max(0, sonZaman - Date.now());
    if (kalan > 0) await bekle(kalan);
    sock.ev.off('messages.upsert', dinleyici);

    await Promise.allSettled(isler);
    if (degisti) await bekleyenleriYaz(dosya, bekleyenler).catch(() => {});

    yaz(`Komut penceresi kapandı (${cevap} cevap${atlanan ? `, ${atlanan} atlandı` : ''}).`);
    return { cevap, atlanan };
}
