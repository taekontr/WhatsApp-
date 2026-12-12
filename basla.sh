#!/usr/bin/env bash
# basla.sh — chroot uyumlu başlatıcı.
#
# Neden var: Plesk'in zamanlanmış görev kabuğu (chroot) çok yalın; içinde glibc'nin
# parçaları bile eksik. Node "error while loading shared libraries: libdl.so.2"
# diyerek ölüyor. Bu yüzden Node, kendi kütüphaneleriyle (kutuphane/) ve kendi
# dinamik yükleyicisiyle çalıştırılıyor. Chroot'taki hiçbir kütüphaneye ihtiyaç yok.
#
# Plesk'te görev komutu:
#   /bin/bash /WhatsApp-/basla.sh
#
# Yalnızca bash yerleşikleri kullanılır (chroot'ta dirname/date/mkdir yok).

set -u

BURASI="${BASH_SOURCE[0]%/*}"
[ -z "$BURASI" ] && BURASI="."
cd "$BURASI" || exit 1

K="$BURASI/kutuphane"
L="$K/ld-linux-x86-64.so.2"
N="$BURASI/node/bin/node"

if [ ! -x "$L" ]; then echo "HATA: kutuphane/ld-linux-x86-64.so.2 yok ($K)" >> bot.log 2>/dev/null; exit 1; fi
if [ ! -x "$N" ]; then echo "HATA: node/bin/node yok ($N)" >> bot.log 2>/dev/null; exit 1; fi
if [ ! -f .env ]; then echo "HATA: .env yok ($BURASI/.env)" >> bot.log 2>/dev/null; exit 1; fi

# veri/ yoksa Node ile aç (chroot'ta mkdir yok)
if [ ! -d veri ]; then
    "$L" --library-path "$K" "$N" -e "require('node:fs').mkdirSync('veri',{recursive:true,mode:0o700})" 2>/dev/null
fi

GUNLUK="veri/bot.log"
if [ ! -d veri ]; then GUNLUK="bot.log"; fi

# İsteğe bağlı: basla.sh dene  → tek seferlik bağlantı sınaması
KOMUT="${1:-tektur}"

exec "$L" --library-path "$K" "$N" --env-file=.env bot.js "$KOMUT" >> "$GUNLUK" 2>&1
