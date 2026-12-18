/**
 * hatt://auth/reset: sifre sifirlama baglantisi. Kod kok yerlesimde islenir ve
 * yeni sifre ekrani acilir; bu ekran yalnizca ana sayfaya yonlendirir.
 */
import { Redirect } from 'expo-router';

export default function AuthReset() {
  return <Redirect href="/" />;
}
