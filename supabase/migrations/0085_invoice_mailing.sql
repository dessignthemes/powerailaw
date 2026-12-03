-- 0085: Invoice mailing: when an invoice was last emailed to the client. Safe to run twice.

alter table public.invoices add column if not exists sent_at timestamptz;

notify pgrst, 'reload schema';
