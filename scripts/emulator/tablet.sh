# Tablet denetimi: iki ekran yonunde liste ve yazma sayfasi, parmak ve kalemle
# (stylus) yazma (her cizginin ekranda tam cikip cikmadigi piksel piksel olculur),
# notu yapay zekaya okutma, bildirim izni, klavyeyle yazma, profilde ilgi alani
# yazma; yazi boyutu ve ekran yogunlugu degisince uygulamanin yeniden acilmasi.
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
perms ver
check liste "Yeni not|New note"
ui see 5 "Ücretsiz üye ol|Sign up for free" || fail "misafir: uyelik dugmesi yok"
ui tap 5 "=Anladım|=Got it" || true
shot 02-liste

rot 1
check "liste, dondurulmus" "Yeni not|New note"
shot 03-liste-dondurulmus
rot 0

ui tap 20 "Yeni not|New note" || fail "yeni not"
sleep 5
check "yazma sayfasi" "Kalem|Pen"
dims
line touchscreen 12 40 12 54 "yeni notta ilk cizgi (ipucu acikken, parmak)"
shot 04a-ilk-cizgi
ui tap 5 "=Anladım|=Got it" || true
sleep 1
line touchscreen 18 40 18 54 "ipucu kapandiktan sonraki ilk cizgi (parmak)"
line touchscreen 12 47 18 47 "parmak, yatay"
line stylus 22 54 25 40 "kalem, egik"
line stylus 25 40 28 54 "kalem, egik 2"
line stylus 23 48 27 48 "kalem, yatay"
line stylus 31 40 37 40 "kalem, ust cizgi"
line stylus 34 40 34 54 "kalem, dikey"
# soru isareti (yapay zeka bunu soru sayip cevaplar)
adb shell input touchscreen swipe $((W * 40 / 100)) $((H * 41 / 100)) $((W * 44 / 100)) $((H * 40 / 100)) 300
adb shell input touchscreen swipe $((W * 44 / 100)) $((H * 40 / 100)) $((W * 44 / 100)) $((H * 46 / 100)) 300
adb shell input touchscreen swipe $((W * 44 / 100)) $((H * 46 / 100)) $((W * 42 / 100)) $((H * 49 / 100)) 300
adb shell input touchscreen swipe $((W * 42 / 100)) $((H * 53 / 100)) $((W * 42 / 100)) $((H * 54 / 100)) 100
sleep 2
alive cizim
shot 04-yazildi

# Otomatik okuma: yazi birakildiktan birkac saniye sonra yapay zekaya gider; soru da cevaplanir
sleep 45
check okuma "Kalem|Pen"
ui absent 0 "Okunamadı|Could not read" || fail "not okunamadi"
shot 05-okundu
sleep 5
dialogs

rot 1
check "yazma sayfasi, dondurulmus" "Kalem|Pen"
dims
line stylus 15 80 55 82 "dondurulmus ekranda kalem"
shot 06-yazma-dondurulmus
rot 0
check "yazma sayfasi, geri donduruldu" "Kalem|Pen"
dims

ui tap 10 "=Klavyeyle yaz|=Type with keyboard" || fail "klavye araci"
# Arac secilir secilmez (5 ms sonra) sayfaya dokunulursa arac henuz degismemis
# olur ve dokunus kalemle nokta koyar. Once yazi aracinin ipucu beklenir.
ui see 10 "Yazmak istediğiniz yere dokunun|Tap where you want to type" || fail "yazi araci secilmedi"
sleep 1
adb shell input tap $((W * 20 / 100)) $((H * 78 / 100))
# Kutu acilip odaklanmadan yazilirsa ilk harf kaybolur (yavas emulatorde 2 sn
# yetmedi). Kullanici da klavye acilinca yazar: once arac cubugundaki "Bitti" beklenir.
ui see 10 "=Bitti|=Done" || fail "yazi duzenleyicisi (Bitti) gorunmedi"
sleep 2
adb shell input text "Toplanti%snotu"
sleep 2
alive klavye
ui see 5 "Toplanti notu" || fail "klavyeyle yazilan metin gorunmedi"
shot 07-klavye
# "Bitti": duzenleyici kapanir, yazi sayfada kalir
ui tap 5 "=Bitti|=Done" || fail "Bitti dugmesi"
sleep 2
ui absent 3 "=Bitti|=Done" || fail "duzenleyici kapanmadi"
ui see 5 "Toplanti notu" || fail "yazi Bitti'den sonra kayboldu"
alive "yazi kutusu kapandi"
ui tap 5 "=Kalem|=Pen" || fail "kalem aracina donus"
sleep 2

