-- 0082: Matter accounting and the New Jersey trust (IOLTA) triple ledger.
--
-- The books stay in acct_transactions (one row per money movement):
--   account 'trust'     · kind income = deposit into trust, expense = paid out of
--                          trust (check / wire / electronic), transfer = earned fees
--                          moved to the operating account
--   account 'operating' · income = payment received, expense = check or cost paid
--
-- The three ledgers NJ R.1:21-6 asks for come from these rows:
--   1. Trust account register (the checkbook): every trust entry, in order, with a
--      running balance.
--   2. Client ledgers: the same entries, one ledger per matter.
--   3. Monthly three-way reconciliation: bank statement (adjusted for outstanding
--      checks and deposits in transit) = register = total of the client ledgers.
--      Each one is saved in trust_reconciliations.
--
-- Trust entries are never deleted: a mistake is voided (it stays on the register,
-- crossed out, with who voided it and why). Safe to run more than once.

alter table public.acct_transactions add column if not exists check_number text check (char_length(check_number) <= 20);
alter table public.acct_transactions add column if not exists cleared_on date;
alter table public.acct_transactions add column if not exists voided_at timestamptz;
alter table public.acct_transactions add column if not exists voided_by uuid references public.profiles (id) on delete set null;
alter table public.acct_transactions add column if not exists void_reason text not null default '' check (char_length(void_reason) <= 500);
alter table public.acct_transactions add column if not exists reconciliation_id uuid;

create index if not exists acct_txn_trust_idx on public.acct_transactions (org_id, account, txn_date);
-- A check number is used once per account (voided checks keep theirs).
create unique index if not exists acct_txn_check_uidx on public.acct_transactions (org_id, account, check_number)
  where check_number is not null and check_number <> '';

create table if not exists public.trust_reconciliations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  period_end date not null,
  statement_balance numeric(14, 2) not null,
  deposits_in_transit numeric(14, 2) not null default 0,
  outstanding_checks numeric(14, 2) not null default 0,
  adjusted_bank numeric(14, 2) not null,
  register_balance numeric(14, 2) not null,
  client_ledgers_total numeric(14, 2) not null,
  balanced boolean not null default false,
  client_balances jsonb not null default '[]'::jsonb, -- each matter's balance on that day
  outstanding jsonb not null default '[]'::jsonb,     -- the open checks / deposits listed
  notes text not null default '' check (char_length(notes) <= 2000),
  prepared_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (org_id, period_end)
);
create index if not exists trust_recon_org_idx on public.trust_reconciliations (org_id, period_end desc);

alter table public.trust_reconciliations enable row level security;
drop policy if exists "Members can see their firm's trust reconciliations" on public.trust_reconciliations;
create policy "Members can see their firm's trust reconciliations" on public.trust_reconciliations for select using (org_id = auth_org_id());

notify pgrst, 'reload schema';
