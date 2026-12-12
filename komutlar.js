/**
 * komutlar.js: grupta `!` ile çağrılan komutların metinleri.
 *
 * Neden ayrı dosya: metinler kodun içine gömülmesin, tek yerde dursun; bot da
 * testler de aynı kaynağı okusun. Bağımlılık yok, saf fonksiyonlar.
 *
 * Bot yalnız bu listedeki komutlara cevap verir. Serbest sohbet yok: tanınmayan
 * mesaja cevap yazılmaz (grupta gürültü olmasın).
 */
import { randomInt } from 'node:crypto';

/** Bengi'nin siteleri. Yeni site eklemek = buraya bir satır. */
export const SITELER = [
    { ad: 'bengi.org.tr', url: 'https://bengi.org.tr', ne: 'topluluk sitesi: podcast, söyleşiler, duyurular' },
    { ad: 'Dergi Ütopya', url: 'https://dergiutopya.bengi.org.tr', ne: 'dergi: yeni sayı ve bütün sayılar' },
    { ad: 'Üye platformu', url: 'https://uye.bengi.org.tr', ne: 'topluluk işleri, dergi stüdyosu, ekip paneli' },
];

/** Komut adları → üretici. Anahtarlar küçük harf, `!` olmadan. */
export const KOMUTLAR = {
    yardim() {
        return [
            '*Bengi botu: komutlar*',
            '',
            '!anlat-bana: botun ne yaptığını ve Bengi’nin sitelerini anlatır',
            '!yardim: bu liste · !surum: bot sürümü',
            '',
            '*Bilgi ve saat*',
            '!saat: Türkiye saati · !kalan 31.12.2026: o güne kaç gün kaldı',
            '',
            '*Yazı işleri*',
            '!say <metin>: karakter, kelime ve satır sayısı',
            '',
            '*Küçük araçlar*',
            '!sec çay | kahve | su: rastgele seçer',
            '!zar [adet]: zar atar · !yazi-tura: yazı mı tura mı',
            '!sifre [uzunluk]: güvenli rastgele şifre (8-64)',
            '',
            '*Site komutları* (yalnız ekip grubunda):',
            '/teslimler · /geciken · /yazilar · /kuyruk · /bugun · /ozet · /sonduyuru · /bulten · /yardim',
            '',
            'Bot yalnız komutlara cevap verir, sohbete karışmaz; aynı kişiye ard arda 10 saniye içinde ikinci cevap yazılmaz.',
            '',
            'Cevap anında gelmez: bot iş yokken WhatsApp’a her dakika değil, birkaç dakikada bir kısa süre bağlanır. Bu yüzden cevap 1-5 dakika gecikebilir.',
        ].join('\n');
    },

    'anlat-bana'() {
        const siteler = SITELER.map((s) => `• ${s.ad}: ${s.url}\n  ${s.ne}`).join('\n');
        return [
            '*Bengi WhatsApp botu*',
            '',
            'Tek işi var: Bengi’nin duyurularını ve ekipten gelen mesajları bu gruba düşürmek. Üye platformuna düzenli olarak “iş var mı” diye sorar; iş varsa bağlanır, mesajı gönderip çıkar. İş yoksa WhatsApp’a yalnız komutlar için seyrek (birkaç dakikada bir) kısa süre bağlanır. Nereye gideceğini, görselli mi gideceğini panel belirler (Yönetim › Komuta › WhatsApp Botu).',
            '',
            'Bot kendi başına duyuru uydurmaz, kimseye özelden yazmaz, gelen mesajlara kendiliğinden cevap vermez. Yalnız aşağıdaki komutlara cevap verir.',
            '',
            '*Bengi’nin siteleri*',
            siteler,
            '',
            'Duyuruların kaynağı üye platformudur; bengi.org.tr ve dergi siteleri oradan beslenir. Bu yüzden bir duyuru bir kez yazılır, her yerde görünür.',
            '',
            'Başka komut için: !yardim',
        ].join('\n');
    },

    surum(arg, ctx = {}) {
        return ['*Bengi botu*', 'Sürüm: ' + (ctx.surum || 'bilinmiyor'), 'Saat: ' + saatMetni(ctx.simdi), 'Komutlar: !yardim'].join('\n');
    },

    saat(arg, ctx = {}) {
        return 'Şu an Türkiye saatiyle ' + saatMetni(ctx.simdi) + '.';
    },

    kalan(arg) {
        const hedef = tarihCoz(arg);
        if (!hedef) return 'Kullanım: !kalan 31.12.2026 (gün.ay.yıl ya da yıl-ay-gün)';
        const gun = Math.round((hedef - bugunTr()) / 86400000);
        if (gun === 0) return 'O gün bugün.';
        return gun > 0
            ? gun + ' gün kaldı (' + tarihMetni(hedef) + ').'
            : Math.abs(gun) + ' gün geçti (' + tarihMetni(hedef) + ').';
    },

    say(arg) {
        const t = String(arg || '').trim();
        if (t === '') return 'Kullanım: !say <metin> (komutun arkasına metni yaz)';
        return [
            'Karakter: ' + t.length + ' (boşluklar dahil)',
            'Kelime: ' + t.split(/\s+/).filter(Boolean).length,
            'Satır: ' + t.split('\n').length,
            'Not: dergi/duyuru metinlerini 2.000 karakter altında tut.',
        ].join('\n');
    },

    sec(arg) {
        const ham = String(arg || '').trim();
        if (ham === '') return 'Kullanım: !sec çay | kahve | su';
        const secenekler = ham.split(/\s*[|,]\s*|\s+ve\s+/).map((x) => x.trim()).filter(Boolean);
        if (secenekler.length < 2) return 'En az iki seçenek yaz: !sec çay | kahve';
        return 'Seçtim: ' + secenekler[rastgele(secenekler.length)];
    },

    zar(arg) {
        const adet = Math.min(10, Math.max(1, parseInt(String(arg || '1').trim(), 10) || 1));
        const atislar = [];
        for (let i = 0; i < adet; i++) atislar.push(1 + rastgele(6));
        const toplam = atislar.reduce((a, b) => a + b, 0);
        return adet === 1 ? 'Zar: ' + atislar[0] : 'Zarlar: ' + atislar.join(' ') + '\nToplam: ' + toplam;
    },

    'yazi-tura'() {
        return rastgele(2) === 0 ? 'Yazı.' : 'Tura.';
    },

    sifre(arg) {
        const uzunluk = Math.min(64, Math.max(8, parseInt(String(arg || '16').trim(), 10) || 16));
        const harfler = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789!@#%+*-_';
        let s = '';
        for (let i = 0; i < uzunluk; i++) s += harfler[rastgele(harfler.length)];
        return 'Şifre (' + uzunluk + ' karakter):\n' + s + '\n\nBunu grupta paylaşma; tek kullanımlık yerde kullan.';
    },
};

