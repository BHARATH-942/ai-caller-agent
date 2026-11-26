-- VoiceBlast schema. Runs on Supabase Postgres (and PGlite in local dev mode).

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null default '',
  email text,
  phone_verified text,                      -- user's own number for test calls
  settings jsonb not null default '{}'::jsonb,  -- voice defaults + campaign limits
  kill_switch boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default '',
  phone text not null,                      -- E.164
  email text,
  group_name text,
  tags text[] not null default '{}',
  consent_status text not null default 'granted' check (consent_status in ('granted','pending','opted_out')),
  consent_timestamp timestamptz,
  consent_source text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, phone)
);
create index if not exists contacts_user_idx on public.contacts(user_id, group_name);

create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text,
  category text not null default 'Event' check (category in ('Event','Party','College','Reminder','Other')),
  message_text text,
  audio_url text,
  audio_source text not null default 'tts' check (audio_source in ('tts','upload')),
  voice text,
  language text not null default 'en',
  status text not null default 'draft' check (status in ('draft','scheduled','queued','running','paused','completed','cancelled')),
  total_recipients int not null default 0,
  completed_calls int not null default 0,
  answered_calls int not null default 0,
  failed_calls int not null default 0,
  settings jsonb not null default '{}'::jsonb,
  consent_confirmed_at timestamptz,
  is_demo boolean not null default false,
  scheduled_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists campaigns_user_idx on public.campaigns(user_id, created_at desc);

create table if not exists public.campaign_recipients (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  name text,
  phone text not null,
  status text not null default 'pending'
    check (status in ('pending','queued','initiated','ringing','answered','completed','no_answer','busy','failed','cancelled')),
  retry_count int not null default 0,
  next_retry_at timestamptz,
  last_attempt_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, phone)
);
create index if not exists recipients_campaign_idx on public.campaign_recipients(campaign_id, status);

create table if not exists public.call_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  campaign_id uuid references public.campaigns(id) on delete cascade,
  campaign_recipient_id uuid references public.campaign_recipients(id) on delete set null,
  phone text not null,
  provider text not null default 'demo',
  provider_call_id text,
  status text not null default 'queued'
    check (status in ('pending','queued','initiated','ringing','answered','completed','no_answer','busy','failed','cancelled')),
  is_demo boolean not null default false,
  is_test boolean not null default false,
  duration int not null default 0,
  started_at timestamptz,
  answered_at timestamptz,
  ended_at timestamptz,
  failure_reason text,
  retry_count int not null default 0,
  provider_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create unique index if not exists call_logs_provider_call_uidx on public.call_logs(provider, provider_call_id) where provider_call_id is not null;
create index if not exists call_logs_user_idx on public.call_logs(user_id, created_at desc);
create index if not exists call_logs_campaign_idx on public.call_logs(campaign_id, created_at desc);

create table if not exists public.opt_outs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  phone text not null,
  opted_out_at timestamptz not null default now(),
  source text,
  unique (user_id, phone)
);

create table if not exists public.provider_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  provider_name text not null default 'demo',
  configuration jsonb not null default '{}'::jsonb,  -- non-secret only; secrets live in server env
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  payload jsonb not null,
  processed boolean not null default false,
  received_at timestamptz not null default now(),
  unique (provider, event_id)
);

-- ---------- Row Level Security ----------
-- The API server connects with a privileged role and scopes every query by user_id;
-- RLS is defence-in-depth for any direct (anon/authenticated) access via Supabase.
alter table public.profiles enable row level security;
alter table public.contacts enable row level security;
alter table public.campaigns enable row level security;
alter table public.campaign_recipients enable row level security;
alter table public.call_logs enable row level security;
alter table public.opt_outs enable row level security;
alter table public.provider_settings enable row level security;
alter table public.webhook_events enable row level security;  -- no policies: service role only

create policy profiles_own on public.profiles for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy contacts_own on public.contacts for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy campaigns_own on public.campaigns for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy recipients_own on public.campaign_recipients for all
  using (exists (select 1 from public.campaigns c where c.id = campaign_id and c.user_id = auth.uid()))
  with check (exists (select 1 from public.campaigns c where c.id = campaign_id and c.user_id = auth.uid()));
create policy call_logs_read_own on public.call_logs for select using (user_id = auth.uid());
create policy opt_outs_own on public.opt_outs for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy provider_settings_own on public.provider_settings for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Auto-create a profile when a Supabase user signs up.
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (user_id, name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'name', ''), new.email)
  on conflict (user_id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
