/**
 * komut-dinleyici.js: tur içinde gruptaki `!komut` mesajlarını dinler ve cevaplar.
 *
 * Bot mimarisi "tur atıp çık" olduğu için cevap anında değil, bir sonraki turda gelir.
 * Bağımlılıklar dışarıdan alınır: WhatsApp'a bağlanmadan, sahte soketle test edilebilir.
 *
 * Mesaj seçimi (v2.4):
 *   - Sohbet başına "son görülen zaman" işareti tutulur (`veri/komut.json → sonlar`).
 *     Böylece botun KAPALI olduğu sırada gelen komut, bir sonraki pencerede yakalanır.
 *     (Eski sürüm yalnız tur başlangıcından sonraki mesajlara bakıyordu; çevrimdışı
 *     gelen komut sonsuza kadar göz ardı ediliyordu.)
 *   - 1 saatten eski mesajlara cevap yazılmaz (ilk kurulumda geçmişe cevap yağmasın).
 *   - Aynı mesaj kimliği ikinci kez işlenmez (yeniden bağlanınca geçmiş tekrar geliyor).
 *
 * Diğer kurallar: yalnız grup (özelden yok), yalnız `!` + tanımlı komut, gönderen başına
 * ard arda gelen komutlarda `beklemeSn` (varsayılan 10 sn) susma, tur başına en fazla `enFazlaCevap`.
 * Amaç: aynı kişi art arda 5 komut yazınca 5 cevap yağmasın; ama dakikalarca da susulmasın.
 */
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { komutCoz, komutArg, komutMetni, mesajMetni } from './komutlar.js';

const DURUM_ADI = 'komut.json';
const ILK_TUR_PAY_SN = 20;      // ilk turda: en fazla 20 sn geriye bak
const EN_ESKI_SN = 3600;        // 1 saatten eski mesaja cevap yok
const GERI_PAY_SN = 30;         // sıra dışı gelen mesajlara tolerans
const ISLENEN_SAKLA = 100;      // son 100 mesaj kimliği
const KAYIT_OMRU_SN = 7 * 86400;

const nesneMi = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

function cevaplariTemizle(kayit, simdi) {
    const temiz = {};
    for (const [jid, sn] of Object.entries(kayit || {})) {
        if (Number.isFinite(sn) && simdi - sn < KAYIT_OMRU_SN) temiz[jid] = sn;
    }
    return temiz;
}

/** Durum dosyası: {cevaplar:{jid:sn}, sonlar:{sohbet:sn}, islenen:[id]} — eski biçim de okunur. */
async function durumOku(dosya) {
    const simdi = Math.floor(Date.now() / 1000);
    const bos = { cevaplar: {}, sonlar: {}, islenen: [] };
    let ham;
    try {
        ham = JSON.parse(await readFile(dosya, 'utf8'));
    } catch {
        return bos;
    }
    if (!nesneMi(ham)) return bos;

    if (!ham.cevaplar) {
        /* Eski biçim: düz {jid: sonCevapSaniyesi} */
        return { cevaplar: cevaplariTemizle(ham, simdi), sonlar: {}, islenen: [] };
    }
    return {
        cevaplar: cevaplariTemizle(nesneMi(ham.cevaplar) ? ham.cevaplar : {}, simdi),
        sonlar: nesneMi(ham.sonlar) ? ham.sonlar : {},
        islenen: Array.isArray(ham.islenen) ? ham.islenen.slice(-ISLENEN_SAKLA) : [],
    };
}

