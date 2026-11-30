-- Supabase'in yeni projelerde ekledigi "RLS'i otomatik ac" olay tetikleyicisi
-- fonksiyonu (public.rls_auto_enable) SECURITY DEFINER ve varsayilan olarak
-- anon / authenticated rollerince /rest/v1/rpc uzerinden cagrilabilir gorunuyor.
-- Olay tetikleyicileri EXECUTE yetkisine bakmadan calisir; disaridan cagrilmasina
-- gerek yok. Fonksiyon yoksa (yerel veritabani) hicbir sey yapilmaz.
do $$
begin
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'rls_auto_enable'
  ) then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end
$$;
