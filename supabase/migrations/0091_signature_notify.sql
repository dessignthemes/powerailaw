-- LawPower AI — Send for signature: staff to tell when the document is signed
-- (or declined). The person who sent it is always told. Safe to run more than once.

alter table signature_requests add column if not exists notify_emails text[] not null default '{}';

notify pgrst, 'reload schema';
