/**
 * komutlar.js: grupta `!` ile çağrılan komutların metinleri.
 *
 * Neden ayrı dosya: metinler kodun içine gömülmesin, tek yerde dursun; bot da
 * testler de aynı kaynağı okusun. Bağımlılık yok, saf fonksiyonlar.
 *
 * Bot yalnız bu listedeki komutlara cevap verir. Serbest sohbet yok: tanınmayan
 * mesaja cevap yazılmaz (grupta gürültü olmasın).
 */

/** Bengi'nin siteleri. Yeni site eklemek = buraya bir satır. */
export const SITELER = [
    { ad: 'bengi.org.tr', url: 'https://bengi.org.tr', ne: 'topluluk sitesi: podcast, söyleşiler, duyurular' },
    { ad: 'Dergi Ütopya', url: 'https://dergiutopya.bengi.org.tr', ne: 'dergi: yeni sayı ve bütün sayılar' },
    { ad: 'Üye platformu', url: 'https://uye.bengi.org.tr', ne: 'topluluk işleri, dergi stüdyosu, ekip paneli' },
    { ad: 'Econova', url: 'https://econova.org.tr', ne: 'Econova dergisi' },
    { ad: 'Avalon', url: 'https://thegardenofavalon.space', ne: 'Eser’in kişisel sitesi' },
];

/** Komut adları → üretici. Anahtarlar küçük harf, `!` olmadan. */
export const KOMUTLAR = {
    yardim() {
        return [
            '*Bengi botu — komutlar*',
            '',
            '!anlat-bana — botun ne yaptığını ve Bengi’nin sitelerini anlatır',
            '!yardim — bu liste',
            '',
            'Bot yalnız bu komutlara cevap verir, sohbete karışmaz; aynı kişiye en çok 5 dakikada bir yazar.',
            '',
            'Cevap anında gelmez: bot iş yokken WhatsApp’a her dakika değil, birkaç dakikada bir kısa süre bağlanır. Bu yüzden cevap 1–5 dakika gecikebilir.',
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

/** Komutun cevap metni; tanınmayan komutta null. */
export function komutMetni(ad) {
    const f = KOMUTLAR[ad];
    return typeof f === 'function' ? f() : null;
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
