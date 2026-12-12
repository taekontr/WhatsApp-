## Slash komutları (site defteri)

`!yardim` gibi yerel komutlar aynen çalışır. Ayrıca **slash** komutları (`/teslimler`, `/geciken`,
`/yazilar`, `/kuyruk`, `/yardim`) site defterine sorulur:

- Site tarafı: `uye.bengi.org.tr/admin/whatsapp-komut.php` (komutları ekle/kapat) ve
  `POST /api/whatsapp/komut.php` (X-Bengi-Bot-Anahtar).
- Bot tarafı: `.env` içine **`EKIP_GRUP_JID`** yaz (ekip grubunun `1203…@g.us` kimliği).
  Boşsa slash komutları kapalıdır; yalnız yerel komutlar çalışır (güvenli varsayılan).
- Yalnız **ekip grubunda** çalışır; başka grupta siteye hiç sorulmaz. Beyaz liste site tarafında:
  yazma/yıkıcı hiçbir işlem yok; yalnız sayı ve liste cevabı döner.
- Aynı kişi **ard arda** komut yazarsa `KOMUT_BEKLEME_SN` (varsayılan **10 sn**) susulur; 10 sn sonra yeni
  komutuna yine cevap verilir (eski `KOMUT_BEKLEME_DK` artık yalnız geriye uyum için okunur). Tur başına
  `enFazlaCevap` sınırı aynen uygulanır.

# Devir notu — 11–12 Aralık 2026

> **Claude: önce bunu oku.** Bu dosya, 11–12 Aralık 2026'da yapılan işin tamamını,
> sunucunun şu anki durumunu ve sırada bekleyen adımları anlatır. Kod tarafı bitti;
> eksik olan şeylerin çoğu **sunucuda elle atılacak adımlar**.

---

## 0. Nerede ne var

| Depo | Ne | Durum |
|---|---|---|
| `taekontr/uye.bengi.org` | Üye platformu (PHP + MySQL). Dergi stüdyosu, moderasyon, Açık Sayfa'nın arka ucu | `main`, 13 issue kapalı |
| `taekontr/bengi.org.tr` | Halka açık site (PHP). `/yazi-alim`, `/acik-sayfa`, sitemap | varsayılan dal `claude/gallant-bardeen-bsqoq9` |
| `taekontr/WhatsApp-` | **Bu repo**: duyuru botu (Node 22, ESM, Baileys) | `main`, sunucuda çalışıyor |
| `taekontr/dergiutopya.bengi.org.tr`, `taekontr/econova`, `taekontr/thegardenofavalon` | Diğer siteler | Bu işin dışında |

**Sunucu:** Plesk, paylaşımlı hosting (Keyubu). Abonelik kökü `/var/www/vhosts/bengi.org.tr/`;
siteler onun içinde **kardeş klasörler** (`httpdocs`, `uye.bengi.org.tr`, `dergiutopya...`).

**Kritik:** Plesk'in **zamanlanmış görevleri chroot içinde** çalışıyor. Görevde kök `/` =
abonelik kökü, yani bot klasörü görevde **`/WhatsApp-`**; `pwd` → `/`, `HOME` → `/`.
`/var/www/vhosts/...` yolu görevde **yok**.

---

## 1. Site tarafı — yapıldı

### 1.1 Dergi türleri 7 → 4

Eski türler: `edebiyat`, `bilim`, `matematik`, `makale`, `gazete`, `fanzin`, `sanat`.
Yeni: **`edebiyat`, `bilim`, `gazete`, `sanat`**.

- `matematik` → **Bilim / "Problem Köşesi"**
- `makale` → **Edebiyat / "Eleştiri"**
- `fanzin` → yalnız estetik (tür değil); marka **sayı başına `yayin_adi`** ile yaşıyor
- Migration `sql/106` içinde: mevcut kayıtlar yeni türe taşınır, `yayin_adi` doldurulur

### 1.2 Dergi stüdyosu 2.0

`docs/DERGI-STUDYO-2.0.md` (üye deposunda) tam plan + bölüm bölüm "Durum" notları.
Uygulananlar:

