-- Hatt: saklama sureleri (Gizlilik Politikasi, bolum 6) her gece uygulanir.
--   ai_usage         7 gunden eski sayac kayitlari
--   content_reports  1 yildan eski bildirimler

create extension if not exists pg_cron with schema pg_catalog;

create or replace function public.hatt_retention_cleanup()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.ai_usage where day < (now() at time zone 'utc')::date - 7;
  delete from public.content_reports where created_at < now() - interval '1 year';
$$;

revoke all on function public.hatt_retention_cleanup() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'hatt-retention';
select cron.schedule('hatt-retention', '17 3 * * *', 'select public.hatt_retention_cleanup()');
