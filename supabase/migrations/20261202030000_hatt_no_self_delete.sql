-- Hatt: kullanici hesabini kendisi silemez (urun karari, 2026-11-30).
-- Silme, web sayfasindaki talep formuyla istenir (account_deletion_requests);
-- uygulama sahibi talebi dogrulayip hesabi Supabase panelinden siler.
-- Fonksiyon yerinde kalir; yalnizca kullanicilarin cagirma yetkisi kaldirilir.
revoke execute on function public.delete_my_account() from authenticated, anon, public;
