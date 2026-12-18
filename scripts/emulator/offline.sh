# Internetsiz yazma denetimi: internet kapaliyken yeni not acilir ve yazilir (her
# cizginin ekranda ciktigi olculur), ekranda hata degil "Internet yok" uyarisi
# gorunur; internet acilinca not kendiliginden okunur ve uyari kalkar.
set -x
. scripts/emulator/common.sh

dims() { read W H <<< "$(ui size)"; echo "pencere ${W}x${H}"; }
# line KAYNAK X1 Y1 X2 Y2 ETIKET: yuzdelerle cizer, sonra murekkebi olcer.
line() {
  local X1=$((W * $2 / 100)) Y1=$((H * $3 / 100)) X2=$((W * $4 / 100)) Y2=$((H * $5 / 100))
  adb shell input "$1" swipe $X1 $Y1 $X2 $Y2 400
  sleep 1
  python3 scripts/emulator/ink.py $X1 $Y1 $X2 $Y2 || fail "cizgi eksik: $6"
}
# net on|off: ucak modu (yoksa Wi-Fi ve mobil veri ayri ayri).
net() {
  if [ "$1" = off ]; then
    adb shell cmd connectivity airplane-mode enable || { adb shell svc wifi disable; adb shell svc data disable; }
  else
    adb shell cmd connectivity airplane-mode disable || { adb shell svc wifi enable; adb shell svc data enable; }
  fi
  sleep 5
  adb shell dumpsys connectivity | grep -m2 -E "Active default network|NetworkAgentInfo" || true
}
OFFLINE="İnternet bağlantısı yok|İnternet yok|No internet|Offline"

rot 0
adb install -r app-release.apk || fail kurulum
adb logcat -c
adb shell am start -W -n $PKG/.MainActivity
ui see 120 "Misafir olarak dene|Try as a guest" || fail "giris ekrani"
ui tap 10 "Misafir olarak dene|Try as a guest" || fail misafir
sleep 8
ui tap 30 "Atla|Skip" || true
perms gec
check liste "Yeni not|New note"
ui tap 5 "=Anladım|=Got it" || true

net off
ui tap 20 "Yeni not|New note" || fail "yeni not (internetsiz)"
sleep 5
check "yazma sayfasi (internetsiz)" "Kalem|Pen"
dims
ui tap 5 "=Anladım|=Got it" || true
line touchscreen 12 40 12 54 "internetsiz, parmak"
line stylus 16 54 19 40 "internetsiz, kalem"
line stylus 19 40 22 54 "internetsiz, kalem 2"
line touchscreen 26 40 32 40 "internetsiz, yatay"
line touchscreen 29 40 29 54 "internetsiz, dikey"
# Otomatik okuma birkac saniye sonra denenir; internet yok uyarisi beklenir.
sleep 20
alive "internetsiz yazma"
ui see 40 "$OFFLINE" || fail "internet yokken uyari gorunmedi"
ui absent 0 "Okunamadı|Could not read" || fail "internet yokken hata (Okunamadi) gosterildi"
noerror internetsiz
shot 01-internetsiz
line stylus 36 40 40 54 "uyari varken yazmaya devam"

net on
gone=0
for _ in $(seq 1 15); do
  sleep 10
  if ui absent 0 "$OFFLINE" > /dev/null; then
    gone=1
    break
  fi
done
[ "$gone" = 1 ] || fail "internet gelince not okunmadi (uyari kalkmadi)"
sleep 15
alive "internet geri geldi"
ui absent 0 "Okunamadı|Could not read" || fail "internet gelince not okunamadi"
noerror "internet geri geldi"
shot 02-internet-geldi
finish
