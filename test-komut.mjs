/**
 * komut-dinleyici.js testleri — WhatsApp'a bağlanmadan, sahte soketle.
 * Çalıştır: node test-komut.mjs
 */
import { mkdtemp, rm, readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { komutlariDinle, dinlemeZamani } from './komut-dinleyici.js';

let gecen = 0;
const d = (gercek, beklenen, ad) => {
    gecen++;
    const a = JSON.stringify(gercek), b = JSON.stringify(beklenen);
    if (a !== b) { console.error(`HATA [${ad}]: ${a} != ${b}`); process.exitCode = 1; }
};

const JID = '120363000000000000@g.us';
const BEN = '905000000000@s.whatsapp.net';

function sahteSoket() {
    const L = new Map();
    return {
        user: { id: BEN, lid: '111@lid' },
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
    key: { id, remoteJid: ek.jid || JID, fromMe: !!ek.fromMe, participant: gonderen },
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

async function tur(soket, veri, pencereMs = 1200, tampon = [], ek = {}) {
    const soz = komutlariDinle({
        sock: soket, sonZaman: Date.now() + pencereMs, bekle, yaz: sessiz,
        kutuphane, veriKlasoru: veri, beklemeDk: 5, tampon, ...ek,
    });
    await hazirOl(soket);
    return { soz }; // sarmalıyoruz: async fonksiyondan Promise dönerse await edilir
}

async function yeniVeri() {
    return await mkdtemp(join(tmpdir(), 'bengi-komut-'));
}

const temizlenecek = [];

/* 1. Temel: yardim cevaplanır, alıntılanır, dinleyici kapanır */
{
    const veri = await yeniVeri(); temizlenecek.push(veri);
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

/* 2. Aynı kişi aynı turda iki kez yazarsa tek cevap (bekleme) */
{
    const veri = await yeniVeri(); temizlenecek.push(veri);
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri);
    s.ev.yay('messages.upsert', {
        type: 'notify',
        messages: [
            mesaj('B1', '905111111111@s.whatsapp.net', '!yardim'),
            mesaj('B2', '905111111111@s.whatsapp.net', '!anlat-bana'),
        ],
    });
    const r = await p;
    d(r.cevap, 1, 'bekleme: tek cevap');
    d(r.atlanan, 1, 'bekleme: atlandı');
}

/* 3. Başka kişi cevap alır; Türkçe harfli komut da çalışır */
{
    const veri = await yeniVeri(); temizlenecek.push(veri);
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri);
    s.ev.yay('messages.upsert', {
        type: 'notify',
        messages: [mesaj('C1', '905222222222@s.whatsapp.net', '!yardım')],
    });
    const r = await p;
    d(r.cevap, 1, 'başka kişi + türkçe harf');
    d(s.gonderiler[0].icerik.text.includes('!anlat-bana'), true, 'yardım metni');
}

/* 4. Özel mesaj, eski mesaj, tanınmayan, kendimiz, append: hiçbiri cevaplanmaz */
{
    const veri = await yeniVeri(); temizlenecek.push(veri);
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri);
    s.ev.yay('messages.upsert', {
        type: 'notify',
        messages: [
            mesaj('D1', '905333333333@s.whatsapp.net', '!yardim', { jid: '905333333333@s.whatsapp.net' }),
            mesaj('D2', '905444444444@s.whatsapp.net', '!yardim', { sn: simdi() - 3600 }),
            mesaj('D3', '905555555555@s.whatsapp.net', '!bilinmeyen'),
            mesaj('D4', BEN, '!yardim', { fromMe: true }),
            mesaj('D5', '905666666666@s.whatsapp.net', 'merhaba nasılsın'),
            mesaj('D6', '905777777777@s.whatsapp.net', null),
        ],
    });
    s.ev.yay('messages.upsert', { type: 'append', messages: [mesaj('D7', '905888888888@s.whatsapp.net', 'merhaba')] });
    const r = await p;
    d(r.cevap, 0, 'filtre: cevap yok');
    d(s.gonderiler.length, 0, 'filtre: gönderim yok');
}

/* 5. Tur başına en fazla 5 cevap */
{
    const veri = await yeniVeri(); temizlenecek.push(veri);
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri);
    const liste = [];
    for (let i = 0; i < 7; i++) liste.push(mesaj('E' + i, `90590000000${i}@s.whatsapp.net`, '!yardim'));
    s.ev.yay('messages.upsert', { type: 'notify', messages: liste });
    const r = await p;
    d(r.cevap, 5, 'en fazla 5 cevap');
    d(r.atlanan, 2, '2 atlandı');
}

