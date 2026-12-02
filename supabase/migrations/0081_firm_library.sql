-- 0081: The firm's document library (Documents page): the standard documents and
-- templates the firm uses again and again (intake forms, retainers, letters…),
-- in folders and tagged by matter type (REP, RES, PRO…). Uploaded Word/PDF files
-- live in library_files; fill-in templates (AI Templates) get a folder and
-- matter types too. From a matter, a library file is copied into the matter's
-- Documents. Safe to run twice.

create table if not exists public.library_folders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists library_folders_org_idx on public.library_folders (org_id, position);

create table if not exists public.library_files (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  folder_id uuid references public.library_folders (id) on delete set null,
  name text not null check (char_length(name) between 1 and 200),
  description text not null default '' check (char_length(description) <= 600),
  storage_path text not null unique,
  file_type text not null,
  size_bytes bigint not null default 0,
  matter_types text[] not null default '{}',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists library_files_org_idx on public.library_files (org_id, folder_id);

alter table public.doc_templates add column if not exists library_folder_id uuid references public.library_folders (id) on delete set null;
alter table public.doc_templates add column if not exists matter_types text[] not null default '{}';

alter table public.library_folders enable row level security;
alter table public.library_files enable row level security;
drop policy if exists "Members can see their firm's library folders" on public.library_folders;
create policy "Members can see their firm's library folders" on public.library_folders for select using (org_id = auth_org_id());
drop policy if exists "Members can see their firm's library files" on public.library_files;
create policy "Members can see their firm's library files" on public.library_files for select using (org_id = auth_org_id());

notify pgrst, 'reload schema';
