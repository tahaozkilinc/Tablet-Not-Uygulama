# Kalem - el yazisi toplanti notlari

Tablette kalemle not alirsiniz; Kalem el yazinizi okur, temiz metne cevirir,
son tarihli isleri gorev ve hatirlatici yapar. Soru isaretli satirlari kendisi
arastirmaz: sizin MCP ile bagladiginiz yapay zekaya (not baglamiyla) gonderir,
gelen cevabi notun yanina yazar. iOS ve Android (tablet ve telefon) icin tek kod tabani.

Ayrintili kullanim, kurulum ve yayinlama rehberi: `docs/Kalem-Rehber.pdf`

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

- `src/app` - ekranlar (Notlar, Not, Kalibrasyon, Gorevler, Ayarlar)
- `src/components` - tuval (Skia), akilli panel, arayuz parcalari
- `src/lib` - not deposu, murekkep isleme, tarih, hatirlatici, takvim, disa aktarma
- `src/ai` - okuma saglayicilari (Claude / ChatGPT / sunucu), MCP istemcisi,
  arastirma mesaji ve cevap ayiklama, talimatlar, JSON semasi
- `server` - API anahtarini uygulamadan uzak tutan kucuk sunucu
- `tests` - birim testleri