/* 6. Aynı mesaj iki kez gelirse tek cevap */
{
    const veri = await yeniVeri(); temizlenecek.push(veri);
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri);
    const m = mesaj('F1', '905123123123@s.whatsapp.net', '!yardim');
    s.ev.yay('messages.upsert', { type: 'notify', messages: [m, m] });
    const r = await p;
    d(r.cevap, 1, 'tekrar eden mesaj');
}

/* 7. Durum dosyası: cevaplar / sonlar / islenen */
{
    const veri = await yeniVeri(); temizlenecek.push(veri);
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri);
    s.ev.yay('messages.upsert', { type: 'notify', messages: [mesaj('G1', '905456456456@s.whatsapp.net', '!yardim')] });
    await p;
    const k = JSON.parse(await readFile(join(veri, 'komut.json'), 'utf8'));
    d(typeof k.cevaplar, 'object', 'cevaplar nesnesi');
    d(typeof k.sonlar, 'object', 'sonlar nesnesi');
    d(k.sonlar[JID] > 0, true, 'sohbet işareti yazıldı');
    d(k.islenen.includes('G1'), true, 'işlenen kimliği yazıldı');
}

/* 8. Pencere dolunca kendiliğinden kapanır */
{
    const veri = await yeniVeri(); temizlenecek.push(veri);
    const s = sahteSoket();
    const bas = Date.now();
    const r = await komutlariDinle({
        sock: s, sonZaman: Date.now() + 150, bekle, yaz: sessiz,
        kutuphane, veriKlasoru: veri, beklemeDk: 5,
    });
    const gecenMs = Date.now() - bas;
    d(r.cevap, 0, 'boş pencere');
    d(gecenMs >= 120 && gecenMs < 2000, true, `pencere süresi ~150ms (${gecenMs}ms)`);
    d(s.ev.sayi('messages.upsert'), 0, 'dinleyici kapandı');
}

/* 9. Dinleme aralığı: her dakika değil, aralık dolunca bağlan */
{
    const s = simdi();
    d(dinlemeZamani(0, 5, s), true, 'hiç dinlenmedi → hemen');
    d(dinlemeZamani(undefined, 5, s), true, 'tanımsız → hemen');
    d(dinlemeZamani(s - 60, 5, s), false, '1 dk önce → bekle');
    d(dinlemeZamani(s - 299, 5, s), false, '4:59 önce → bekle');
    d(dinlemeZamani(s - 300, 5, s), true, '5 dk önce → dinle');
    d(dinlemeZamani(s - 60, 1, s), true, 'aralık 1 dk');
    d(dinlemeZamani(s - 60, 0, s), false, 'aralık 0 → en az 5 dk sayılır');
}

/* 10. Bot KAPALIYKEN gelen komut, sonraki turda yakalanır (işaret eski ama mesaj yeni) */
{
    const veri = await yeniVeri(); temizlenecek.push(veri);
    const s0 = simdi();
    await writeFile(join(veri, 'komut.json'), JSON.stringify({
        cevaplar: {}, sonlar: { [JID]: s0 - 400 }, islenen: [],
    }));
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri);
    s.ev.yay('messages.upsert', { type: 'notify', messages: [mesaj('H1', '905321321321@s.whatsapp.net', '!yardim', { sn: s0 - 300 })] });
    const r = await p;
    d(r.cevap, 1, 'çevrimdışı gelen komut cevaplandı');
    d(s.gonderiler.length, 1, 'çevrimdışı: gönderim');
}