- **Gate motoru**: stüdyoda editörün doldurabileceği alan eksikse `eksik` (yayını **bloklar**,
  ≥20 karakter gerekçe ister); yalnız yazarın düzeltebileceği şey `uyari`
- **Sürüm + kilit + geri alma**: yayınlanmış sayı **değişmez**; her işlemin sahibi ve tarihi var
- **Haber masası** aşaması (`sql/108`), gazete türü akışı
- **Dosya/portfolyo**, bilim türü formu, moderasyon ekranı
- Kural: hiçbir şey sessiz olmaz, her türün bir gate'i var, her iş geri alınabilir

### 1.3 Açık Sayfa — `bengi.org.tr/yazi-alim`

Üye olmayanların yazı gönderme alanı. v1 = **yalnız metin** (görseller v2; `acik_gonderi_gorseller`
tablosu atıl duruyor).

- Form: `/yazi-alim`; eski `/yaz` → 301; doğrulama `/yazi-alim/dogrula/<token>`;
  durum `/yazi-alim/durum/<token>`; okuma yüzeyi `/acik-sayfa` + `/acik-sayfa/<slug>`
- Kaynak etiketi: `?kaynak=instagram|whatsapp|qr|dergi|etkinlik`
- **Hesap yok**: e-posta + çift opt-in + gizli jeton. `role='konuk'` satırı **yalnız seçim anında**
  oluşur; `approval_status='bekliyor'` + `onboarding_completed_at=NULL` → tüm onay makinesine görünmez;
  `giris_dene()` reddeder; `u/profil.php` `approval_status='onaylandi'` ister
- Metin `acik_gonderiler` tablosunda (eski `eserler.user_id` nullable fikri bırakıldı)
- Oran sınırı: `X-Bengi-Ziyaretci` başlığı (bengi.org.tr tüm ziyaretçileri tek IP'den proxy'lediği için
  IP ile saymak "3/gün" limitini tüm siteye uyguluyordu)
- Moderasyon: 4 karar + metrikler (`admin/acik-sayfa.php`)
- Hukuki metin: "izin ve beyan" (sözleşme değil); veri sorumlusu **`config.php` içindeki
  `KVKK_VERI_SORUMLUSU`** sabitinden okunur, kodda gömülü değil
- Bengi Kültür **kurum değil** (dernek/vakıf/şirket değil) → metinler topluluk diliyle

### 1.4 Commitler

`taekontr/uye.bengi.org` (`main`) — 49 dosya, +4124 / −206:

```
5278f1d  sql/107: not → aciklama (reserved word hatası)
a249123  #5  gate motoru + tür alanları formu
8008a7e  #6/#7 sürüm + kilit + geri alma
6da29fc  #8  gazete haber masası
6358f62  #10/#11 dosya + portfolyo
90fb6dc  #9  bilim türü
91b4f28  #12/#16 Açık Sayfa altyapısı + zamanlanmış temizlik
e50fefd  doğrulama / geri çekme uçları + X-Bengi-Ziyaretci düzeltmesi
df59d1a  Açık Sayfa e-postaları
f2ef40d  #14 moderasyon + konuk görünmezliği
5258300  #15 okuma ucu
2a5fabb  #4  tools/106-dogrula.php
```

`taekontr/bengi.org.tr` (`claude/gallant-bardeen-bsqoq9`, **varsayılan dal**) — 14 dosya, +964 / −8:

```
4faf3d9  #13 form + durum + doğrulama sayfaları, 3 proxy, .htaccess, assets
d857949  #15 /acik-sayfa + /acik-sayfa/<slug> + sitemap + og_tur
```

Ayrıca `taekontr/uye.bengi.org` **PR #3** → `main` (`f6e61c5`): 7→4 tür, Faz 0 düzeltmeleri,
`sql/106` + `sql/107`, plan dokümanı, changelog 158, manifest.
**13 issue'nun tamamı kapalı, açık issue yok.**

### 1.5 SQL dosyaları

| Dosya | İçerik |
|---|---|
| `sql/106` | stüdyo şeması + 7→4 tür migration |
| `sql/107` | Açık Sayfa tabloları |
| `sql/108` | haber masası aşaması |
| `sql/109` | `veri_erisimi` (log/erişim kaydı) |

