-- 0086: Payment requests (AI Accountant → Accounting menu → Payment requests).
-- Ask a client to pay into the trust account (e.g. a deposit or retainer) or the
-- operating account, by email with the firm's LawPay link. When the money comes
-- in, "Mark paid" records the deposit on the matter. Safe to run twice.

create table if not exists public.payment_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  matter_id uuid not null references public.matters (id) on delete cascade,
  client_id uuid references public.clients (id) on delete set null,
  account text not null check (account in ('trust', 'operating')),
  amount numeric(14, 2) not null check (amount > 0 and amount < 1000000000),
  reason text not null default '' check (char_length(reason) <= 300),
  due_date date,
  to_email text not null default '' check (char_length(to_email) <= 500),
  status text not null default 'sent' check (status in ('sent', 'paid', 'cancelled')),
  sent_at timestamptz,
  reminded_at timestamptz,
  paid_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists payment_requests_org_idx on public.payment_requests (org_id, status, created_at desc);
create index if not exists payment_requests_matter_idx on public.payment_requests (matter_id);

alter table public.payment_requests enable row level security;
drop policy if exists "Members can see their firm's payment requests" on public.payment_requests;
create policy "Members can see their firm's payment requests" on public.payment_requests for select using (org_id = auth_org_id());

notify pgrst, 'reload schema';
