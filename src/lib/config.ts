/**
 * Derleme zamani yapilandirmasi (EXPO_PUBLIC_* degiskenleri derlemeye gomulur).
 * Burada SADECE herkese acik degerler bulunur: Supabase "anon/publishable"
 * anahtari ve RevenueCat "public SDK" anahtarlari tasarim geregi gizli degildir;
 * asil yetki sunucuda ve veritabani kurallarinda (RLS) denetlenir.
 * Gizli anahtarlar (Claude, Supabase service_role, RevenueCat secret) asla buraya konmaz.
 *
 * Hesap degiskenleri bos ise uygulama hesapsiz (kisisel / deneme) modda calisir.
 */
/** Hatt'in web sitesi (GitHub Pages, kendi alan adiyla). */
export const SITE_URL = 'https://hattnote.com';
const LEGAL_BASE = `${SITE_URL}/legal`;

export const config = {
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
  supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
  /** Hatt sunucusu (server/) adresi */
  apiUrl: process.env.EXPO_PUBLIC_API_URL ?? '',
  revenueCatIosKey: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY ?? '',
  revenueCatAndroidKey: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? '',
  /** Kullanicinin kendi API anahtarini girmesine izin ver (yalnizca gelistirme / kisisel kullanim). */
  allowByok: process.env.EXPO_PUBLIC_ALLOW_BYOK === '1',
  /** Gizlilik politikasi ve kullanim kosullari (bos ise hattnote.com'daki sayfalar). */
  privacyUrl: process.env.EXPO_PUBLIC_PRIVACY_URL || `${LEGAL_BASE}/privacy.html`,
  termsUrl: process.env.EXPO_PUBLIC_TERMS_URL || `${LEGAL_BASE}/terms.html`,
  /** Herkese acik destek e-postasi (gizlilik ve kosullar sayfalarinda da yazar). */
  supportEmail: process.env.EXPO_PUBLIC_SUPPORT_EMAIL || 'ozkilinctaha@gmail.com',
  /** AdMob reklam birimi kimlikleri (bos ise Google'in test reklamlari). */
  admobBannerAndroid: process.env.EXPO_PUBLIC_ADMOB_BANNER_ANDROID ?? '',
  admobBannerIos: process.env.EXPO_PUBLIC_ADMOB_BANNER_IOS ?? '',
  /** Hesapsiz (kisisel) derlemede reklam yerlerini test reklamlariyla goster (onizleme). */
  adsPreview: process.env.EXPO_PUBLIC_ADS_PREVIEW === '1',
};

/** Misafir denemesinde sorulabilecek soru sayisi (sunucudaki GUEST_ANSWERS ile ayni). */
export const GUEST_QUESTIONS = 3;

/** Giris (e-posta, Google, Apple, Microsoft) ve profil acik mi? Yalnizca Supabase yeter. */
export const accountsEnabled = !!(config.supabaseUrl && config.supabaseAnonKey);

/**
 * Hatt'in yapay zeka sunucusu var mi? Varsa ucretsiz plan sunucunun Gemini
 * anahtariyla, Pro Claude ile calisir. Yoksa giris yapan kullanici da kendi
 * (ucretsiz) yapay zeka anahtarini baglar.
 */
export const serverEnabled = !!config.apiUrl;