---

## 2. Sunucuda BEKLEYEN adımlar (yapılmadı)

Bunlar kodda hazır ama **sunucuya uygulanmadı**:

1. Üye platformu → **Kurulum → "GitHub'dan çek"** → sonra `sql/106`, `107`, `108`, `109` uygula
2. `uye.bengi.org.tr/config.php` içine:
   ```php
   define('KVKK_VERI_SORUMLUSU', 'Eser Çalıkuşu');
   ```
   (`includes/kurulum.php:479` bu sabit yoksa uyarıyor; Açık Sayfa yayına çıkmadan önce şart)
3. `bengi.org.tr` dosyalarını çek — **varsayılan dal `claude/gallant-bardeen-bsqoq9`**
4. **SMTP çalışmalı** — Açık Sayfa'nın doğrulama/durum e-postaları buna bağlı
5. `tools/106-dogrula.php`'yi bir **DB kopyasında** çalıştır (migration doğrulaması);
   yerelde MySQL olmadığı için hiç çalıştırılmadı

> **Açık Sayfa uçtan uca hiç canlı denenmedi** (yerelde DB yok). İlk gerçek gönderim
> dikkatle izlenmeli: form → e-posta → doğrulama → moderasyon kararı → okuma yüzeyi.

---

## 3. WhatsApp botu — çalışıyor

### 3.1 Mimari

- Site modu: `.env` içinde `SITE_ANAHTARI` doluysa bot **panelden yönetilir**
  (`uye.bengi.org.tr/api/whatsapp/bot.php`), eski `WHATSAPP_GRUP` ayarları okunmaz
- Sunucuda **her dakika bir tur** (`bot.js tektur`): `nabiz` atar, sırada mesaj varsa
  WhatsApp'a bağlanır, gönderir, çıkar
- Kendi kilidi var: `veri/tur.kilit` (10 dakikadan eski kilit yarıda kalmış sayılır)
- Panel: `Yönetim → Komuta → WhatsApp Botu` (eşleştirme, gruplar, gönderim anahtarı, günlük)

### 3.2 Kurulum yeri

```
/var/www/vhosts/bengi.org.tr/WhatsApp-/     ← httpdocs DIŞINDA
    bot.js  package.json  node_modules/     ← node_modules zip'te hazır (62 paket, native yok)
    node/                                   ← Node 22.24.0 (gömülü)
    kutuphane/                              ← glibc 2.36 yükleyici + 7 kütüphane
    .env                                    ← 600, canlı anahtar
    basla.sh                                ← görev bunu çağırıyor
    veri/                                   ← WhatsApp oturumu + bot.log
```

### 3.3 Chroot bulgusu (bunu tekrar keşfetmeye gerek yok)

Plesk görev kabuğunda:

- `dirname`, `date`, `wc`, `mkdir` **yok** → ilk `calistir.sh` "command not found" ile öldü
- `node` yok, `/opt/plesk/node` **görünmüyor** (`find / -name node` boş)
- Node ikili dosyası çalıştırılınca: `error while loading shared libraries: libdl.so.2`
  → chroot'ta **glibc çalışma zamanı kırpılmış**; bash var, gerisi yok

**Çözüm (şu an sunucuda bu var):**

1. Node, bot klasörünün içine kondu (`node/`) — Plesk'in Node'u beklenmiyor
2. `node_modules` zip'te hazır — sunucuda `npm`/internet gerekmiyor
3. `kutuphane/` içine **Debian 12 / glibc 2.36** yükleyicisi + kütüphaneler kondu:
   `ld-linux-x86-64.so.2`, `libc.so.6`, `libm.so.6`, `libpthread.so.0`, `libdl.so.2`,
   `librt.so.1`, `libgcc_s.so.1`, `libstdc++.so.6` (kaynağı: `kutuphane-hazirla.sh`)
4. `basla.sh` Node'u **kendi yükleyicisiyle** çalıştırıyor:
   ```
   kutuphane/ld-linux-x86-64.so.2 --library-path kutuphane node/bin/node --env-file=.env bot.js tektur
   ```
   Yani chroot'un hiçbir kütüphanesine ihtiyaç yok