/** `anlatbana`, `anlat` gibi yazımları da kabul et. */
const TAKMA_ADLAR = {
    anlatbana: 'anlat-bana',
    anlat: 'anlat-bana',
    help: 'yardim',
    komutlar: 'yardim',
};

/** Türkçe harfleri ASCII'ye indirger: `!yardım` da `!yardim` gibi çalışsın. */
const TR_HARF = { ı: 'i', İ: 'i', ş: 's', Ş: 's', ç: 'c', Ç: 'c', ğ: 'g', Ğ: 'g', ö: 'o', Ö: 'o', ü: 'u', Ü: 'u' };

function sade(metin) {
    return String(metin).replace(/[ıİşŞçÇğĞöÖüÜ]/g, (h) => TR_HARF[h]).toLowerCase();
}

/* ------------------------------------------------------------ küçük yardımcılar */

/** 0 ≤ x < n arası güvenli rastgele tam sayı. */
function rastgele(n) {
    return randomInt(Math.max(1, n | 0));
}

const TR_SAAT = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' });
const TR_TARIH = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', year: 'numeric' });

function saatMetni(simdi) {
    return TR_SAAT.format(simdi instanceof Date ? simdi : new Date());
}

/** Türkiye takvimine göre bugünün UTC gece yarısı (gün farkı hesabı için). */
function bugunTr(simdi) {
    const p = TR_TARIH.format(simdi instanceof Date ? simdi : new Date()).split('.');
    return Date.UTC(Number(p[2]), Number(p[1]) - 1, Number(p[0]));
}

function tarihMetni(ms) {
    return TR_TARIH.format(new Date(ms));
}

/** "31.12.2026", "31/12/2026" ya da "2026-12-31" → UTC ms; anlaşılmazsa null. */
function tarihCoz(arg) {
    const t = String(arg || '').trim();
    let p = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (p) return Date.UTC(+p[1], +p[2] - 1, +p[3]);
    p = t.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
    if (p) return Date.UTC(+p[3], +p[2] - 1, +p[1]);
    return null;
}

/** "!kalan 31.12.2026" → "31.12.2026" (komut adı ve boşluk atılır). */
export function komutArg(metin, ad) {
    if (typeof metin !== 'string') return '';
    const desen = new RegExp('^[!/]\\s*' + String(ad).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b\\s*', 'iu');
    return metin.replace(desen, '').trim();
}

/**
 * Mesajdan komut çıkarır. `!Yardim`, `!yardım`, `!yardim lütfen` gibi yazımlar da olur.
 * Tanınmayan ya da komut olmayan mesajda null döner.
 */
export function komutCoz(metin) {
    if (typeof metin !== 'string') return null;
    const m = metin.trim().match(/^[!/]\s*([a-zA-ZçğıöşüÇĞİÖŞÜ0-9_-]{1,30})/);
    if (!m) return null;
    /* Türkçe harfleri sadeleştir; düz toLowerCase: 'I' → 'ı' olup 'YARDIM' eşleşmesin diye */
    const ad = sade(m[1]).replace(/_/g, '-');
    const tam = TAKMA_ADLAR[ad] || ad;
    return Object.hasOwn(KOMUTLAR, tam) ? tam : null;
}

/** Komutun cevap metni; tanınmayan komutta null. arg: komutun arkasındaki metin. */
export function komutMetni(ad, arg = '', ctx = {}) {
    const f = KOMUTLAR[ad];
    if (typeof f !== 'function') return null;
    const metin = f(arg, ctx);
    return typeof metin === 'string' ? metin : null;
}

/** Mesajdan okunabilir metin (düz metin, açıklama, görsel/video yazısı). */
export function mesajMetni(m) {
    const x = m?.message || {};
    return String(
        x.conversation ||
        x.extendedTextMessage?.text ||
        x.imageMessage?.caption ||
        x.videoMessage?.caption ||
        ''
    ).trim();
}

/** Yardım metninde geçmesi gereken komut adları (testler için). */
export const KOMUT_ADLARI = Object.keys(KOMUTLAR);
