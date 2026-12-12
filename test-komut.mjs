/**
 * komut-dinleyici.js testleri — WhatsApp'a bağlanmadan, sahte soketle.
 * Çalıştır: node test-komut.mjs
 */
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { komutlariDinle, dinlemeZamani } from './komut-dinleyici.js';

let gecen = 0;
const d = (gercek, beklenen, ad) => {
    gecen++;
    const a = JSON.stringify(gercek), b = JSON.stringify(beklenen);
    if (a !== b) { console.error(`HATA [${ad}]: ${a} != ${b}`); process.exitCode = 1; }
};

function sahteSoket() {
    const L = new Map();
    return {
        user: { id: '905000000000@s.whatsapp.net', lid: '111@lid' },
        gonderiler: [],
        ev: {
            on(ad, f) { if (!L.has(ad)) L.set(ad, []); L.get(ad).push(f); },
            off(ad, f) { L.set(ad, (L.get(ad) || []).filter((x) => x !== f)); },
            yay(ad, veri) { for (const f of [...(L.get(ad) || [])]) f(veri); },
            sayi(ad) { return (L.get(ad) || []).length; },
        },
        async sendMessage(jid, icerik, secenek) { this.gonderiler.push({ jid, icerik, secenek }); },
    };
}

const areJidsSameUser = (a, b) => String(a).split('@')[0] === String(b).split('@')[0];
const kutuphane = async () => ({ areJidsSameUser });
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const sessiz = () => {};

const simdi = () => Math.floor(Date.now() / 1000);
const mesaj = (id, gonderen, metin, ek = {}) => ({
    key: { id, remoteJid: ek.jid || '120363000000000000@g.us', fromMe: !!ek.fromMe, participant: gonderen },
    message: metin === null ? {} : { conversation: metin },
    messageTimestamp: ek.sn ?? simdi(),
});

/** Dinleyici kaydolana kadar bekle (zamanlama yarışına girmesin). */
async function hazirOl(soket) {
    const bas = Date.now();
    while (soket.ev.sayi('messages.upsert') === 0) {
        if (Date.now() - bas > 2000) throw new Error('dinleyici kaydolmadı');
        await bekle(5);
    }
}

async function tur(soket, veri, pencereMs = 1500) {
    const soz = komutlariDinle({
        sock: soket, sonZaman: Date.now() + pencereMs, bekle, yaz: sessiz,
        kutuphane, veriKlasoru: veri, beklemeDk: 5,
    });
    await hazirOl(soket);
    return { soz }; // sarmalıyoruz: async fonksiyondan Promise dönerse await edilir
}

const veri = await mkdtemp(join(tmpdir(), 'bengi-komut-'));

/* 1. Temel: yardim cevaplanır, alıntılanır */
{
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri);
    s.ev.yay('messages.upsert', { type: 'notify', messages: [mesaj('A1', '905111111111@s.whatsapp.net', '!yardim')] });
    const r = await p;
    d(r.cevap, 1, 'bir cevap');
    d(s.gonderiler.length, 1, 'tek gönderim');
    d(s.gonderiler[0].icerik.text.includes('!anlat-bana'), true, 'yardim metni');
    d(s.gonderiler[0].secenek.quoted.key.id, 'A1', 'alıntı');
    d(s.ev.sayi('messages.upsert'), 0, 'dinleyici kaldırıldı');
}

/* 2. Aynı kişi hemen tekrar yazarsa cevap yok (bekleme) */
{
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri);
    s.ev.yay('messages.upsert', { type: 'notify', messages: [mesaj('A2', '905111111111@s.whatsapp.net', '!anlat-bana')] });
    const r = await p;
    d(r.cevap, 0, 'bekleme: cevap yok');
    d(r.atlanan, 1, 'bekleme: atlandı');
    d(s.gonderiler.length, 0, 'bekleme: gönderim yok');
}

/* 3. Başka kişi cevap alır */
{
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri);
    s.ev.yay('messages.upsert', { type: 'notify', messages: [mesaj('B1', '905222222222@s.whatsapp.net', '!ANLAT-BANA')] });
    const r = await p;
    d(r.cevap, 1, 'başka kişi');
    d(s.gonderiler[0].icerik.text.includes('Dergi Ütopya'), true, 'anlat-bana metni');
}