/* 11. Aynı mesaj sonraki turda tekrar cevaplanmaz */
{
    const veri = await yeniVeri(); temizlenecek.push(veri);
    await mkdir(veri, { recursive: true });
    const s0 = simdi();
    await writeFile(join(veri, 'komut.json'), JSON.stringify({
        cevaplar: { '905777777777@s.whatsapp.net': s0 - 30 },
        sonlar: { [JID]: s0 - 100 },
        islenen: ['I1'],
    }));
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri);
    s.ev.yay('messages.upsert', { type: 'notify', messages: [mesaj('I1', '905777777777@s.whatsapp.net', '!yardim', { sn: s0 - 90 })] });
    const r = await p;
    d(r.cevap, 0, 'tekrar gönderilen mesaj cevaplanmaz');
}

/* 12. 1 saatten eski mesaja cevap yok */
{
    const veri = await yeniVeri(); temizlenecek.push(veri);
    const s0 = simdi();
    await writeFile(join(veri, 'komut.json'), JSON.stringify({
        cevaplar: {}, sonlar: { [JID]: s0 - 7200 }, islenen: [],
    }));
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri);
    s.ev.yay('messages.upsert', { type: 'notify', messages: [mesaj('J1', '905989898989@s.whatsapp.net', '!yardim', { sn: s0 - 7000 })] });
    const r = await p;
    d(r.cevap, 0, '1 saatten eski: cevap yok');
}

/* 13. Eski biçim durum dosyası (düz {jid: sn}) okunur */
{
    const veri = await yeniVeri(); temizlenecek.push(veri);
    const s0 = simdi();
    await writeFile(join(veri, 'komut.json'), JSON.stringify({ '905654654654@s.whatsapp.net': s0 - 60 }));
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri);
    s.ev.yay('messages.upsert', { type: 'notify', messages: [mesaj('K1', '905654654654@s.whatsapp.net', '!yardim')] });
    const r = await p;
    d(r.cevap, 0, 'eski biçimdeki bekleme korunur');
}

/* 14. 'append' tipiyle (bağlanınca toplu gelen) komut da cevaplanır */
{
    const veri = await yeniVeri(); temizlenecek.push(veri);
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri);
    s.ev.yay('messages.upsert', { type: 'append', messages: [mesaj('L1', '905147147147@s.whatsapp.net', '!yardim')] });
    const r = await p;
    d(r.cevap, 1, 'append tipi cevaplandı');
}

/* 15. Bağlanırken biriken olaylar (tampon) işlenir: çevrimdışı komut kaybolmasın */
{
    const veri = await yeniVeri(); temizlenecek.push(veri);
    const s = sahteSoket();
    const olay = { type: 'notify', messages: [mesaj('T1', '905111222333@s.whatsapp.net', '!yardim')] };
    const { soz: p } = await tur(s, veri, 1200, [olay]);
    const r = await p;
    d(r.cevap, 1, 'tampondan cevap');
    d(s.gonderiler.length, 1, 'tampon: gönderim');
}

/* 16. Komut metinlerinde uzun tire/çift boşluk yok (WhatsApp'ta düzgün görünsün) */
{
    const m = await import('./komutlar.js');
    const kisaKomutlar = ['saat', 'surum', 'yazi-tura', 'kalan', 'sec', 'zar', 'sifre', 'say'];
    for (const ad of m.KOMUT_ADLARI) {
        const t = m.komutMetni(ad);
        d(typeof t === 'string' && t.length > 0, true, `${ad}: metin var`);
        d(/[—–]/.test(t), false, `${ad}: uzun tire yok`);
        d(t.split('\n').some((satir) => satir.trim().includes('  ')), false, `${ad}: satır içi çift boşluk yok`);
        if (!kisaKomutlar.includes(ad)) d(t.length > 60 && t.length < 4000, true, `${ad}: metin uzunluğu makul`);
    }
}

