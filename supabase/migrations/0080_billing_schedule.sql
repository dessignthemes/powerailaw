-- 0080: the firm's billing schedule (Settings → Time tracking).
-- Each person's hourly rate (and title), the firm's default hourly rate, and the
-- flat-fee services the firm offers. Time is priced: the matter's own rate if it
-- has one, else the rate of the person who did the work, else the firm default.
-- Safe to run twice.

alter table public.organizations add column if not exists default_rate_cents integer check (default_rate_cents between 0 and 10000000);

create table if not exists public.billing_rates (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null default '' check (char_length(title) <= 80),
  hourly_rate_cents integer check (hourly_rate_cents between 0 and 10000000),
  updated_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

create table if not exists public.fee_schedule (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  category text not null default '' check (char_length(category) <= 80),
  price_cents integer not null check (price_cents between 0 and 1000000000),
  notes text not null default '' check (char_length(notes) <= 500),
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists fee_schedule_org_idx on public.fee_schedule (org_id, position);

alter table public.billing_rates enable row level security;
alter table public.fee_schedule enable row level security;
drop policy if exists "Members can see their workspace's rates" on public.billing_rates;
create policy "Members can see their workspace's rates" on public.billing_rates for select using (org_id = auth_org_id());
drop policy if exists "Members can see their workspace's fee schedule" on public.fee_schedule;
create policy "Members can see their workspace's fee schedule" on public.fee_schedule for select using (org_id = auth_org_id());

notify pgrst, 'reload schema';
