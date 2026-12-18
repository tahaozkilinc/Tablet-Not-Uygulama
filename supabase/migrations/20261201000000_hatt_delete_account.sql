-- Kullanici kendi hesabini uygulamanin icinden silebilir (App Store ve Google
-- Play kurali). Yalnizca oturumun sahibi olan hesap silinir: fonksiyon hicbir
-- parametre almaz, kimligi auth.uid()'den okur. Profil, notlar ve not parcalari
-- auth.users'a "on delete cascade" ile bagli oldugu icin birlikte silinir.
-- Deneme kaydi (trial_ledger) e-posta karmasiyla tutulur ve kalir.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'oturum gerekli' using errcode = '42501';
  end if;
  delete from auth.users where id = v_uid;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