### 3.4 Zamanlanmış görev (Plesk)

**Nereye:** Web Siteleri ve Alan Adları → bengi.org.tr → **Zamanlanmış Görevler** (abonelik seviyesi)

| Alan | Değer |
|---|---|
| Tür | Bir komutu çalıştır |
| Komut | `/bin/bash /WhatsApp-/basla.sh` |
| Zamanlama | Cron stili → `* * * * *` |
| Uyarı | Bilgilendirme |
| Etkin | ✓ |

> Görevde tam yol **kullanma**: chroot'ta `/WhatsApp-` doğru yoldur.
> `/var/www/vhosts/...` yazarsan "0 saniyede hata" alırsın.

### 3.5 Anahtar ve eşleştirme

- Site anahtarı: `bwb_` + 48 hex (52 karakter). Panelde **bir kez** gösterilir; yalnız sha256'sı saklanır.
  **Panelde "Anahtar oluştur"a tekrar basarsan** `.env`'deki anahtar geçersiz olur → `.env` güncellenmeli.
- Bot anahtarı `X-Bengi-Bot-Anahtar` başlığıyla yollar; `api/whatsapp/bot.php` bunu doğrular.
- Eşleştirme akışı: panelde **Eşleştir** → bot bir sonraki turunda (≤60 sn) WhatsApp'a bağlanır →
  QR'ı siteye yollar → panel 2,5 saniyede bir sorar ve çizer
- Süreler: QR ~20 sn'de yenilenir, 90 sn "taze" sayılır; tur başına pencere 240 sn;
  istek toplam **10 dakika** (`WB_ESLESTIRME_DK`) yaşar
- QR okutulamıyorsa (numaranın kendi telefonunda açıksa) panelde **"kod girerek"** (8 hane, 180 sn)

### 3.6 Doğrulama kanıtı (12 Aralık)

Gömülü kütüphanelerle, canlı siteye karşı:

```
HTTP 200
Site: https://uye.bengi.org.tr/api/whatsapp/bot.php
Numara: bağlı değil (panelden eşleştir)
Anahtar doğru. Gönderim kapalı, sırada 0 mesaj.
```

Yani anahtar geçerli, site erişilebilir, DNS/TLS sorunsuz. **Eşleştirme ve ilk gönderim
kullanıcı tarafından yapıldı (çalıştığını bildirdi).**

### 3.7 Sorun giderme

| Belirti | Bak |
|---|---|
| Panelde "Bot sessiz" | `WhatsApp-/veri/bot.log`; görev etkin mi, komut `/WhatsApp-/basla.sh` mi |
| `HATA: kutuphane/... yok` | `kutuphane/` çıkarılmamış → `WhatsApp-kutuphane.zip`'i `WhatsApp-/` içine aç |
| `HATA: node/bin/node yok` | zip eksik açılmış |
| `error while loading shared libraries` | `basla.sh` yerine doğrudan `node` çağrılıyor olabilir |
| `HATA: .env yok` | `.env` çıkarılmamış ya da izinler bozuk (600 olmalı) |
| QR hiç gelmiyor | görev çalışmıyor ya da 10 dakikalık istek penceresi doldu → tekrar **Eşleştir** |
| "Oturum kapandı" | numara WhatsApp tarafından düşürüldü → `veri/` yedekten geri ya da yeniden eşleştir |

- `veri/` = numaranın oturumu. **Silinirse yeniden eşleştirme gerekir.**
- Günlük büyürse: `veri/bot.log` temizlenebilir (döndürme sunucuda yok; `basla.sh` yerleşik komut
  kullanmadığı için `logrotate` de yok).
