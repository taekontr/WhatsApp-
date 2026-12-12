#!/usr/bin/env bash
# kutuphane-hazirla.sh — Plesk chroot'unda Node çalışsın diye glibc kütüphanelerini toplar.
#
# Neden: Plesk'in zamanlanmış görev kabuğunda (chroot) glibc'nin çalışma zamanı
# kırpılmış; node açılırken "error while loading shared libraries: libdl.so.2"
# veriyor. Bu betik Debian 12 (glibc 2.36) paketlerinden yükleyici + kütüphaneleri
# çıkarıp `kutuphane/` klasörüne koyar. Node bunları kendi yükleyicisiyle kullanır;
# sunucudaki hiçbir kütüphaneye dokunulmaz.
#
# Kullanım (bot klasörünün içinde):
#   ./kutuphane-hazirla.sh            # ./kutuphane/ oluşturur
#   ./kutuphane-hazirla.sh /başka/yol
#
# Gerekli: curl, ar, tar, xz. (Debian paketi açmak için dpkg gerekmez.)
# Sürümler sabit: Debian 12 bookworm, amd64. Node 22 x86_64 ile eşleşir.

set -euo pipefail

HEDEF="${1:-kutuphane}"
DEPO="https://deb.debian.org/debian/pool/main"
LIBC="libc6_2.36-9+deb12u14_amd64.deb"
LIBSTD="libstdc++6_12.2.0-14+deb12u1_amd64.deb"
LIBGCC="libgcc-s1_12.2.0-14+deb12u1_amd64.deb"

for arac in curl ar tar xz; do
    command -v "$arac" >/dev/null 2>&1 || { echo "Eksik araç: $arac" >&2; exit 1; }
done

GECICI="$(mktemp -d)"
trap 'rm -rf "$GECICI"' EXIT

echo "==> Paketler indiriliyor"
curl -fsS -o "$GECICI/$LIBC"   "$DEPO/g/glibc/$LIBC"
curl -fsS -o "$GECICI/$LIBSTD" "$DEPO/g/gcc-12/$LIBSTD"
curl -fsS -o "$GECICI/$LIBGCC" "$DEPO/g/gcc-12/$LIBGCC"

echo "==> Açılıyor"
mkdir -p "$GECICI/kok"
for d in "$GECICI"/*.deb; do
    mkdir -p "$GECICI/x"
    (cd "$GECICI/x" && ar x "$d" && tar -xf data.tar.* -C "$GECICI/kok")
    rm -rf "$GECICI/x"
done

echo "==> Kütüphaneler toplanıyor: $HEDEF"
mkdir -p "$HEDEF"
K="$GECICI/kok/lib/x86_64-linux-gnu"
U="$GECICI/kok/usr/lib/x86_64-linux-gnu"

cp -L "$K/ld-linux-x86-64.so.2" "$HEDEF/"
# ld-linux'un son sürüm soneki dosya adına gömülü olur; Node onu sabit adla arar
cp -L "$K/libc.so.6" "$HEDEF/"
cp -L "$K/libm.so.6" "$HEDEF/"
cp -L "$K/libpthread.so.0" "$HEDEF/"
cp -L "$K/libdl.so.2" "$HEDEF/"
cp -L "$K/librt.so.1" "$HEDEF/"
cp -L "$K/libgcc_s.so.1" "$HEDEF/"
cp -L "$U/libstdc++.so.6" "$HEDEF/"

chmod 755 "$HEDEF"/*

echo "==> Denetim"
EKSIK=0
for f in ld-linux-x86-64.so.2 libc.so.6 libm.so.6 libpthread.so.0 libdl.so.2 librt.so.1 libgcc_s.so.1 libstdc++.so.6; do
    if [ -f "$HEDEF/$f" ]; then
        printf '  VAR  %-24s %8d bayt\n' "$f" "$(stat -c %s "$HEDEF/$f")"
    else
        printf '  YOK  %s\n' "$f"; EKSIK=1
    fi
done
[ "$EKSIK" -eq 0 ] || { echo "Eksik dosya var, durduruldu." >&2; exit 1; }

echo
echo "Bitti. Botu şöyle çalıştır:"
echo "  ./kutuphane/ld-linux-x86-64.so.2 --library-path ./kutuphane ./node/bin/node -v"
echo "  (basla.sh bunu kendisi yapıyor)"
