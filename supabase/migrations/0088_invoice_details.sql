-- 0088: New invoice like LEAP's — "Invoice To" (name and address printed on the
-- invoice) and "Staff Assigned To".
-- Safe to run more than once.

alter table public.invoices add column if not exists bill_to text;
alter table public.invoices add column if not exists assigned_to uuid references public.profiles(id) on delete set null;
create index if not exists invoices_org_assigned_idx on public.invoices (org_id, assigned_to);

notify pgrst, 'reload schema';
