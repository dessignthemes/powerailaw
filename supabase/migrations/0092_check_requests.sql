-- 0092: Check requests (Dashboard → Check requests widget): someone asks for a
-- check to be issued (matter, payee, amount, purpose, operating or trust) and
-- assigns it; the person it's assigned to gets a task, and marks it issued.
-- Safe to run more than once.

create table if not exists public.check_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  matter_id uuid references public.matters (id) on delete set null,
  account text not null default 'operating' check (account in ('operating', 'trust')),
  payee text not null check (char_length(payee) between 1 and 200),
  amount numeric(14, 2) not null check (amount > 0 and amount < 1000000000),
  purpose text not null default '' check (char_length(purpose) <= 1000),
  assignee text,
  needed_by date,
  status text not null default 'open' check (status in ('open', 'issued', 'cancelled')),
  check_number text not null default '' check (char_length(check_number) <= 40),
  issued_at timestamptz,
  task_id uuid references public.tasks (id) on delete set null,
  requested_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists check_requests_org_idx on public.check_requests (org_id, status, created_at desc);

alter table public.check_requests enable row level security;
-- Read and written only through the server (service role).

notify pgrst, 'reload schema';
