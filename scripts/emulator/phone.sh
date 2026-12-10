# Telefon denetimi: acilis, misafir girisi, not listesi, ornek not.
set -x
. scripts/emulator/common.sh
adb install -r app-release.apk || fail kurulum
adb logcat -c
adb shell am start -W -n $PKG/.MainActivity
ui see 90 "Misafir olarak dene|Try as a guest" || fail "giris ekrani"
alive acilis
ui tap 10 "Misafir olarak dene|Try as a guest" || fail misafir
sleep 8
ui tap 30 "Atla|Skip" || true
perms gec
check liste "Yeni not|New note"
ui tap 20 "Örnek: Haftalık|Sample: Weekly" || fail "ornek not"
sleep 10
check "ornek not" "Kalem|Pen"
shot 01-ornek-not

# Yeni not: telefonda sayfa yazmaya uygun buyuklukte acilir; klavyeyle yazi
# dogrudan sayfadaki kutuda yazilir (ustte ayri bir kart acilmaz).
ui tap 10 "=Notlar|=Notes" || fail "listeye donus"
sleep 3
ui tap 10 "Yeni not|New note" || fail "yeni not"
sleep 6
check "yeni not" "Kalem|Pen"
ui tap 5 "=Anladım|=Got it" || true
ui see 5 "Sıfırla|Reset" || fail "telefonda yeni not buyutulmus acilmadi"
ui tap 10 "=Klavyeyle yaz|=Type with keyboard" || fail "klavye araci"
ui see 10 "Yazmak istediğiniz yere dokunun|Tap where you want to type" || fail "yazi araci secilmedi"
sleep 1
read W H <<< "$(ui size)"
adb shell input tap $((W * 30 / 100)) $((H * 55 / 100))
ui see 10 "=Bitti|=Done" || fail "yazi kutusu acilmadi"
sleep 2
adb shell input text "Telefonda%syazi"
sleep 2
alive "telefonda yazi"
ui see 5 "Telefonda yazi" || fail "yazi kutuda gorunmedi"
shot 02-telefon-yazi
ui tap 5 "=Bitti|=Done" || fail "Bitti"
sleep 2
ui absent 3 "=Bitti|=Done" || fail "yazi kutusu kapanmadi"
ui see 5 "Telefonda yazi" || fail "yazi Bitti'den sonra kayboldu"
shot 03-telefon-yazi-bitti
finish
