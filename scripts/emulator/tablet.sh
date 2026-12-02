# Tablet denetimi: iki ekran yonunde liste ve yazma sayfasi, parmak ve kalemle
# (stylus) yazma, notu yapay zekaya okutma, klavyeyle yazma, ayarlar ve takvim;
# yazi boyutu ve ekran yogunlugu degisince uygulamanin yeniden acilmasi.
set -x
. scripts/emulator/common.sh

draw() { # $1: touchscreen ya da stylus; sonra dortlu gruplar halinde x1 y1 x2 y2 (ekranin yuzdesi)
  src=$1; shift
  read W H <<< "$(ui size)"
  while [ $# -ge 4 ]; do
    adb shell input "$src" swipe $((W * $1 / 100)) $((H * $2 / 100)) $((W * $3 / 100)) $((H * $4 / 100)) 400
    shift 4
  done
}

rot 0
adb shell wm size
adb shell wm density
adb install -r app-release.apk || fail kurulum
adb logcat -c
adb shell am start -W -n $PKG/.MainActivity
ui see 120 "Misafir olarak dene|Try as a guest" || fail "giris ekrani"
alive acilis
shot 01-giris
ui tap 10 "Misafir olarak dene|Try as a guest" || fail misafir
sleep 8
ui tap 30 "Atla|Skip" || true
check liste "Yeni not|New note"
ui tap 5 "Anladım|Got it" || true
shot 02-liste

rot 1
check "liste, dondurulmus" "Yeni not|New note"
shot 03-liste-dondurulmus
rot 0

ui tap 20 "Yeni not|New note" || fail "yeni not"
sleep 5
check "yazma sayfasi" "Kalem|Pen"
ui tap 5 "Anladım|Got it" || true

# Parmakla ve kalemle "HAT?" benzeri cizgiler (soru isareti de var: soru akisini da dener)
draw touchscreen 12 40 12 54  18 40 18 54  12 47 18 47
draw stylus 22 54 25 40  25 40 28 54  23 48 27 48
draw stylus 31 40 37 40  34 40 34 54
draw touchscreen 40 41 44 40  44 40 44 46  44 46 42 48  42 48 42 51  42 53 42 54
sleep 2
alive cizim
shot 04-yazildi

# Otomatik okuma: yazi birakildiktan birkac saniye sonra yapay zekaya gider
sleep 45
check okuma "Kalem|Pen"
ui absent 0 "Okunamadı|Could not read" || fail "not okunamadi"
shot 05-okundu

rot 1
check "yazma sayfasi, dondurulmus" "Kalem|Pen"
draw stylus 15 75 55 77
alive "dondurulmus cizim"
shot 06-yazma-dondurulmus
rot 0
check "yazma sayfasi, geri donduruldu" "Kalem|Pen"

ui tap 10 "Klavyeyle yaz|keyboard" || fail "klavye araci"
read W H <<< "$(ui size)"
adb shell input tap $((W * 20 / 100)) $((H * 78 / 100))
sleep 2
adb shell input text "Toplanti%snotu"
sleep 2
alive klavye
shot 07-klavye
adb shell input keyevent 4
sleep 2

ui tap 10 "Notlar|Notes" || adb shell input keyevent 4
sleep 3
check "listeye donus" "Yeni not|New note"
shot 08-liste-not-ile

ui tap 15 "Ayarlar|Settings" || fail ayarlar
sleep 4
check ayarlar "Çıkış yap|Sign out"
shot 09-ayarlar
adb shell input keyevent 4
sleep 3
ui tap 15 "Takvim|Calendar" || fail takvim
sleep 4
alive takvim && noerror takvim
shot 10-takvim
adb shell input keyevent 4
sleep 3

# Sistem ayarlari degisince Android uygulamayi yeniden kurar
adb shell settings put system font_scale 1.3
sleep 8
check "buyuk yazi" "Yeni not|New note"
shot 11-buyuk-yazi
adb shell settings put system font_scale 1.0
sleep 5
D=$(adb shell wm density | grep -o '[0-9]\+' | tail -1)
adb shell wm density $((D * 85 / 100))
sleep 8
check "ekran yogunlugu" "Yeni not|New note"
shot 12-yogunluk
adb shell wm density reset
sleep 5
check son "Yeni not|New note"
finish
