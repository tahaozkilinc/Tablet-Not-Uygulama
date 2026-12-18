-- Hatt: misafir (uye olmadan) deneme.
--
-- Misafir, Supabase'in anonim girisiyle bir oturum alir (e-posta yok).
-- Hatt'in ucretsiz yapay zekasiyla kisa bir deneme yapar: toplam 3 soru ve
-- sinirli sayida okuma. Sayaclar omur boyudur (gunluk degil); butun
-- misafirler icin ayrica gunluk bir tavan vardir ki anonim hesap acarak
-- Hatt'in ucretsiz kotasi tuketilemesin. Misafir hesaplari 30 gun sonra silinir.

create table if not exists public.guest_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('analyze', 'answer')),
  count integer not null default 0,
  primary key (user_id, kind)
);

comment on table public.guest_usage is 'Misafir deneme sayaci (omur boyu). Yalnizca sunucu yazar; misafir kendi satirini okuyabilir.';

alter table public.guest_usage enable row level security;
alter table public.guest_usage force row level security;
revoke all on public.guest_usage from anon, authenticated;
grant select on public.guest_usage to authenticated;

drop policy if exists guest_usage_select_own on public.guest_usage;
create policy guest_usage_select_own on public.guest_usage
  for select to authenticated
  using ((select auth.uid()) = user_id);

create table if not exists public.guest_daily (
  day date not null,
  kind text not null check (kind in ('analyze', 'answer')),
  count integer not null default 0,
  primary key (day, kind)
);

comment on table public.guest_daily is 'Butun misafirlerin gunluk toplam kullanimi (kota korumasi). Yalnizca sunucu.';

alter table public.guest_daily enable row level security;
alter table public.guest_daily force row level security;
revoke all on public.guest_daily from anon, authenticated;

-- Misafir kullanimini sayar. p_delta = -1: istek basarisiz oldu, hak geri verilir.
-- Donen deger: 'ok' | 'user_limit' (misafirin hakki bitti) | 'global_limit' (gunluk tavan doldu).
create or replace function public.bump_guest_usage(p_user uuid, p_kind text, p_limit integer, p_global integer, p_delta integer default 1)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v integer;
begin
  if p_kind not in ('analyze', 'answer') then
    return 'user_limit';
  end if;
  if p_delta < 0 then
    update public.guest_usage set count = greatest(0, count - 1) where user_id = p_user and kind = p_kind;
    update public.guest_daily set count = greatest(0, count - 1) where day = v_day and kind = p_kind;
    return 'ok';
  end if;

  insert into public.guest_daily as d (day, kind, count) values (v_day, p_kind, 1)
  on conflict (day, kind) do update set count = d.count + 1 where d.count < p_global
  returning d.count into v;
  if v is null then
    return 'global_limit';
  end if;

  v := null;
  insert into public.guest_usage as g (user_id, kind, count) values (p_user, p_kind, 1)
  on conflict (user_id, kind) do update set count = g.count + 1 where g.count < p_limit
  returning g.count into v;
  if v is null then
    update public.guest_daily set count = greatest(0, count - 1) where day = v_day and kind = p_kind;
    return 'user_limit';
  end if;
  return 'ok';
end;
$$;

revoke all on function public.bump_guest_usage(uuid, text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.bump_guest_usage(uuid, text, integer, integer, integer) to service_role;

-- Saklama: misafir hesaplari 30 gun, gunluk misafir sayaclari 7 gun.
create or replace function public.hatt_retention_cleanup()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.ai_usage where day < (now() at time zone 'utc')::date - 7;
  delete from public.content_reports where created_at < now() - interval '1 year';
  delete from public.account_deletion_requests where created_at < now() - interval '1 year';
  delete from public.guest_daily where day < (now() at time zone 'utc')::date - 7;
  delete from auth.users where is_anonymous and created_at < now() - interval '30 days';
$$;

revoke all on function public.hatt_retention_cleanup() from public, anon, authenticated;