async function durumYaz(dosya, durum) {
    await mkdir(join(dosya, '..'), { recursive: true, mode: 0o700 });
    const gecici = dosya + '.yeni';
    const yazilacak = {
        cevaplar: durum.cevaplar,
        sonlar: durum.sonlar,
        islenen: durum.islenen.slice(-ISLENEN_SAKLA),
    };
    await writeFile(gecici, JSON.stringify(yazilacak));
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
 * @param {number}  [p.beklemeSn=10]   Gönderen başına ard arda komutlarda susma (saniye; 0 = kapalı)
 * @param {number}  [p.beklemeDk]      Eski ayar (dakika). Verilirse beklemeSn yerine kullanılır.
 * @param {number}  [p.enFazlaCevap=5] Tur başına en fazla cevap
 * @param {Array}   [p.tampon]         Bağlanırken biriken messages.upsert olayları
 * @param {Function}[p.birak]          Erken kancayı bırakan fonksiyon (tampon için)
 * @returns {Promise<{cevap: number, atlanan: number}>}
 */
export async function komutlariDinle({
    sock, sonZaman, bekle, yaz, kutuphane, veriKlasoru,
    beklemeSn = 10, beklemeDk = null, enFazlaCevap = 5, debug = false, tampon = [], birak = null, siteKomut = null, surum = '',
}) {
    /* Eski ayar (dakika) verilmişse o geçerli; yoksa saniye cinsinden susma süresi. */
    const susmaSn = Math.max(0, Math.round(beklemeDk != null ? Number(beklemeDk) * 60 : Number(beklemeSn) || 0));
    const { areJidsSameUser } = await kutuphane();
    const benler = [sock.user?.id, sock.user?.lid].filter(Boolean);
    const benMiyim = (jid) => benler.some((b) => areJidsSameUser(jid, b));

    const dosya = join(veriKlasoru, DURUM_ADI);
    const simdiSn = Math.floor(Date.now() / 1000);
    const durum = await durumOku(dosya);
    const islenen = new Set(durum.islenen);
    const isler = [];
    let cevap = 0;
    let atlanan = 0;
    let degisti = false;

    const isle = async (m, tip = '') => {
        const atla = (neden) => { if (debug) yaz(`Komut atlandı (${neden}).`); };
        if (!m?.key) return;
        if (m.key.fromMe) return atla('kendi mesajımız');

        const jid = String(m.key.remoteJid || '');
        if (!jid.endsWith('@g.us')) return atla('grup değil');
        const metin = mesajMetni(m);
        if (debug) yaz(`Gördüm: tip=${tip} sohbet=${jid} sn=${Number(m.messageTimestamp) || 0} metin=${JSON.stringify(metin.slice(0, 60))}`);

        if (m.key.id) {
            if (islenen.has(m.key.id)) return atla('aynı mesaj iki kez');
            islenen.add(m.key.id);
        }

        const sn = Number(m.messageTimestamp) || 0;
        if (!sn) return atla('zaman damgası yok');
        if (sn < simdiSn - EN_ESKI_SN) return atla('1 saatten eski');

        const son = Number(durum.sonlar[jid]) || 0;
        const esik = son > 0 ? son - GERI_PAY_SN : simdiSn - ILK_TUR_PAY_SN;
        if (sn < esik) return atla(`geçmiş (mesaj ${sn}, eşik ${esik})`);

        if (sn > son) { durum.sonlar[jid] = sn; degisti = true; }  // sohbet işareti ilerlesin

        const gonderen = String(m.key.participant || m.participant || '');
        if (!gonderen) return atla('gönderen yok');
        if (benMiyim(gonderen)) return atla('kendi numaramız');

        const siteMi = typeof siteKomut === 'function' && metin.trim().startsWith('/');
        const ad = komutCoz(metin);
        if (!ad && !siteMi) return atla('tanınan komut değil');

        if (susmaSn > 0 && simdiSn - (durum.cevaplar[gonderen] || 0) < susmaSn) { atlanan++; return atla(`ard arda (${susmaSn} sn)`); }
        if (cevap >= enFazlaCevap) { atlanan++; return atla('tur sınırı'); }

        /* Yerel komut (!yardim) önce; yoksa slash komutu site defterine sorulur (/teslimler). */
        let cevapMetni = ad ? komutMetni(ad, komutArg(metin, ad), { simdi: new Date(), surum }) : '';
        if (!cevapMetni && siteMi) {
            try {
                cevapMetni = (await siteKomut(metin.trim(), jid)) || '';
            } catch (h) {
                yaz('Site komutu sorulamadı:', h.message);
                cevapMetni = '';
            }
        }
        if (!cevapMetni) { atlanan++; return atla('cevap yok'); }

        cevap++;
        durum.cevaplar[gonderen] = simdiSn;
        degisti = true;
        try {
            await sock.sendMessage(jid, { text: cevapMetni }, { quoted: m });
            yaz(`Komut cevaplandı: ${ad ? '!' + ad : 'site/' + metin.trim().split(/\s+/)[0]}`);
        } catch (h) {
            yaz(`Komut cevabı gitmedi (${ad || 'site'}):`, h.message);
        }
    };

    /* 'notify' = canlı gelen; 'append' = bağlanınca toplu gelen (çevrimdışı birikmiş olabilir).
       İkisi de işlenir; zaman işareti + mesaj kimliği tekrarı engelliyor. */
    const dinleyici = ({ messages, type } = {}) => {
        if ((type !== 'notify' && type !== 'append') || !Array.isArray(messages)) return;
        for (const m of messages) {
            isler.push(isle(m, type).catch((h) => yaz('Komut işlenemedi:', h.message)));
        }
    };

    sock.ev.on('messages.upsert', dinleyici);

    /* Erken kancayı ŞİMDİ bırak: canlı dinleyici takıldıktan sonra bırakmak,
       arada gelen mesajın kaybolmasını engeller (tekrarlar kimlikle ayıklanıyor). */
    if (typeof birak === 'function') {
        try { birak(); } catch { /* yut */ }
    }

    /* Bağlantı kurulurken (dinleyici takılmadan önce) gelen olaylar: çevrimdışı
       biriken komutlar burada olabilir. Sırayla işle. */
    if (Array.isArray(tampon) && tampon.length) {
        if (debug) yaz(`Bekleyen ${tampon.length} olay işleniyor.`);
        for (const olay of tampon) dinleyici(olay);
        tampon.length = 0;
    }

    const kalan = Math.max(0, sonZaman - Date.now());
    if (kalan > 0) await bekle(kalan);
    sock.ev.off('messages.upsert', dinleyici);

    await Promise.allSettled(isler);
    if (degisti) {
        durum.islenen = [...islenen].slice(-ISLENEN_SAKLA);
        await durumYaz(dosya, durum).catch(() => {});
    }

    yaz(`Komut penceresi kapandı (${cevap} cevap${atlanan ? `, ${atlanan} atlandı` : ''}).`);
    return { cevap, atlanan };
}
