-- 0093: Two-way texts with RingCentral. Remembers when each person's texts were
-- last brought in, and lets the bell alert someone when a text reply arrives.
-- Safe to run more than once.

alter table public.ringcentral_connections add column if not exists sms_synced_at timestamptz;

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('task_assigned', 'matter_assigned', 'task_offered', 'task_accepted', 'portal_message', 'internal_message', 'new_lead', 'invoice_approval', 'text_received'));

notify pgrst, 'reload schema';
