-- 0079: time from activities. Billable things people do on a matter (emails
-- sent, documents added or revised, tasks and workflow steps completed) become
-- suggested time entries at the firm's standard times. Nothing is billed until
-- someone approves a suggestion: it then goes into Time Tracking (time_entries)
-- for the person who did the work. Safe to run twice.

-- The firm's standard time for each kind of activity (minutes; 0 = don't suggest).
alter table public.organizations add column if not exists activity_times jsonb;

create table if not exists public.time_suggestions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  matter_id uuid not null references public.matters (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null, -- who did the work
  activity_key text not null,               -- the first activity in the group
  activity_ids text[] not null default '{}', -- every activity the suggestion covers
  activity_at timestamptz not null,
  kind text not null,
  description text not null default '',
  minutes integer not null check (minutes between 0 and 1440),
  task_id uuid references public.tasks (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'dismissed')),
  time_entry_id uuid references public.time_entries (id) on delete set null,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, activity_key)
);
create index if not exists time_suggestions_matter_idx on public.time_suggestions (matter_id);

alter table public.time_suggestions enable row level security;
drop policy if exists "Members can see their workspace's time suggestions" on public.time_suggestions;
create policy "Members can see their workspace's time suggestions" on public.time_suggestions for select using (org_id = auth_org_id());

notify pgrst, 'reload schema';
