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
finish
