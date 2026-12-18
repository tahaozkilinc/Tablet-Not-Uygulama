-- Yapay zekanin urettigi icerigi bildirme (Google Play'in yapay zeka icerigi
-- kurali: kullanici rahatsiz edici cevabi uygulamadan cikmadan bildirebilmeli).
-- Kullanici yalnizca kendi adina bildirim ekleyebilir; bildirimleri okuyamaz,
-- degistiremez. Kotu niyetli doldurmaya karsi kisi basi gunde 30 bildirim.
create table public.content_reports (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('answer', 'reading')),
  reason text not null check (reason in ('offensive', 'wrong', 'other')),
  question text check (char_length(question) <= 500),
  content text check (char_length(content) <= 4000),
  model text check (char_length(model) <= 100),
  created_at timestamptz not null default now()
);

create index content_reports_user_time on public.content_reports (user_id, created_at desc);

alter table public.content_reports enable row level security;
alter table public.content_reports force row level security;
revoke all on public.content_reports from anon, authenticated;
-- user_id istemciden alinmaz: varsayilan deger (auth.uid()) kullanilir.
grant insert (kind, reason, question, content, model) on public.content_reports to authenticated;

create policy content_reports_insert_own on public.content_reports
  for insert to authenticated with check ((select auth.uid()) = user_id);

create or replace function public.content_reports_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (
    select count(*) from public.content_reports
    where user_id = new.user_id and created_at > now() - interval '1 day'
  ) >= 30 then
    raise exception 'gunluk bildirim siniri' using errcode = '54000';
  end if;
  return new;
end;
$$;

revoke all on function public.content_reports_limit() from public, anon, authenticated;

create trigger content_reports_limit
  before insert on public.content_reports
  for each row execute function public.content_reports_limit();
