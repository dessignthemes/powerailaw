-- 0077: links between contacts (spouse, partner, parent/child, sibling,
-- business partner, assistant, other). Each link is stored both ways, so it
-- shows on both cards: "B is A's <type>" in the row (contact_id = A,
-- related_id = B). A company's employees use contacts.employer_id (already there).
-- Safe to run twice.

create table if not exists public.contact_links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  contact_id uuid not null references public.contacts (id) on delete cascade,
  related_id uuid not null references public.contacts (id) on delete cascade,
  type text not null default 'other',
  note text not null default '',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (contact_id, related_id)
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'contact_links_type_check') then
    alter table public.contact_links add constraint contact_links_type_check
      check (type in ('spouse', 'partner', 'parent', 'child', 'sibling', 'business_partner', 'assistant', 'assists', 'other'));
  end if;
end $$;

create index if not exists contact_links_org_contact_idx on public.contact_links (org_id, contact_id);
create index if not exists contact_links_related_idx on public.contact_links (related_id);

alter table public.contact_links enable row level security;

drop policy if exists contact_links_select on public.contact_links;
create policy contact_links_select on public.contact_links for select using (org_id = public.auth_org_id());
drop policy if exists contact_links_insert on public.contact_links;
create policy contact_links_insert on public.contact_links for insert with check (org_id = public.auth_org_id());
drop policy if exists contact_links_update on public.contact_links;
create policy contact_links_update on public.contact_links for update using (org_id = public.auth_org_id()) with check (org_id = public.auth_org_id());
drop policy if exists contact_links_delete on public.contact_links;
create policy contact_links_delete on public.contact_links for delete using (org_id = public.auth_org_id());

notify pgrst, 'reload schema';
