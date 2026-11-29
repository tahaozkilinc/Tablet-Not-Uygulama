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
| `npm run export:web` | Web derlemesi (`dist/`) |

## Klasorler

- `src/app` - ekranlar (Notlar, Not, Kalibrasyon, Takvim, Ayarlar, Profil, Abonelik)
- `src/components` - tuval (Skia), akilli panel, arayuz parcalari
- `src/lib` - not deposu, murekkep isleme, tarih, hatirlatici, takvim, disa aktarma
- `src/ai` - okuma saglayicilari (Claude / ChatGPT / sunucu), MCP istemcisi,
  arastirma mesaji ve cevap ayiklama, talimatlar, JSON semasi
- `server` - API anahtarini uygulamadan uzak tutan sunucu (oturum dogrulama,
  abonelik kontrolu, hiz siniri, SSRF filtresi)
- `supabase/migrations` - profil ve deneme suresi tablolari, satir duzeyi guvenlik
- `tests` - birim, guvenlik, MCP uyumluluk ve veritabani (RLS) testleri
