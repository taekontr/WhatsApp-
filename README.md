# Bengi WhatsApp duyuru botu

Yönetim > Genel Site > Duyurular'da yayına giren duyuruları ve panelden yazılan mesajları WhatsApp
gruplarına atar. **2.0 ile bot üye sitesinden yönetilir:** numarayı Yönetim > Komuta > WhatsApp Botu
sayfasında QR okutarak bağlarsın, grupları orada seçersin, gönderimleri orada görürsün. Sunucuda
terminal gerekmez. Eski yol (grup kimliğini `.env`'ye yazıp terminalde QR okutmak) hâlâ çalışır,
aşağıda "Eski yol" başlığında duruyor.

## Önce bunu oku: numara kapanabilir

Bot, WhatsApp'ın resmi olmayan bir kütüphanesiyle (Baileys, açık kaynak) çalışır. Bu WhatsApp'ın
kullanım koşullarına aykırıdır ve WhatsApp numarayı kapatabilir. Bu yüzden:

- **Yalnız yan numarayı bağla.** Kendi numaranı ya da Bengi'nin ana numarasını asla bağlama.
- Bot yalnız tek bir gruba, birkaç dakikada bir ve az mesaj atar; kimseye özelden yazmaz,
  gelen mesajlara cevap vermez. Bu riski azaltır ama sıfırlamaz.
- Numara kapanırsa bot "Oturum kapandı" der ve durur. Duyurular yine sitede ve paylaş düğmesinde durur.

## Önerilen kurulum: panelden yönetim (site modu)

Bu modda bot her dakika kısa bir tur atar: siteye "iş var mı" diye sorar, iş yoksa WhatsApp'a hiç
bağlanmadan çıkar. Panelde Eşleştir'e bastıysan QR'ları panele yollar; sırada mesaj varsa bağlanır,
gönderir, sonucu panele yazar. Duyurular ve mesajlar gruba en geç bir iki dakikada gider.

1. **Sitede hazırla:** Yönetim > Kurulum'dan güncellemeyi kur (`sql/102`). Sonra Yönetim > Komuta >
   WhatsApp Botu > Kurulum kartında **Anahtar oluştur**'a bas. Anahtar yalnız bir kez görünür, `.env`
   satırlarını oradan kopyala.
2. **Bilgisayarında klasörü hazırla** (Node.js 20.6 ya da üstü):
   ```bash
   git clone https://github.com/taekontr/WhatsApp-.git
   cd WhatsApp-
   npm ci --omit=dev
   cp .env.ornek .env
   ```
   `.env`'ye paneldeki üç satırı yapıştır: `SITE_API`, `SITE_ANAHTARI`, `VERI_KLASORU=veri`.
   Numarayı burada bağlamana gerek yok.
3. **Paketle ve yükle:** klasörün tamamını (`node_modules` ve `.env` dahil) zip'le, Plesk > Dosyalar'da
   aboneliğin ana klasörüne yükle ve aç. **httpdocs'un içine koyma.** Örnek yol:
   `/var/www/vhosts/ALAN_ADI/WhatsApp-`.
4. **Görevi ekle:** Plesk > Zamanlanmış Görevler > Görev Ekle > "Bir komut çalıştır":
   ```
   cd /var/www/vhosts/ALAN_ADI/WhatsApp- && /opt/plesk/node/22/bin/node --env-file=.env bot.js tektur >> veri/bot.log 2>&1
   ```
   Zamanlama: Cron tarzı `* * * * *` (her dakika). Node yolunu Plesk > Araçlar ve Ayarlar > Node.js'ten
   kontrol et. Eski 15 dakikalık görev varsa onu sil; iki görev aynı anda çalışmasın.
5. **Numarayı bağla:** panelde Eşleştir'e bas. Bir iki dakika içinde QR kodu sayfada çıkar; yan numaranın
   telefonunda WhatsApp > Bağlı cihazlar > Cihaz bağla ile okut. QR okutmak zorsa "kodla bağla"yı seç,
   numarayı yaz, çıkan 8 haneli kodu telefonda "Telefon numarasıyla bağla"ya gir.
6. **Grupları seç ve aç:** bağlandıktan sonra bot numaranın gruplarını panele yollar. Ayarlar kartında
   Topluluk ve Ekip duyuru gruplarını seç, **Gönderim açık**'ı işaretle, kaydet.

Panelde "Bot sessiz" yazıyorsa görev çalışmıyordur: `veri/bot.log`'a bak. Komutu elle denemek için
`node --env-file=.env bot.js dene` anahtarın doğru olduğunu ve sıradaki mesaj sayısını yazar.

Site modunda çalışan komutlar:

| Komut | Ne yapar |
|---|---|
| `bot.js tektur` | Bir tur atar ve çıkar (Plesk görevi bunu çalıştırır) |
| `bot.js` | Sürekli açık sunucuda dakikada bir tur atar |
| `bot.js dene` | Anahtarı ve bağlantıyı dener, hiçbir şey göndermez |

Diğer modüller WhatsApp'a bu kuyruktan yazar: sitede `wb_gruba_yaz('ekip', $metin)` çağrısı mesajı
sıraya koyar, bot bir sonraki turda gönderir (ayrıntı sitenin `includes/whatsapp_bot.php` dosyasında).

## Gruptaki komutlar (site modu)

Bot, turunda bir süre bağlı kalıp **yalnız** şu komutlara cevap verir:

| Komut | Ne yapar |
|---|---|
| `!anlat-bana` | Botun ne yaptığını ve Bengi'nin sitelerini (bengi.org.tr, Dergi Ütopya, üye platformu, Econova, Avalon) anlatır |
| `!yardim` | Komut listesi |

- Cevap anında değil: bot **iş yokken her dakika bağlanmaz**. Komutlar için en fazla
  `KOMUT_ARALIGI_DK`da bir (varsayılan **5 dk**) kısa bir pencere açar (`KOMUT_PENCERE_SN`, varsayılan **25 sn**).
  Bu yüzden cevap **1–5 dakika** gecikebilir. İş varsa (gönderilecek mesaj / grup listesi) bot zaten bağlıdır,
  o turda dinlemek **ek bağlantı** getirmez.
- Bot **kapalıyken** gelen komut kaybolmaz: sohbet başına "son görülen zaman" işareti tutulur,
  bir sonraki pencerede yakalanır (1 saatten eski mesajlara cevap yazılmaz).
- Bağlantı **kurulurken** gelen mesajlar da kaçmaz: `messages.upsert` kancası soket oluşturulur
  oluşturulmaz takılır, olaylar tamponlanır ve pencere açılınca sırayla işlenir (v2.6).
- `!yardım`, `!YARDIM`, `!Yardim` aynı sayılır (Türkçe harfler sadeleştirilir).
- Yalnız **grup** sohbetleri: özelden cevap yok. Yalnız `!` ile başlayan, tanımlı komutlar; normal sohbete karışmaz.
- Aynı kişiye **5 dakikada bir** cevap, tur başına en fazla 5 cevap; botun kendi mesajları ve geçmiş mesajlar yok sayılır.
- Metinler `komutlar.js` içinde: yeni site eklemek bir satır, yeni komut eklemek bir fonksiyon.
- Kapatmak: `.env`'de `GRUP_KOMUTLARI=0`. Aralık/istek sıklığı: `KOMUT_ARALIGI_DK`, `KOMUT_PENCERE_SN` (15–45).
- Sorun çözerken: `.env`'ye `KOMUT_DEBUG=1` ekle → bot gördüğü her grup mesajını ve neden atladığını
  `veri/bot.log`'a yazar (`Gördüm: tip=… metin=…`, `Komut atlandı (…).`). İş bitince sil.
- Panelde **Gönderim açık** kapalıysa bot komutlara da cevap vermez (tek anahtar).

**Yük/risk:** her dakika bağlanmak günde 1440 el sıkışması demek. 5 dakikalık aralıkla bu **288**'e düşer;
iş olan turlar zaten bağlı olduğu için ek maliyet yok. Bağlantı sayısı düştükçe hem hosting yükü
hem numaranın "sürekli yeniden bağlanan istemci" görünmesi azalır.

## GitHub'dan otomatik güncelleme

Sunucuda `git`, `curl`, `tar` yok (Plesk görev kabuğu chroot). Bu yüzden bot kendini
**GitHub API'siyle** günceller: `guncelle.mjs` dalın son commit'ini sorar, değişen dosyaları
indirir, yazar ve sözdizimini denetler.

**Depo herkese açık (public)** — bu yüzden **jeton gerekmiyor**.

**Bir kez yapılacaklar**

1. Sunucuda `WhatsApp-/guncelle.env` dosyasını oluştur (izin `600`):
   ```
   GITHUB_DEPO=taekontr/WhatsApp-
   GITHUB_DAL=main
   ```
2. Plesk → Zamanlanmış Görevler → Görev Ekle:
   - Tür: **Bir komutu çalıştır**
   - Komut: `/bin/bash /WhatsApp-/guncelle.sh`
   - Zamanlama: Cron stili → `20 * * * *` (saat başı, dakika 20)
   - Uyarı: Bilgilendirme

> Jetonsuz GitHub sınırı **saatte 60 istek**. Saatlik görev = 1 istek → bol bol yeter.
> Depoyu tekrar özel yaparsan `guncelle.env`'ye `GITHUB_JETON=` satırı eklemen gerekir.

**Ne yapar / neye dokunmaz**

- Güncellenenler: `bot.js`, `komutlar.js`, `komut-dinleyici.js`, `package*.json`, `basla.sh`,
  `guncelle.sh`, `guncelle.mjs`, `README.md`, `DEVIR-NOTU.md`, `.env.ornek`…
- **Asla dokunmaz:** `.env`, `guncelle.env`, `veri/`, `node/`, `node_modules/`, `kutuphane/`
- Yazdığı JS dosyalarını `node --check` ile denetler; bozuksa **hepsini eski hâline döndürür**
- `package-lock.json` değiştiyse gömülü npm ile `npm ci` çalıştırır; başarısız olursa
  `node_modules`'ü geri koyar
- Günlük: `veri/guncelle.log`. "Güncel (abc1234)" dışında bir şey yazmıyorsa sorun yok.

İlk kurulumdaki büyük zip (Node + kütüphaneler) yine elle yüklenir; sonrasında her şey GitHub'dan gelir.

## Eski yol: grup kimliği `.env`'de

`SITE_ANAHTARI` boşsa bot eski gibi çalışır: herkese açık duyuru listesine bakar, `WHATSAPP_GRUP`'a atar.

## Nasıl çalışır (eski yol)

1. Birkaç dakikada bir `https://uye.bengi.org.tr/api/genel/duyurular.php`'ye bakar. Bu, bengi.org.tr'nin
   gösterdiği herkese açık duyuru listesi; anahtar ya da veritabanı şifresi gerekmez.
2. Daha önce atmadığı bir duyuru görürse metnini (sitenin hazırladığı WhatsApp metni: başlık kalın,
   gövde düz yazı) ve varsa görselini duyuru grubuna yollar.
3. Gönderdiklerini `durum.json`'a yazar, aynı duyuruyu iki kez atmaz. İleri tarihli bir duyuru,
   yayın saati gelince gider. Sonradan düzenlenen bir duyuru yeniden gitmez.
4. **İlk açılışta** o an yayında olan duyuruları gönderilmiş sayar; eski duyuruları gruba boca etmez.

## Kurulum

Node.js 20.6 ya da üstü gerekir (`node -v`). Sürekli açık bir sunucun yoksa aşağıdaki
"Plesk'te zamanlanmış görevle kurulum" bölümüne geç.

```bash
# Depoyu botun çalışacağı sunucuya kopyala
cd WhatsApp-
npm ci
cp .env.ornek .env
```

### 1. Yan numarayı bağla

```bash
npm run gruplar
```

Terminalde bir QR çıkar. Yan numaranın telefonunda **WhatsApp > Bağlı cihazlar > Cihaz bağla** deyip
okut. QR okutmak zorsa (ör. eski telefonun küçük ekranında) `.env`'de `ESLESTIRME_NUMARASI`'na
yan numarayı ülke koduyla yaz (ör. `905xxxxxxxxx`): QR yerine 8 haneli bir kod çıkar, telefonda
"Telefon numarasıyla bağla" deyip onu girersin.

Bağlanınca numaranın içinde olduğu gruplar kimlikleriyle listelenir.

### 2. Duyuru grubunu seç

Listede `TOPLULUK DUYURU GRUBU` etiketli satırın başındaki kimliği (`...@g.us`) `.env`'deki
`WHATSAPP_GRUP`'a yaz.

Topluluğun duyuru grubuna yalnız yöneticiler yazabilir: yan numarayı önce Bengi Topluluğu'na ekle ve
duyuru grubunda **yönetici** yap. Listede "sen yönetici DEĞİLSİN" yazıyorsa bot oraya yazamaz.

### 3. Önce dene, sonra başlat

```bash
npm run dene    # WhatsApp'a bağlanmaz; şu an neyin gideceğini ekrana yazar
npm run basla   # botu başlatır
```

Bot sürekli açık kalmalı. Sunucuda kapanınca kendiliğinden yeniden açılsın diye bir süreç yöneticisi
kullan, örneğin:

```bash
npm install -g pm2
pm2 start "npm run basla" --name bengi-whatsapp
pm2 save && pm2 startup
```

## Azure'da kurulum (GitHub Öğrenci Paketi)

Azure for Students ile 12 ay ücretsiz gelen küçük Linux sunucu bu bot için yeter. Ücretsiz kapsamda
olan **Standard_B2ats_v2** (2 çekirdek, 1 GB RAM, AMD) en uygunu.

1. Azure portalında **Ücretsiz hizmetler** sayfasından bir **Linux sanal makinesi** oluştur:
   Ubuntu Server 24.04, boyut **Standard_B2ats_v2**, kimlik doğrulama **SSH anahtarı**,
   gelen bağlantılarda yalnızca **SSH (22)** açık olsun. Disk olarak ücretsiz kapsamdaki
   küçük diski (P6, 64 GB) seç. Bot web'e hiçbir port açmaz.
2. Depo gizli olduğu için klasörü kendi bilgisayarından kopyala:
   ```bash
   git clone https://github.com/taekontr/WhatsApp-.git
   scp -i anahtar.pem -r WhatsApp- azureuser@SUNUCU_IP:~/
   ```
3. Sunucuya bağlan ve kurulum betiğini çalıştır:
   ```bash
   ssh -i anahtar.pem azureuser@SUNUCU_IP
   cd ~/WhatsApp- && bash sunucu-kur.sh
   ```
   Betik Node.js 22'yi kurar, bağımlılıkları indirir ve botu `bengi-whatsapp` adlı sistem
   servisi olarak tanımlar. Servisi kendisi başlatmaz.
4. Yan numarayı bağla ve grubu seç (yukarıdaki 1. ve 2. adım): `npm run gruplar`,
   sonra `nano .env` ile `WHATSAPP_GRUP`'u doldur, `npm run dene` ile kontrol et.
5. Servisi aç ve günlüğü izle:
   ```bash
   sudo systemctl enable --now bengi-whatsapp
   journalctl -u bengi-whatsapp -f
   ```

Servis çökerse 30 saniye sonra kendiliğinden yeniden açılır. Numaranın oturumu kapanırsa ya da
ayar eksikse bot 2 koduyla durur ve **yeniden denemez**; `journalctl` ne yapman gerektiğini yazar.
Düzelttikten sonra `sudo systemctl restart bengi-whatsapp`.

## Plesk'te zamanlanmış görevle kurulum (15 dakikada bir)

Sürekli açık bir sunucu yoksa bot, Plesk'in **Zamanlanmış Görevler**'iyle 15 dakikada bir kısa süre
çalışabilir. `tektur` komutu önce duyuru listesine bakar; yeni duyuru yoksa WhatsApp'a hiç bağlanmadan
çıkar. Yeni duyuru varsa bağlanır, gönderir, kapanır. Duyurular gruba en geç 15 dakikada gider. Bu yolla
gruplarda sohbet ve komutlar çalışmaz, çünkü onlar için botun sürekli açık olması gerekir.

Plesk'te terminal olmadığı için numarayı kendi bilgisayarında bağlayıp klasörü öyle yüklersin.

1. **Bilgisayarında hazırla** (Node.js 20.6 ya da üstü):
   ```bash
   git clone https://github.com/taekontr/WhatsApp-.git
   cd WhatsApp-
   npm ci --omit=dev
   cp .env.ornek .env
   ```
   `.env`'de `VERI_KLASORU=veri` yap. Böylece oturum ve durum dosyası klasörün içindeki `veri/`'de durur.
2. **Yan numarayı bağla:** `npm run gruplar`, QR'ı yan numarayla okut. Çıkan listeden duyuru grubunun
   kimliğini `.env`'deki `WHATSAPP_GRUP`'a yaz. `npm run dene` ile kontrol et.
3. **Paketle:** klasörün tamamını (`node_modules`, `.env` ve `veri/` dahil) zip'le. Bundan sonra botu
   bilgisayarında çalıştırma; aynı oturum iki yerde açılırsa WhatsApp birini düşürür.
4. **Yükle:** Plesk > Dosyalar'da zip'i aboneliğin ana klasörüne yükle ve aç. **httpdocs'un içine koyma**,
   yoksa `.env` ve oturum dosyaları web'den okunabilir. Örnek yol: `/var/www/vhosts/ALAN_ADI/WhatsApp-`.
5. **Node'u bul:** Plesk > Araçlar ve Ayarlar > Node.js'te yüklü sürümlere bak. 20.6 ya da üstü bir sürüm
   lazım; yolu genelde `/opt/plesk/node/22/bin/node` gibidir.
6. **Görevi ekle:** Plesk > Zamanlanmış Görevler > Görev Ekle > "Bir komut çalıştır":
   ```
   cd /var/www/vhosts/ALAN_ADI/WhatsApp- && /opt/plesk/node/22/bin/node --env-file=.env bot.js tektur >> veri/bot.log 2>&1
   ```
   Zamanlama: Cron tarzı `*/15 * * * *`. İlk tur o an yayında olan duyuruları gönderilmiş sayar,
   sonrakileri atar.

Bir şey gitmiyorsa `veri/bot.log`'a bak. "Oturum kapandı" yazıyorsa `veri/oturum`'u sil ve 1. ile 4.
adımları yeniden yap.

## Ayarlar (`.env`)

| Ayar | Ne işe yarar | Varsayılan |
|---|---|---|
| `WHATSAPP_GRUP` | Duyuruların gideceği grubun kimliği | (zorunlu) |
| `KONTROL_ARALIGI_DK` | Kaç dakikada bir bakılır | 5 |
| `TUR_BASINA_EN_FAZLA` | Bir turda en fazla kaç duyuru gider | 3 |
| `GORSEL_GONDER` | Görselli duyuru görselle gitsin mi (1/0) | 1 |
| `ESLESTIRME_NUMARASI` | QR yerine eşleştirme kodu almak için yan numara | boş |
| `VERI_KLASORU` | Oturum ve `durum.json`'un yeri | `~/.bengi-whatsapp-bot` |
| `DUYURU_API` | Duyuruların okunduğu adres | uye.bengi.org.tr'deki uç |
| `SITE_API` | Site modunda panelin bot adresi | uye.bengi.org.tr'deki uç |
| `SITE_ANAHTARI` | Panelde oluşturulan bot anahtarı; doluysa site modu açılır | boş |

Site modunda grup, aralık, görsel ve eşleştirme ayarları panelden gelir; `WHATSAPP_GRUP` ve benzerleri
okunmaz, yalnız `VERI_KLASORU` kullanılır.

## Güvenlik

- `VERI_KLASORU/oturum` numaranın anahtarıdır: bu klasörü ele geçiren yan numarayla mesaj atabilir.
  Kimseyle paylaşma, depoya koyma, web klasörünün içine koyma.
- Botu iki yerde birden çalıştırma; WhatsApp ikisinden birini düşürür.
- Bağlantıyı kesmek için panelde **Bağlantıyı kes**'e bas ya da yan numaranın telefonunda **Bağlı cihazlar**'dan "Bengi Duyuru"yu çıkar.
- Bot anahtarı (`SITE_ANAHTARI`) paneli bota açar: kimseyle paylaşma. Sızarsa panelden yeni anahtar oluştur, eskisi geçersiz olur.

## Sık sorunlar

- **"Oturum kapandı"**: numara bağlı cihazlardan çıkarılmış ya da kapatılmış. Site modunda bot oturumu
  kendisi siler, panelden yeniden eşleştir. Eski yolda `VERI_KLASORU/oturum`'u sil, `npm run gruplar` ile
  yeniden bağla.
- **Panelde QR çıkmıyor**: görev her dakika çalışıyor mu, `veri/bot.log`'da hata var mı bak. Panelde son
  hata da yazar.
- **Anahtar yanlış**: panelden yeni anahtar oluştur, `.env`'deki `SITE_ANAHTARI`'nı değiştir.
- **"Grup okunamadı"**: numara grupta değil ya da `WHATSAPP_GRUP` yanlış.
- **Bir duyuru yeniden gitsin istiyorum**: `durum.json`'daki listeden o numarayı sil, botu yeniden başlat.
- **Hiçbir şey gitmiyor**: `npm run dene` çalıştır; duyuru sitede yayında mı (Yayında kutusu, yayın tarihi)
  ona bak.
