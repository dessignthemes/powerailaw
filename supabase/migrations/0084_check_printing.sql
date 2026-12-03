-- 0084: Printing checks (AI Accountant → Accounting menu → Print checks).
-- When a check (trust or operating) was printed, and by whom. Safe to run twice.

alter table public.acct_transactions add column if not exists printed_at timestamptz;
alter table public.acct_transactions add column if not exists printed_by uuid references public.profiles (id) on delete set null;

notify pgrst, 'reload schema';
