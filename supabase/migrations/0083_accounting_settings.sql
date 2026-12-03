-- 0083: Accounting settings (AI Accountant → Settings).
--   organizations.accounting_settings  general, invoice, time, aging, GL codes, offices
--   bank_accounts      the firm's operating and trust accounts (each entry says which)
--   payment_types      Wire, Personal check, Trust check, Cashier's check, Cash, Card, online…
--   activity_codes     time codes (A101…, L110…), flat-fee codes, expense codes (E101…)
-- Safe to run more than once.

alter table public.organizations add column if not exists accounting_settings jsonb not null default '{}'::jsonb;

create table if not exists public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('operating', 'trust')),
  name text not null check (char_length(name) between 1 and 100),
  bank_name text not null default '' check (char_length(bank_name) <= 100),
  account_title text not null default '' check (char_length(account_title) <= 200), -- the name printed on checks
  routing_number text not null default '' check (routing_number ~ '^[0-9]{0,9}$'),
  account_number text not null default '' check (account_number ~ '^[0-9]{0,17}$'),
  next_check_number integer check (next_check_number between 1 and 99999999),
  is_default boolean not null default false,
  active boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists bank_accounts_org_idx on public.bank_accounts (org_id, kind, position);

create table if not exists public.payment_types (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  kind text not null check (kind in ('wire', 'check', 'cashiers_check', 'cash', 'card', 'online', 'ach', 'other')),
  active boolean not null default true,
  position integer not null default 0
);
create index if not exists payment_types_org_idx on public.payment_types (org_id, position);
create unique index if not exists payment_types_org_name_uidx on public.payment_types (org_id, name);

create table if not exists public.activity_codes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('time', 'fee', 'expense')),
  code text not null check (char_length(code) between 1 and 60),
  description text not null default '' check (char_length(description) <= 300),
  amount numeric(14, 2) check (amount >= 0 and amount < 1000000000), -- fee price / expense amount each
  group_on_invoice boolean not null default false,
  active boolean not null default true,
  position integer not null default 0,
  unique (org_id, kind, code)
);
create index if not exists activity_codes_org_idx on public.activity_codes (org_id, kind, position);

-- Which bank account each money movement went through.
alter table public.acct_transactions add column if not exists bank_account_id uuid references public.bank_accounts (id) on delete set null;
-- Check numbers are unique per bank account (two operating accounts can both have a #1001).
drop index if exists public.acct_txn_check_uidx;
create unique index if not exists acct_txn_check_bank_uidx on public.acct_transactions (org_id, account, (coalesce(bank_account_id::text, '')), check_number)
  where check_number is not null and check_number <> '';

alter table public.bank_accounts enable row level security;
alter table public.payment_types enable row level security;
alter table public.activity_codes enable row level security;
drop policy if exists "Members can see their firm's payment types" on public.payment_types;
create policy "Members can see their firm's payment types" on public.payment_types for select using (org_id = auth_org_id());
drop policy if exists "Members can see their firm's activity codes" on public.activity_codes;
create policy "Members can see their firm's activity codes" on public.activity_codes for select using (org_id = auth_org_id());
-- Bank account numbers are read only by the server (no browser policy).

notify pgrst, 'reload schema';
