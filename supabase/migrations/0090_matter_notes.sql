-- 0090: Notes tab on each matter: notes the team (e.g. secretaries) add,
-- with who wrote them and when.
-- Safe to run more than once.

create table if not exists public.matter_notes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  matter_id uuid not null references public.matters(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 20000),
  pinned boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists matter_notes_matter_idx on public.matter_notes (org_id, matter_id, created_at desc);

alter table public.matter_notes enable row level security;
-- Read and written only through the server (service role); no direct access from the browser.

notify pgrst, 'reload schema';
