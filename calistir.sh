#!/usr/bin/env bash
# calistir.sh — geriye dönük ad. Asıl başlatıcı basla.sh.
#
# Neden: Plesk chroot'unda glibc kırpılmış; node doğrudan çağrılırsa
# "error while loading shared libraries: libdl.so.2" veriyor. basla.sh, Node'u
# kendi yükleyicisiyle (kutuphane/) çalıştırır. Bu dosya yalnızca eski görev
# komutlarının (`/bin/bash /WhatsApp-/calistir.sh`) çalışmaya devam etmesi için var.
#
# Güncel görev komutu: /bin/bash /WhatsApp-/basla.sh

set -u

BURASI="${BASH_SOURCE[0]%/*}"
[ -z "$BURASI" ] && BURASI="."
cd "$BURASI" || exit 1

if [ -f "$BURASI/basla.sh" ]; then
    exec /bin/bash "$BURASI/basla.sh" "$@"
fi

# basla.sh yoksa (eski kurulum): node'u doğrudan dene, hatayı günlüğe yaz
NODE="$BURASI/node/bin/node"
[ -x "$NODE" ] || NODE="/opt/plesk/node/22/bin/node"
if [ ! -x "$NODE" ]; then echo "HATA: node yok" >> bot.log 2>/dev/null; exit 1; fi
if [ ! -d veri ]; then "$NODE" -e "require('node:fs').mkdirSync('veri',{recursive:true,mode:0o700})" 2>/dev/null; fi
exec "$NODE" --env-file=.env bot.js tektur >> veri/bot.log 2>&1
