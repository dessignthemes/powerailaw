-- 0089: each person's pinned (favourite) matter types, shown at the top of the
-- Matter type list.
-- Safe to run more than once.

alter table public.profiles add column if not exists pinned_matter_types text[];

notify pgrst, 'reload schema';