/* 20. Argüman alan komutlar: kalan gün, kelime sayısı, seçim, şifre, zar */
{
    const m = await import('./komutlar.js');
    d(/gün kaldı|gün geçti|O gün bugün/.test(m.komutMetni('kalan', '31.12.2030')), true, 'kalan: tarih çözüldü');
    d(m.komutMetni('kalan', 'abc').includes('Kullanım'), true, 'kalan: bozuk tarih → kullanım');
    const say = m.komutMetni('say', 'bir iki üç');
    d(say.includes('Kelime: 3'), true, 'say: kelime sayısı');
    d(m.komutMetni('say', '').includes('Kullanım'), true, 'say: argümansız kullanım');
    d(m.komutMetni('sec', 'a | b').startsWith('Seçtim: '), true, 'sec: seçim yapıldı');
    const sifre = m.komutMetni('sifre', '10');
    d(/Şifre \(10 karakter\):\n\S{10}\n/.test(sifre), true, 'sifre: 10 karakter');
    d(/^Zar: [1-6]$/.test(m.komutMetni('zar')), true, 'zar: tek zar');
    d(m.komutMetni('zar', '3').includes('Toplam:'), true, 'zar: üç zar');
    d(['Yazı.', 'Tura.'].includes(m.komutMetni('yazi-tura')), true, 'yazi-tura: iki sonuçtan biri');
    d(m.komutArg('!kalan 31.12.2026', 'kalan'), '31.12.2026', 'komutArg: metni ayırdı');
}

/* 17. Saniye cinsinden susma: 3 sn önce cevap verdiysek aynı kişi ard arda yazınca susulur */
{
    const veri = await yeniVeri(); temizlenecek.push(veri);
    const kisi = '905321321321@s.whatsapp.net';
    await writeFile(join(veri, 'komut.json'), JSON.stringify({
        cevaplar: { [kisi]: simdi() - 3 }, sonlar: {}, islenen: [],
    }));
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri, 1200, [], { beklemeDk: null, beklemeSn: 10 });
    s.ev.yay('messages.upsert', { type: 'notify', messages: [mesaj('S1', kisi, '!yardim')] });
    const r = await p;
    d(r.cevap, 0, 'ard arda (3 sn): cevap yok');
    d(r.atlanan, 1, 'ard arda (3 sn): atlandı');
}

/* 18. 12 sn geçtiyse yeni komut yine cevaplanır (5 dakika susma bitti) */
{
    const veri = await yeniVeri(); temizlenecek.push(veri);
    const kisi = '905322322322@s.whatsapp.net';
    await writeFile(join(veri, 'komut.json'), JSON.stringify({
        cevaplar: { [kisi]: simdi() - 12 }, sonlar: {}, islenen: [],
    }));
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri, 1200, [], { beklemeDk: null, beklemeSn: 10 });
    s.ev.yay('messages.upsert', { type: 'notify', messages: [mesaj('S2', kisi, '!yardim')] });
    const r = await p;
    d(r.cevap, 1, '12 sn sonra: cevap var');
}

/* 19. beklemeSn = 0 → sınır kapalı, aynı kişi iki komuta iki cevap */
{
    const veri = await yeniVeri(); temizlenecek.push(veri);
    const kisi = '905323323323@s.whatsapp.net';
    const s = sahteSoket();
    const { soz: p } = await tur(s, veri, 1500, [], { beklemeDk: null, beklemeSn: 0 });
    s.ev.yay('messages.upsert', {
        type: 'notify',
        messages: [mesaj('S3', kisi, '!yardim'), mesaj('S4', kisi, '!anlat-bana')],
    });
    const r = await p;
    d(r.cevap, 2, 'sınır kapalı: iki cevap');
}

for (const v of temizlenecek) await rm(v, { recursive: true, force: true });
console.log(`${gecen} test geçti`);