- Plesk arayüzünden görev düzenlenirse crontab satırı düşebilir; ara ara `crontab -l | grep WhatsApp-`
  (SSH'de) ya da görev listesinden kontrol et.

---

### 3.8 Gruptaki komutlar (v2.1.0, 12 Aralık)

Bot artık turunda bir süre bağlı kalıp **iki komuta** cevap veriyor: `!yardim`, `!anlat-bana`.

- Mimari aynı: dakikada bir tur, ama **iş yokken her dakika WhatsApp'a bağlanılmıyor**. Komutlar için
  `KOMUT_ARALIGI_DK`da bir (varsayılan **5 dk**) kısa pencere açılıyor (`KOMUT_PENCERE_SN`, varsayılan
  **25 sn**; 15–45). Cevap gecikmesi 1–5 dakika. İş varsa (gönderim/grup listesi) zaten bağlı olduğu için
  o turda dinlemek ek bağlantı değil. En son dinleme zamanı `veri/dinleme.json`'da; çökme olursa
  her dakika yeniden bağlanma döngüsü olmaz.
- **Yük/risk (ölçüm değil, hesap):** her dakika bağlanmak günde 1440 el sıkışma; 5 dakikada bir 288.
  Her el sıkışması kaba bir tahminle 30–150 KB (TLS + Noise + uygulama durumu) → günde ~10–45 MB,
  ayda ~0,3–1,3 GB. Node süreci başına tepe bellek ~60–120 MB, süreç ~25–35 sn yaşıyor; paylaşımlı
  hostingin cron limitleri için sorun değil. Telefon tarafında pil/trafik yükü yok (çoklu cihazda
  mesajlar cihaza ayrı şifrelenir); risk **hesap** riski: bağlantı sıklığı değil, resmî olmayan istemci
  + mesaj hacmi + şikâyet. Bu yüzden aralık 5 dk, mesaj hızı zaten tur başına 3.
- `komutlar.js` — komut metinleri + site listesi (**tek yer**: yeni site = bir satır).
- `komut-dinleyici.js` — dinleme/cevaplama; bağımlılıkları dışarıdan aldığı için sahte soketle test
  edilebiliyor (`test-komut.mjs`, 21 doğrulama, WhatsApp'a bağlanmadan).
- Kurallar: yalnız grup (özelden yok), yalnız `!` + tanımlı komut, gönderen başına 5 dakikada bir,
  tur başına en fazla 5 cevap, kendi mesajları ve geçmiş mesajlar yok sayılır.
- `veri/komut.json`: gönderen başına son cevap zamanı (7 günden eskisi atılır), sohbet başına
  "son görülen mesaj zamanı" ve son 100 mesaj kimliği.
- **v2.4 düzeltmesi:** eski sürüm yalnız tur başından sonraki mesajlara bakıyordu; bot kapalıyken
  gelen komut bir sonraki pencerede "geçmiş" sayılıp yok sayılıyordu (kullanıcı 7 dakika bekledi,
  cevap gelmedi). Artık sohbet işareti kullanılıyor: mesaj işaretten yeniyse, tur başında gelmemiş
  olsa da cevaplanır. 1 saatten eski mesajlara cevap yok; aynı mesaj kimliği ikinci kez işlenmez.
  `!yardım` gibi Türkçe harfli yazımlar da `!yardim` sayılıyor.
- **v2.5:** `messages.upsert` tipi `append` de işleniyor (bağlanınca toplu gelen mesajlar;
  çevrimdışı biriken komutlar bu yolla gelebiliyor). `KOMUT_DEBUG=1` ile bot gördüğü her grup
  mesajını ve atlama nedenini günlüğe yazıyor — sorun çözerken ilk bakılacak yer.
- Kapatma: `.env` → `GRUP_KOMUTLARI=0`. Panelde "Gönderim açık" kapalıysa komutlar da susar.
- **v2.6:** `messages.upsert` kancası soket yaratılır yaratılmaz takılıyor; bağlanma anındaki
  (çevrimdışı birikmiş) mesajlar tampona alınıp pencere açılınca işleniyor. Öncesinde dinleyici
  bağlantı kurulduktan sonra takıldığı için o mesajlar kaybolabiliyordu ("sadece çevrimiçiyken
  yazarsam cevap veriyor" belirtisinin teknik sebebi).
- **Yapılmayan:** dergi sayısı yayınlanınca otomatik duyuru. Bunun için site tarafında
  (`admin/dergi-sayi.php` yayın akışı) `wb_gruba_yaz('topluluk', ...)` kancası gerekir; şimdilik
  duyuru yolunu kullanıyor: genel duyuru yayına girince bot kendiliğinden atıyor.

### 3.9 GitHub'dan otomatik güncelleme (v2.3.0)

Sunucuda git/curl/tar yok. Bu yüzden `guncelle.mjs` GitHub API'sinden indirir:

- Depo **public** (12 Aralık 2026): jeton gerekmiyor. `guncelle.env` yalnız `GITHUB_DEPO` + `GITHUB_DAL`.
  (Tekrar özel yapılırsa salt-okunur `GITHUB_JETON` şart; jetonsuz sınır saatte 60 istek.)
- `guncelle.sh`: chroot uyumlu sarmalayıcı (kutuphane + node ile `guncelle.mjs`)
- Plesk görevi: `/bin/bash /WhatsApp-/guncelle.sh`, `20 * * * *`
- Dosya listesi sabit (`DOSYALAR`); `.env`, `veri/`, `node/`, `node_modules/`, `kutuphane/` asla dokunulmaz
- Bozuk JS yazarsa hepsini geri alır; `package-lock.json` değişirse `npm ci` + geri alma
- Durum: `.guncelle.json` (son commit), günlük: `veri/guncelle.log`
- Test: `test-guncelle.mjs` — sahte GitHub sunucusu, 18 doğrulama

## 4. Eser'in bilgisayarındaki dosyalar

| Yol | Ne |
|---|---|
| `/home/eserlab/WhatsApp-botu/` | Botun kaynak kopyası (`.env` canlı anahtarla) |
| `/home/eserlab/WhatsApp-sunucu-hazir.zip` | Tam paket: bot + node + node_modules + kutuphane (55,7 MB) |
| `/home/eserlab/WhatsApp-kutuphane.zip` | Yalnız kütüphane + `basla.sh` (2,1 MB) — sunucuya bu atıldı |
| `/home/eserlab/kur-whatsapp.sh` | Tek seferlik kurulum betiği (yerelde çalışmaz; sunucu içindir) |
| `/home/eserlab/projeler/uye.bengi.org` | Üye platformu klonu |
| `/home/eserlab/projeler/bengi.org.tr` | Halka açık site klonu |

> Burada `node`/`npm` **kurulu değil**; bu yüzden `npm ci` sunucuda değil, paket hazırlanırken
> başka bir makinede yapıldı. Zip'ler canlı anahtar taşıyor: paylaşma, depoya koyma.

---

## 5. Bilinçli olarak yapılmayanlar

- Stüdyo formunun yanında **canlı önizleme** (`data-onizleme`) — ertelendi
- Açık Sayfa'da **görsel gönderimi** — v2; `acik_gonderi_gorseller` tablosu atıl
- Problem Köşesi için **okuyucudan çözüm toplama** — editör elle giriyor
- `tools/106-dogrula.php` hiç çalıştırılmadı (DB yok)
- Yerelde MySQL olmadığı için Açık Sayfa akışı **uçtan uca test edilmedi**
- `/home/eserlab/WhatsApp-` (eski yarım klon, yalnız `.git`) silinebilir

---

## 6. Hızlı komutlar

```bash
# Botu elle bir tur çalıştır (chroot dışından, SSH'de):
/bin/bash /var/www/vhosts/bengi.org.tr/WhatsApp-/basla.sh
tail -20 /var/www/vhosts/bengi.org.tr/WhatsApp-/veri/bot.log

# Görev gerçekten kurulu mu (SSH):
crontab -l | grep WhatsApp-

# Node + kütüphane sağlam mı:
/var/www/vhosts/bengi.org.tr/WhatsApp-/kutuphane/ld-linux-x86-64.so.2 \
  --library-path /var/www/vhosts/bengi.org.tr/WhatsApp-/kutuphane \
  /var/www/vhosts/bengi.org.tr/WhatsApp-/node/bin/node -v
```

Plesk chroot'unda (`/WhatsApp-`):

```bash
/bin/bash /WhatsApp-/basla.sh dene   # tek seferlik bağlantı/anahtar sınaması, gönderim yapmaz
```
