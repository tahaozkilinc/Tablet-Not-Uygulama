# Hatt - el yazisi toplanti notlari

Tablette kalemle not alirsiniz; Hatt el yazinizi okur, temiz metne cevirir,
son tarihli isleri gorev ve hatirlatici yapar. Soru isaretli satirlari kendisi
arastirmaz: sizin MCP ile bagladiginiz yapay zekaya (not baglamiyla) gonderir,
gelen cevabi notun yanina yazar. iOS ve Android (tablet ve telefon) icin tek kod tabani.

Hesap: Apple, Google, Microsoft (Outlook) ya da e-posta ve sifreyle uyelik
(Supabase Auth). Ilk ay ucretsiz, sonrasi Hatt Pro aboneligi (App Store /
Google Play, RevenueCat). Hesap ayarlari `.env.example` dosyasinda; bu degerler
verilmezse uygulama hesapsiz, yalnizca cihazda calisir.

Ayrintili kullanim, kurulum ve yayinlama rehberi: `docs/Hatt-Rehber.pdf`
Guvenlik testleri ve yayindan once yapilacaklar: `docs/Hatt-Guvenlik-Raporu.pdf`

## Hizli baslangic (gelistirici)

```bash
npm install
npx expo run:android     # Android cihaz/emulator (Android Studio gerekir)
npx expo run:ios         # iPad/iPhone (Mac + Xcode gerekir)
npm run web              # tarayicida hizli onizleme
```

Mac olmadan tablete kurmak icin EAS bulut derlemesi:

```bash
npx eas-cli@latest build --profile preview --platform android   # APK
npx eas-cli@latest build --profile preview --platform ios        # Apple Developer hesabi gerekir
```

## Komutlar

| Komut | Ne yapar |
| --- | --- |
| `npm run typecheck` | TypeScript kontrolu |
| `npm test` | Birim testleri (vitest) |
| `npm run lint` | ESLint (Expo ayarlari) |
| `npm run server` | Uygulamayi baskalarina acarken kullanilan API sunucusu |
| `npm run edge:build` | Ayni sunucuyu Supabase Edge Function olarak derler (`supabase/functions/hatt-api`) |
| `npm run edge:deploy` | Derleyip Supabase'e yukler (Supabase CLI ile giris gerekir) |
| `npm run export:web` | Web derlemesi (`dist/`) |

## Klasorler

- `src/app` - ekranlar (Notlar, Not, Kalibrasyon, Takvim, Ayarlar, Profil, Abonelik)
- `src/components` - tuval (Skia), akilli panel, arayuz parcalari
- `src/lib` - not deposu, murekkep isleme, tarih, hatirlatici, takvim, disa aktarma
- `src/ai` - okuma saglayicilari (Claude / ChatGPT / sunucu), MCP istemcisi,
  arastirma mesaji ve cevap ayiklama, talimatlar, JSON semasi
- `server` - API anahtarini uygulamadan uzak tutan sunucu (oturum dogrulama,
  abonelik kontrolu, hiz siniri, SSRF filtresi)
- `supabase/migrations` - profil ve deneme suresi tablolari, satir duzeyi guvenlik,
  kullanicinin kendi yapay zeka anahtarlari (Vault, sifreli), gunluk sayac, saklama sureleri
- `public/legal` - gizlilik politikasi ve kullanim kosullari (GitHub Pages'te yayinlanir)

## Hesap silme talepleri

Kullanici hesabini uygulamadan silemez. Google Play'in istedigi silme sayfasi:
`https://tahaozkilinc.github.io/Tablet-Not-Uygulama/legal/delete-account.html`
(Play Console > Data safety > "Delete account URL" alanina bu adres yazilir).
Gelen talepler Supabase > Table Editor > `account_deletion_requests` tablosuna
duser. Talebi yapan adrese e-postayla dogrulama gonderin; dogrulaninca hesabi
Authentication > Users bolumunden silin ve talebin `handled_at` alanini
doldurun. Anahtarlar, sayaclar ve bildirimler hesapla birlikte kendiliginden
silinir. Talepler en gec 30 gun icinde islenmelidir.

## Ucretsiz yapay zeka (Hatt'in Gemini anahtari)

Ucretsiz planda notlari Hatt'in kendi Gemini anahtari okur; kullanici anahtar
girmez ve anahtari goremez. Anahtar uygulamada degil, Supabase Edge Function
"hatt-api" icinde gizli degisken olarak durur (Supabase > Edge Functions >
Secrets > `GEMINI_API_KEY`). Anahtari degistirmek icin oradaki degeri
guncellemek yeter; uygulamayi yeniden derlemek gerekmez. Gunluk sinirlar
(varsayilan 120 okuma, 40 soru) `FREE_ANALYZE_PER_DAY` ve `FREE_ANSWER_PER_DAY`
ile ayarlanir. Pro icin `ANTHROPIC_API_KEY` eklenince Pro kullanicilar Claude
Opus 5.5 ile okur; eklenmezse onlar da Gemini ile okur.
- `tests` - birim, guvenlik, MCP uyumluluk ve veritabani (RLS) testleri
