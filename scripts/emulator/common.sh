# Telefon ve tablet denetimlerinin ortak yardimcilari.
PKG=com.hattnote.app
ok=1
fail() { echo "HATA: $*"; ok=0; }
ui() { python3 scripts/emulator/ui.py "$@"; }
alive() { [ -n "$(adb shell pidof $PKG)" ] || { fail "uygulama kapandi ($1)"; return 1; }; }
noerror() { ui absent 0 "Beklenmeyen bir sorun|Something went wrong" || fail "hata ekrani ($1)"; }
shot() { adb exec-out screencap -p > "ekran-$1.png"; }
# Izin pencereleri (uygulamanin "Bildirim gondereyim mi?" sorusu ve Android'in izni) acilirsa izin verir.
dialogs() {
  if ui tap 0 "=İzin ver|=İZİN VER|=ALLOW|=Allow" > /dev/null; then
    echo "izin penceresi: izin verildi"
    sleep 2
    ui tap 3 "=İzin ver|=Allow|=ALLOW" > /dev/null || true
    sleep 1
  fi
}
# Ilk acilistaki bildirim ve takvim izni sorusu. $1 = ver: izin verilir, telefonun
# kendi izin pencereleri (bildirim, takvim) de onaylanir; $1 = gec: "Simdi degil".
perms() {
  ui see 25 "Bildirim ve takvim izni|Bildirim izni|Takvim izni|Notifications and calendar|Notification permission|Calendar access" || { fail "acilista izin sorusu gorunmedi"; return 1; }
  shot 00-izin-sorusu
  if [ "$1" = gec ]; then
    ui tap 5 "=Şimdi değil|=ŞİMDİ DEĞİL|=Not now|=NOT NOW" || fail "izin sorusu: simdi degil"
    return 0
  fi
  ui tap 5 "=İzin ver|=İZİN VER|=Allow|=ALLOW" || { fail "izin sorusu: izin ver"; return 1; }
  # Telefonun pencereleri: Android 13 ve sonrasinda bildirim, her surumde takvim.
  for _ in 1 2 3; do
    sleep 3
    ui tap 5 "=Allow|=ALLOW|=İzin ver|=İZİN VER" > /dev/null || break
    echo "telefonun izin penceresi onaylandi"
  done
  alive "izinler"
  adb shell dumpsys package $PKG | grep -E "READ_CALENDAR|POST_NOTIFICATIONS" | head -4 || true
  adb shell dumpsys package $PKG | grep -q "READ_CALENDAR: granted=true" || fail "takvim izni verilmedi"
}
check() { # $1: adim adi, $2: ekranda beklenen yazi
  dialogs
  alive "$1" && { ui see 30 "$2" || fail "$1: '$2' gorunmedi"; } && noerror "$1"
}
rot() { # 0: cihazin dogal yonu, 1: 90 derece
  adb shell settings put system accelerometer_rotation 0
  adb shell settings put system user_rotation "$1"
  adb shell cmd window user-rotation lock "$1" > /dev/null 2>&1 || true
  sleep 6
}
finish() {
  adb logcat -d -v time > logcat.txt
  grep -q "FATAL EXCEPTION" logcat.txt && fail "logcat: FATAL EXCEPTION"
  echo "===== COKME SATIRLARI ====="
  grep -E "FATAL EXCEPTION|AndroidRuntime|ReactNativeJS|$PKG" logcat.txt | grep -E "FATAL|E/AndroidRuntime|E/ReactNativeJS|Caused by|Exception" | head -60 || true
  echo "===== BELLEK ====="
  adb shell dumpsys meminfo $PKG | grep -E "TOTAL PSS|TOTAL:" | head -2 || true
  if [ "$ok" = 1 ]; then echo "SONUC: GECTI"; else echo "SONUC: KALDI"; exit 1; fi
}
