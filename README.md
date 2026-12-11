# Bengi WhatsApp duyuru botu

Yönetim > Genel Site > Duyurular'da yayına giren her yeni duyuruyu WhatsApp Topluluğu'nun
duyuru grubuna kendiliğinden atar. Elle paylaşmak istersen aynı sayfada her duyurunun yanında
"WhatsApp'ta paylaş" düğmesi var; bot ondan bağımsız. Bot sitenin kodunun parçası değildir,
ayrı bir sunucuda (Azure) çalışır ve siteye yalnız herkese açık duyuru listesinden bakar.

## Önce bunu oku: numara kapanabilir

Bot, WhatsApp'ın resmi olmayan bir kütüphanesiyle (Baileys, açık kaynak) çalışır. Bu WhatsApp'ın
kullanım koşullarına aykırıdır ve WhatsApp numarayı kapatabilir. Bu yüzden:

- **Yalnız yan numarayı bağla.** Kendi numaranı ya da Bengi'nin ana numarasını asla bağlama.
- Bot yalnız tek bir gruba, birkaç dakikada bir ve az mesaj atar; kimseye özelden yazmaz,
  gelen mesajlara cevap vermez. Bu riski azaltır ama sıfırlamaz.
- Numara kapanırsa bot "Oturum kapandı" der ve durur. Duyurular yine sitede ve paylaş düğmesinde durur.

## Nasıl çalışır

1. Birkaç dakikada bir `https://uye.bengi.org.tr/api/genel/duyurular.php`'ye bakar. Bu, bengi.org.tr'nin
   gösterdiği herkese açık duyuru listesi; anahtar ya da veritabanı şifresi gerekmez.
2. Daha önce atmadığı bir duyuru görürse metnini (sitenin hazırladığı WhatsApp metni: başlık kalın,
   gövde düz yazı) ve varsa görselini duyuru grubuna yollar.
3. Gönderdiklerini `durum.json`'a yazar, aynı duyuruyu iki kez atmaz. İleri tarihli bir duyuru,
   yayın saati gelince gider. Sonradan düzenlenen bir duyuru yeniden gitmez.
4. **İlk açılışta** o an yayında olan duyuruları gönderilmiş sayar; eski duyuruları gruba boca etmez.

## Kurulum

Node.js 20.6 ya da üstü gerekir (`node -v`).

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

## Güvenlik

- `VERI_KLASORU/oturum` numaranın anahtarıdır: bu klasörü ele geçiren yan numarayla mesaj atabilir.
  Kimseyle paylaşma, depoya koyma, web klasörünün içine koyma.
- Botu iki yerde birden çalıştırma; WhatsApp ikisinden birini düşürür.
- Bağlantıyı kesmek için yan numaranın telefonunda **Bağlı cihazlar**'dan "Bengi Duyuru"yu çıkar.

## Sık sorunlar

- **"Oturum kapandı"**: numara bağlı cihazlardan çıkarılmış ya da kapatılmış. `VERI_KLASORU/oturum`'u
  sil, `npm run gruplar` ile yeniden bağla.
- **"Grup okunamadı"**: numara grupta değil ya da `WHATSAPP_GRUP` yanlış.
- **Bir duyuru yeniden gitsin istiyorum**: `durum.json`'daki listeden o numarayı sil, botu yeniden başlat.
- **Hiçbir şey gitmiyor**: `npm run dene` çalıştır; duyuru sitede yayında mı (Yayında kutusu, yayın tarihi)
  ona bak.
