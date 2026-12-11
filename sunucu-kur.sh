#!/usr/bin/env bash
# sunucu-kur.sh: botu Ubuntu sunucuya (ör. Azure B2ats v2) kurar.
#
# Kullanım (sunucuda, bu klasörün içinden):  bash sunucu-kur.sh
#
# Ne yapar: Node.js 22'yi kurar (yoksa ya da eskiyse), bağımlılıkları indirir,
# .env yoksa örneğinden oluşturur ve botu sistem servisi (bengi-whatsapp) olarak tanımlar.
# Servisi BAŞLATMAZ: önce "npm run gruplar" ile yan numarayı bağlaman ve
# .env'de WHATSAPP_GRUP'u doldurman gerekir. Tekrar çalıştırmak zararsızdır.
set -euo pipefail

KLASOR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KULLANICI="$(id -un)"
SERVIS=/etc/systemd/system/bengi-whatsapp.service

if [ "$(id -u)" -eq 0 ]; then
    echo "Bunu root olarak değil, kendi kullanıcınla çalıştır (sudo'yu betik kendisi ister)." >&2
    exit 1
fi

echo "==> Node.js denetleniyor"
NODE_ANA=0
if command -v node >/dev/null 2>&1; then
    NODE_ANA="$(node -p 'process.versions.node.split(".")[0]')"
fi
if [ "$NODE_ANA" -lt 22 ]; then
    echo "    Node.js 22 kuruluyor (NodeSource deposu)"
    sudo apt-get update -q
    sudo apt-get install -y -q ca-certificates curl gnupg
    curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
    sudo apt-get install -y -q nodejs
fi
echo "    $(node -v)"

echo "==> Bağımlılıklar indiriliyor"
cd "$KLASOR"
npm ci --omit=dev

if [ ! -f .env ]; then
    cp .env.ornek .env
    chmod 600 .env
    echo "==> .env oluşturuldu (WHATSAPP_GRUP'u sonra dolduracaksın)"
fi

echo "==> Servis tanımlanıyor: bengi-whatsapp"
sudo tee "$SERVIS" >/dev/null <<EOF
[Unit]
Description=Bengi WhatsApp duyuru botu
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$KULLANICI
WorkingDirectory=$KLASOR
ExecStart=$(command -v node) --env-file=$KLASOR/.env $KLASOR/bot.js
Restart=on-failure
RestartSec=30
# 2 = insan gerekiyor (numara bağlı değil, oturum kapandı, ayar eksik): döngüye girmesin
RestartPreventExitStatus=2
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload

cat <<'SON'

Kurulum bitti. Sıradakiler:
  1) npm run gruplar        -> QR'ı yan numarayla okut, grup listesinden duyuru grubunun kimliğini kopyala
  2) nano .env              -> WHATSAPP_GRUP= satırına o kimliği yapıştır, kaydet (Ctrl+O, Enter, Ctrl+X)
  3) npm run dene           -> neyin gideceğini gör (ilk açılışta hiçbir şey gitmez, bu normal)
  4) sudo systemctl enable --now bengi-whatsapp
  5) journalctl -u bengi-whatsapp -f   -> günlüğü izle (çıkmak için Ctrl+C)
SON