ui tap 10 "=Notlar|=Notes" || fail "listeye donus dugmesi"
sleep 3
check "listeye donus" "Yeni not|New note"
shot 08-liste-not-ile

# Not yeniden acilinca ilk cizgi (misafir tek not acabildigi icin ayni not)
ui tap 15 "Bugün|Today|!Örnek|!Sample" || fail "notu yeniden acma"
sleep 5
check "yeniden acilan not" "Kalem|Pen"
dims
line touchscreen 15 62 15 72 "yeniden acilan notta ilk cizgi (parmak)"
line stylus 22 62 22 72 "yeniden acilan notta ikinci cizgi (kalem)"
shot 09-yeniden-acilan-not
ui tap 10 "=Notlar|=Notes" || fail "listeye donus dugmesi"
sleep 3
check "listeye donus 2" "Yeni not|New note"

# Profil > Ilgi alanlariniz: kelime yazilip bosluk birakilinca kendiliginden
# kaydedilir (virgul ya da "Ekle" gerekmez); yarim kalan kelime Enter ile
# kaydedilir. Notlardan toplanan isim ve terim listesi artik gosterilmez.
ui tap 10 "=Ayarlar|=Settings" || fail "ayarlar dugmesi"
sleep 3
ui tap 10 "=Profil|=Profile" || fail "profil sayfasi"
sleep 3
ui absent 0 "Sık kullanılan isim|Frequently used names" || fail "terim listesi hala gorunuyor"
ui scrolltap 15 "İlgi alanı yazın|Type an interest" || fail "ilgi alani kutusu"
sleep 2
adb shell input text "finans%svergi%sfut"
sleep 2
ui see 5 "finans ilgi alanını kaldır|Remove finans" || fail "bosluktan sonra kelime kaydedilmedi"
ui see 5 "vergi ilgi alanını kaldır|Remove vergi" || fail "ikinci kelime kaydedilmedi"
ui absent 0 "fut ilgi alanını kaldır|Remove fut" || fail "yazilmakta olan kelime erken kaydedildi"
adb shell input keyevent 66
sleep 2
ui see 5 "fut ilgi alanını kaldır|Remove fut" || fail "Enter ile kelime kaydedilmedi"
alive "ilgi alanlari"
shot 09b-ilgi-alanlari
# Genis ekranda ayarlar tek sayfa; dar ekranda (7 inc dikey) Profil ayri sayfa acar.
ui tap 10 "=Geri|=Back" || fail "ayarlardan donus"
sleep 3
ui see 3 "Yeni not|New note" || { ui tap 5 "=Geri|=Back"; sleep 3; }
check "ayarlardan donus" "Yeni not|New note"

# Sistem ayarlari degisince Android uygulamayi yeniden kurar
adb shell settings put system font_scale 1.3
sleep 8
check "buyuk yazi" "Yeni not|New note"
shot 10-buyuk-yazi
adb shell settings put system font_scale 1.0
sleep 5
D=$(adb shell wm density | grep -o '[0-9]\+' | tail -1)
adb shell wm density $((D * 85 / 100))
sleep 8
check "ekran yogunlugu" "Yeni not|New note"
shot 11-yogunluk
adb shell wm density reset
sleep 5
check son "Yeni not|New note"
echo "===== DOKUNMA IPTALLERI ====="
adb logcat -d -v time | grep -iE "InputDispatcher.*(cancel|Synthesized)" | grep -i hattnote | head -20 || true
finish
