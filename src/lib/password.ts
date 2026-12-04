/**
 * E-posta ile uyelik icin istemci tarafi kurallar. Ayni kurallar Supabase
 * Auth ayarlarinda da acilmalidir (sunucu tarafi zorunluluk); buradaki kontrol
 * kullaniciya erken ve anlasilir geri bildirim icindir.
 */
import { tx } from '../i18n';
const COMMON = new Set([
  '12345678',
  '123456789',
  '1234567890',
  'password',
  'password1',
  'qwerty123',
  'qwertyui',
  'sifre123',
  'parola123',
  'abc12345',
  '11111111',
  '00000000',
  'iloveyou1',
  'hatt1234',
]);

export function isValidEmail(email: string): boolean {
  const e = email.trim();
  return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
}

/** Sorun yoksa null, varsa kullaniciya gosterilecek kisa aciklama. */
export function passwordProblem(pw: string, email = ''): string | null {
  if (pw.length < 8) return tx('Şifre en az 8 karakter olmalı.');
  if (pw.length > 72) return tx('Şifre en fazla 72 karakter olabilir.');
  if (!/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(pw) || !/\d/.test(pw)) return tx('Şifrede en az bir harf ve bir rakam olmalı.');
  // Turkce yerel ayarda "I" -> "ı" olur; e-posta ve liste ASCII oldugundan iki bicim de denenir.
  const forms = [pw.toLowerCase(), pw.toLocaleLowerCase('tr')];
  if (forms.some((f) => COMMON.has(f))) return tx('Bu şifre çok yaygın; başka bir şifre seçin.');
  const local = email.trim().split('@')[0]?.toLowerCase();
  if (local && local.length >= 4 && forms.some((f) => f.includes(local))) return tx('Şifre e-posta adınızı içermemeli.');
  return null;
}
