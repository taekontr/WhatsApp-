#!/usr/bin/env bash
# guncelle.sh — botu GitHub'dan günceller (Plesk zamanlanmış görevi için).
#
# Plesk'te görev komutu:
#   /bin/bash /WhatsApp-/guncelle.sh
# Zamanlama önerisi: `20 * * * *` (saat başı, dakika 20) — günde 24 istek, önemsiz.
#
# Chroot'ta dirname/date/git/curl/tar yok; bu yüzden yalnız bash yerleşikleri ve
# kendi Node'umuz (kutuphane + node) kullanılıyor.

set -u

BURASI="${BASH_SOURCE[0]%/*}"
[ -z "$BURASI" ] && BURASI="."
cd "$BURASI" || exit 1

K="$BURASI/kutuphane"
L="$K/ld-linux-x86-64.so.2"
N="$BURASI/node/bin/node"

if [ ! -x "$L" ] || [ ! -x "$N" ]; then
    echo "HATA: kutuphane/ ya da node/ yok ($BURASI)" >> bot.log 2>/dev/null
    exit 1
fi

if [ ! -d veri ]; then
    "$L" --library-path "$K" "$N" -e "require('node:fs').mkdirSync('veri',{recursive:true,mode:0o700})" 2>/dev/null
fi

GUNLUK="veri/guncelle.log"
if [ ! -d veri ]; then GUNLUK="guncelle.log"; fi

export BENGI_NODE="$N"
exec "$L" --library-path "$K" "$N" guncelle.mjs >> "$GUNLUK" 2>&1
