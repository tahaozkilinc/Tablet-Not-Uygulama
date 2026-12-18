-- Hatt: yapay zeka istekleri icin ortak hiz kapisi (token bucket).
--
-- Supabase Edge Function'in her kopyasi ayri calisir; Google'in dakikalik
-- istek sinirini (RPM) asmamak icin butun kopyalar ayni kovadan jeton alir.
-- Kova saniyede (dakikalik hiz / 60) jeton dolar, en fazla p_burst jeton tutar.
-- Oncelik: dusuk oncelikli istekler (misafir, okuma) kovada p_reserve kadar
-- jeton kalmasini bekler; boylece yogunlukta once Pro ve sorular gecer.
-- Kova bosken istek bekletilmez, uygulama birazdan otomatik yeniden dener.
--
-- Bu tablo yalnizca sunucu (service_role) tarafindan kullanilir.

create table if not exists public.ai_gate (
  name text primary key check (char_length(name) between 1 and 64),
  tokens double precision not null,
  updated_at timestamptz not null default clock_timestamp()
);

comment on table public.ai_gate is 'Yapay zeka istek kovasi (hiz siniri). Yalnizca sunucu.';

alter table public.ai_gate enable row level security;
alter table public.ai_gate force row level security;
revoke all on public.ai_gate from anon, authenticated;

-- Kovadan bir jeton almaya calisir. Donen deger: true (gec) | false (yogun).
create or replace function public.take_ai_token(p_name text, p_rate_per_min integer, p_burst integer, p_reserve integer default 0)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_tokens double precision;
  v_at timestamptz;
  v_burst integer := greatest(1, least(p_burst, 100000));
  v_rate integer := greatest(1, least(p_rate_per_min, 1000000));
  v_reserve integer := greatest(0, least(p_reserve, v_burst));
begin
  if p_name is null or char_length(p_name) not between 1 and 64 then
    return false;
  end if;
  insert into public.ai_gate (name, tokens, updated_at) values (p_name, v_burst, v_now)
  on conflict (name) do nothing;

  select tokens, updated_at into v_tokens, v_at from public.ai_gate where name = p_name for update;
  v_tokens := least(v_burst, v_tokens + greatest(0, extract(epoch from (v_now - v_at))) * v_rate / 60.0);

  if v_tokens >= 1 + v_reserve then
    update public.ai_gate set tokens = v_tokens - 1, updated_at = v_now where name = p_name;
    return true;
  end if;
  update public.ai_gate set tokens = v_tokens, updated_at = v_now where name = p_name;
  return false;
end;
$$;

revoke all on function public.take_ai_token(text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.take_ai_token(text, integer, integer, integer) to service_role;
