-- 0095: Drafts. Emails, secure messages, texts and documents being written are
-- saved as you type (and with Save draft), so nothing is lost and you can come
-- back to them on any computer. Each person's drafts are their own.
-- Safe to run more than once.

create table if not exists public.drafts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  key text not null check (char_length(key) between 1 and 200),
  kind text not null check (kind in ('email', 'portal', 'text', 'document')),
  matter_id uuid references public.matters (id) on delete cascade,
  title text not null default '' check (char_length(title) <= 300),
  data jsonb not null default '{}'::jsonb check (octet_length(data::text) <= 400000),
  updated_at timestamptz not null default now(),
  unique (user_id, key)
);
create index if not exists drafts_user_idx on public.drafts (org_id, user_id, matter_id, updated_at desc);

alter table public.drafts enable row level security;
-- Read and written only through the server (service role).

notify pgrst, 'reload schema';
