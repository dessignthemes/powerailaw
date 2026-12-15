-- 0094: Folders and subfolders on AI Templates (e.g. RES → Closing letters), for
-- document templates and workflow checklists. Deleting a folder deletes its
-- subfolders; the templates in them go back to "not in a folder".
-- Safe to run more than once.

create table if not exists public.template_folders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  parent_id uuid references public.template_folders (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists template_folders_org_idx on public.template_folders (org_id, parent_id);

-- Which folder each template is in (kind doc = document template, workflow = workflow checklist).
create table if not exists public.template_folder_items (
  org_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('doc', 'workflow')),
  item_id text not null check (char_length(item_id) between 1 and 100),
  folder_id uuid not null references public.template_folders (id) on delete cascade,
  primary key (org_id, kind, item_id)
);

alter table public.template_folders enable row level security;
alter table public.template_folder_items enable row level security;
-- Read and written only through the server (service role).

notify pgrst, 'reload schema';
