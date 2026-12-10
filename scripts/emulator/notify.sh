# Bildirim denetimi: ornek notta elle bir hatirlatici kurulur, uygulama arka
# plana alinir ve bildirimin telefona gercekten dustugu denetlenir.
#   $1 = izinli : "Alarmlar ve hatirlaticilar" (tam saat) izni onceden verilir.
#   $1 = izinsiz: izin verilmez; uygulamanin uyarisi ve sorusu gorunmeli, bildirim
#                 yine de (gecikmeli alarmla) gelmeli.
# Hatirlatma birkac dakika sonraya kurulabilsin diye cihaz saati 12:28:30'a alinir;
# "Kendin sec" ile saat 12 ve 30. dakika secilir (90 saniye sonrasi).
set -x
. scripts/emulator/common.sh
MODE="${1:-izinli}"
API=$(adb shell getprop ro.build.version.sdk | tr -d '\r')

adb root > /dev/null 2>&1 || true
sleep 3
adb wait-for-device
adb shell settings put global auto_time 0
adb shell settings put global auto_time_zone 0

adb install -r app-release.apk || fail kurulum
[ "$API" -ge 33 ] && adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS
[ "$MODE" = izinli ] && adb shell appops set $PKG SCHEDULE_EXACT_ALARM allow
adb shell appops get $PKG SCHEDULE_EXACT_ALARM || true
adb logcat -c
rot 0
# Emulatorun ana ekraninda acik kalan bir menu (Home settings / Widgets) uygulamanin
# onune gecebiliyor: once kapatilir; giris ekrani gelmezse uygulama yeniden one getirilir.
adb shell input keyevent 4
adb shell input keyevent 3
sleep 2
adb shell am start -W -n $PKG/.MainActivity
ui see 60 "Misafir olarak dene|Try as a guest" || {
  echo "giris ekrani gelmedi; uygulama yeniden one getiriliyor"
  adb shell input keyevent 4
  adb shell am start -W -n $PKG/.MainActivity
  ui see 90 "Misafir olarak dene|Try as a guest"
} || fail "giris ekrani"
ui tap 10 "Misafir olarak dene|Try as a guest" || fail misafir
sleep 8
ui tap 30 "Atla|Skip" || true
perms gec
check liste "Yeni not|New note"
ui tap 5 "=Anladım|=Got it" || true
ui tap 20 "Örnek: Haftalık|Sample: Weekly" || fail "ornek not"
sleep 8
check "ornek not" "Kalem|Pen"
ui tap 15 "Hatırlatıcılar|Reminders" || fail "hatirlatici sekmesi"
sleep 2
shot n1-sekme
if [ "$MODE" = izinsiz ] && [ "$API" -ge 31 ]; then
  ui see 10 "Hatırlatmalar gecikebilir|Reminders may be late" || fail "tam saat izni yokken uyari gorunmedi"
else
  ui absent 2 "Hatırlatmalar gecikebilir|Bildirimler kapalı|Reminders may be late|Notifications are off" || fail "izinler tamken uyari gorunmemeli"
fi

# Cihaz saati 12:28:30'a alinir; hep geriye (oturum anahtarlari gecerli kalsin):
# cihazda saat henuz 12:28:30 olmadiysa bir onceki gune.
TODAY=$(adb shell date +%Y%m%d | tr -d '\r')
LOCAL_HMS=$(adb shell date +%H%M%S | tr -d '\r')
DAY=$(python3 -c "import sys,datetime as d; t=d.datetime.strptime(sys.argv[1],'%Y%m%d'); print((t - d.timedelta(days=int(sys.argv[2] < '122830'))).strftime('%m%d1228%Y.30'))" "$TODAY" "$LOCAL_HMS")
adb shell date "$DAY"
adb shell date
sleep 1

ui tap 10 "Yeni hatırlatıcı|New reminder" || fail "hatirlatici kutusu"
sleep 1
adb shell input text "Bildirim%stesti"
sleep 1
# Klavye aciksa kapatilir (Geri tusu klavye acikken yalnizca klavyeyi kapatir).
adb shell dumpsys input_method | grep -q "mInputShown=true" && adb shell input keyevent 4
sleep 1
ui scrolltap 10 "=Kendin seç|=Pick a time" || fail "kendin sec"
sleep 1
# Secici acilinca bugun secilidir; saat ve dakika kutucuklari panelin altindadir.
ui scrolltap 20 "=Saat 12|=Hour 12 PM" || fail "saat 12"
sleep 1
ui scrolltap 10 "=30 dakika|=30 minutes" || fail "dakika 30"
sleep 1
shot n2-secildi
ui scrolltap 15 "=Ekle|=Add" || fail "ekle"
sleep 2
if [ "$MODE" = izinsiz ] && [ "$API" -ge 31 ]; then
  ui see 10 "Hatırlatmalar tam saatinde gelsin mi?|Get reminders right on time?" || fail "tam saat sorusu gorunmedi"
  shot n3-soru
  ui tap 5 "=Şimdi değil|=Not now" || fail "simdi degil"
fi
sleep 2
alive "hatirlatici eklendi"
noerror "hatirlatici eklendi"
ui see 10 "Bildirim testi" || fail "hatirlatici listede yok"
ui see 5 "Bugün 12:30|Today 12:30 PM" || fail "Bugun 12:30 secilmedi"
shot n4-eklendi

adb shell input keyevent 3
echo "===== ALARM ====="
adb shell dumpsys alarm | grep -B1 -A4 "$PKG" | head -30 || true
echo "===== BILDIRIM BEKLENIYOR ====="
got=0
for i in $(seq 1 30); do
  if adb shell dumpsys notification --noredact | grep -q "Bildirim testi"; then got=1; break; fi
  sleep 10
done
adb shell date
if [ "$got" = 1 ]; then
  echo "BILDIRIM GELDI ($((i * 10)) sn icinde)"
  adb shell dumpsys notification --noredact | grep -B3 -A3 "Bildirim testi" | head -20
else
  fail "bildirim 5 dakikada gelmedi"
fi
adb shell cmd statusbar expand-notifications > /dev/null 2>&1 || true
sleep 2
shot n5-bildirim
adb shell settings put global auto_time 1
finish
