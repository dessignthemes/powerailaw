-- 0078: every contact opens in the full card (like a client card). The card's
-- extra details (title, middle name, date of birth, several phone lines,
-- address parts, letter salutation…) are kept here; the usual columns (name,
-- email, phone, address, notes) stay in step so the rest of LawPower works as before.
-- Safe to run twice.

alter table public.contacts add column if not exists profile jsonb;
