# WhatsApp botu — kurulum (Plesk + site modu, gömülü Node)

Bu zip **tam**: bot, `.env` (site anahtarı dolu), bağımlılıklar (`node_modules`) ve **Node 22.24.0**
(`node/` klasörü). Sunucuda npm/internet gerekmiyor.

Neden gömülü Node: Plesk'in zamanlanmış görevleri **chroot** içinde çalışıyor; orada `/opt/plesk/node`
görünmüyor (`find / -name node` hiçbir şey bulmuyor). Bu yüzden Node klasörün yanında taşınıyor.
`calistir.sh` önce `node/bin/node`'u arar.

---

## 1. Zip'i yükle ve çıkar

Plesk → **Dosyalar** → aboneliğin **ana klasörü** (`httpdocs`un bir üstü, ör. `/var/www/vhosts/bengi.org.tr/`)
→ **Yükle** → `WhatsApp-sunucu-hazir.zip` → seç → **Arşiv → Arşivi çıkar**.

Zip'in içinde klasör adı hazır: **`WhatsApp-`**. Yeniden adlandırma yok.

**`httpdocs` içine çıkarma.** Bot web'den erişilebilir olmamalı.

Doğrula: `WhatsApp-` içinde `bot.js`, `calistir.sh`, `.env`, `node/`, `node_modules/` olmalı.

---

---

## 2. Zamanlanmış görevi ekle (her dakika)

**Nereye:** Plesk → **Web Siteleri ve Alan Adları** → **bengi.org.tr** → **Zamanlanmış Görevler** →
**Görev Ekle**. (Sunucu genelindeki "Araçlar ve Ayarlar → Zamanlanmış Görevler" yerine **abonelik
seviyesini** kullan: görev, klasörün sahibi olan sistem kullanıcısıyla çalışır, `veri/` klasörüne
yazma izni sorun olmaz.)

- Görev türü: **"Bir komut çalıştır"**
- Komut (tek satır):
  ```bash
  /bin/bash /WhatsApp-/calistir.sh
  ```
  **Görev chroot içinde çalışır**: orada kök `/`, bot klasörü `/WhatsApp-`. Tam yol
  (`/var/www/vhosts/...`) yalnızca Dosyalar/SSH tarafında geçerli, görevde **çalışmaz**.
- Zamanlama: **"Cron tarzı"** → `* * * * *` (her dakika). "Her dakika" hazır seçeneği varsa o da olur.

`calistir.sh` klasörün içinde hazır: doğru dizine geçer, `node/bin/node`'u bulur, günlüğü
`veri/bot.log`'a yazar, günlük 1 MB'ı geçerse kırpar. Node/modules/.env eksikse günlüğe Türkçe hata
yazıp çıkar (sessizce ölmez). Bot kendi kilidini tuttuğu için tur bir dakikadan uzun sürse bile üst üste
çalışmaz.

Eski 15 dakikalık bir görev varsa **sil** — iki görev aynı anda çalışmasın.

> Neden `tektur`: tek tur atıp çıkıyor. İş yoksa WhatsApp'a hiç bağlanmadan çıkıyor, o yüzden her
> dakika çalışması sorun değil. Çökerse bir sonraki dakika yeniden başlıyor.

---

## 3. Numarayı bağla (panelden, terminal gerekmez)

Görev ilk kez çalıştıktan sonra panelde **Eşleştir**'e bas. 1–2 dakika içinde QR kodu sayfada çıkar.

Yan numaranın telefonunda: **WhatsApp → Bağlı cihazlar → Cihaz bağla** → QR'ı okut.

QR okutmak zorsa panelde **"kodla bağla"**yı seç, yan numarayı yaz; çıkan 8 haneli kodu telefonda
"Telefon numarasıyla bağla"ya gir.

---

## 4. Grupları seç ve aç

Bağlanınca bot, numaranın içinde olduğu grupları panele yollar. **Ayarlar** kartında:

- **Topluluk** duyuru grubunu seç
- **Ekip** duyuru grubunu seç (Bengi Ekip duyuruları buraya gider)
- **Gönderim açık**'ı işaretle → Kaydet

> Yan numara o gruplarda **yönetici** olmalı, yoksa bot yazamaz. Listede "sen yönetici DEĞİLSİN"
> yazıyorsa önce numarayı gruba ekleyip yönetici yap.

---

## 5. Çalışıyor mu?

- Panelde **"Bot sessiz"** yazıyorsa görev çalışmıyordur: `veri/bot.log` dosyasına bak.
- Anahtarı ve bağlantıyı sunucuda elle sınamak için:
  ```bash
  cd /WhatsApp- && ./node/bin/node --env-file=.env bot.js dene
  ```
  (Görev chroot'ta çalıştığı için yol `/WhatsApp-`; SSH'den çalıştırırsan tam yolu kullan.)
  Hiçbir şey göndermez; anahtarın doğru olduğunu ve sırada kaç mesaj olduğunu yazar.
- Gerçek deneme: panelden bir mesaj yaz, 1–2 dakika içinde gruba düşmeli.

---

## Unutma

- **Yan numara kullan.** Bot WhatsApp'ın resmî olmayan kütüphanesiyle (Baileys) çalışıyor; bu kullanım
  koşullarına aykırı ve WhatsApp numarayı kapatabilir. Kendi numaranı ya da ana numarayı bağlama.
- Numara kapanırsa bot "Oturum kapandı" der ve durur; duyurular sitede durmaya devam eder.
- `veri/` klasörünü yedekle: silinirse numarayı yeniden bağlaman gerekir.
- Bu klasördeki `sunucu-kur.sh` **ayrı bir Ubuntu sunucusu** için (systemd servisi). Plesk'te
  kullanmıyorsun, dursun.
