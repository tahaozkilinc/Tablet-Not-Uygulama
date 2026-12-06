/**
 * hatt://auth/callback: e-posta dogrulama ve tarayici girisi donusu.
 * Kod, kok yerlesimdeki baglanti dinleyicisinde islenir; bu ekran ana sayfaya yonlendirir.
 */
import { Redirect } from 'expo-router';

export default function AuthCallback() {
  return <Redirect href="/" />;
}