/* 4. Özel mesaj, geçmiş, tanınmayan, kendimiz, append: hiçbiri cevaplanmaz */
{
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri);
    s.ev.yay('messages.upsert', {
        type: 'notify',
        messages: [
            mesaj('C1', '905333333333@s.whatsapp.net', '!yardim', { jid: '905333333333@s.whatsapp.net' }),
            mesaj('C2', '905444444444@s.whatsapp.net', '!yardim', { sn: simdi() - 3600 }),
            mesaj('C3', '905555555555@s.whatsapp.net', '!bilinmeyen'),
            mesaj('C4', '905000000000@s.whatsapp.net', '!yardim', { fromMe: true }),
            mesaj('C5', '905666666666@s.whatsapp.net', 'merhaba nasılsın'),
            mesaj('C6', '905777777777@s.whatsapp.net', null),
        ],
    });
    s.ev.yay('messages.upsert', { type: 'append', messages: [mesaj('C7', '905888888888@s.whatsapp.net', '!yardim')] });
    const r = await p;
    d(r.cevap, 0, 'filtre: cevap yok');
    d(s.gonderiler.length, 0, 'filtre: gönderim yok');
}

/* 5. Tur başına en fazla 5 cevap */
{
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri);
    const liste = [];
    for (let i = 0; i < 7; i++) liste.push(mesaj('D' + i, `90590000000${i}@s.whatsapp.net`, '!yardim'));
    s.ev.yay('messages.upsert', { type: 'notify', messages: liste });
    const r = await p;
    d(r.cevap, 5, 'en fazla 5 cevap');
    d(r.atlanan, 2, '2 atlandı');
    d(s.gonderiler.length, 5, '5 gönderim');
}

/* 6. Aynı mesaj iki kez gelirse tek cevap */
{
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri);
    const m = mesaj('E1', '905123123123@s.whatsapp.net', '!yardim');
    s.ev.yay('messages.upsert', { type: 'notify', messages: [m, m] });
    const r = await p;
    d(r.cevap, 1, 'tekrar eden mesaj');
}

/* 7. Kayıt dosyası yazıldı mı (sonraki turlar için) */
{
    const k = JSON.parse(await readFile(join(veri, 'komut.json'), 'utf8'));
    d(Object.keys(k).length >= 1, true, 'komut.json yazıldı');
    d(Object.values(k).every((n) => Number.isFinite(n)), true, 'zamanlar sayı');
}

/* 8. Pencere dolunca kendiliğinden kapanır (mesaj gelmese de) */
{
    const s = sahteSoket();
    const bas = Date.now();
    const r = await (async () => {
        const soz = komutlariDinle({
            sock: s, sonZaman: Date.now() + 150, bekle, yaz: sessiz,
            kutuphane, veriKlasoru: veri, beklemeDk: 5,
        });
        return soz;
    })();
    const gecenMs = Date.now() - bas;
    d(r.cevap, 0, 'boş pencere');
    d(gecenMs >= 120 && gecenMs < 2000, true, `pencere süresi ~150ms (${gecenMs}ms)`);
    d(s.ev.sayi('messages.upsert'), 0, 'dinleyici kapandı');
}

/* 9. Dinleme aralığı: her dakika değil, aralık dolunca bağlan */
{
    const s = Math.floor(Date.now() / 1000);
    d(dinlemeZamani(0, 5, s), true, 'hiç dinlenmedi → hemen');
    d(dinlemeZamani(undefined, 5, s), true, 'tanımsız → hemen');
    d(dinlemeZamani(s - 60, 5, s), false, '1 dk önce → bekle');
    d(dinlemeZamani(s - 299, 5, s), false, '4:59 önce → bekle');
    d(dinlemeZamani(s - 300, 5, s), true, '5 dk önce → dinle');
    d(dinlemeZamani(s - 60, 1, s), true, 'aralık 1 dk');
    d(dinlemeZamani(s - 60, 0, s), false, 'aralık 0 → en az 5 dk sayılır');
}

await rm(veri, { recursive: true, force: true });
console.log(`${gecen} test geçti`);
