-- 0087: Administration → Matter numbering (like LEAP's Numbering page).
--   organizations.matter_numbering: how matter numbers and archive numbers are
--     built (components and delimiters, automatic on/off, last number used).
--   matters.archive_number / archive_seq: the number a matter gets when it's closed.
-- The matter-number trigger now accepts any number format when a number is
-- changed by hand (not only REP-2026-3709).
-- Safe to run more than once.

alter table public.organizations add column if not exists matter_numbering jsonb;

alter table public.matters add column if not exists archive_number text;
alter table public.matters add column if not exists archive_seq integer;
create unique index if not exists matters_org_archive_number_uidx on public.matters (org_id, archive_number) where archive_number is not null;
create index if not exists matters_org_archive_seq_idx on public.matters (org_id, archive_seq desc);

create or replace function public.assign_matter_number()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  tz text;
  yr int;
  next_seq int;
  start_at int;
  first_part text;
  tail text;
begin
  -- A matter keeps its number, unless someone deliberately gives it a new one.
  if tg_op = 'UPDATE' and old.matter_number is not null then
    if new.matter_number is null or new.matter_number = old.matter_number then
      new.matter_number := old.matter_number;
      new.matter_seq := old.matter_seq;
      new.matter_code := old.matter_code;
    else
      first_part := split_part(new.matter_number, '-', 1);
      new.matter_code := case when first_part ~ '^[A-Z][A-Z0-9]{1,5}$' then first_part else old.matter_code end;
      tail := substring(new.matter_number from '([0-9]{1,9})$');
      new.matter_seq := case
        when tail is not null and not exists (select 1 from matters m where m.org_id = new.org_id and m.matter_seq = tail::int and m.id <> new.id) then tail::int
        else old.matter_seq
      end;
    end if;
    return new;
  end if;

  if new.matter_code is null or new.matter_number is not null then
    return new;
  end if;

  new.matter_code := upper(new.matter_code);

  -- One matter number at a time per firm.
  perform pg_advisory_xact_lock(hashtextextended('matter_number:' || new.org_id::text, 0));

  select coalesce(o.timezone, 'America/New_York'), coalesce(o.matter_number_start, 1)
    into tz, start_at
    from organizations o where o.id = new.org_id;
  tz := coalesce(tz, 'America/New_York');
  start_at := coalesce(start_at, 1);

  select greatest(coalesce(max(m.matter_seq), 0) + 1, start_at)
    into next_seq
    from matters m where m.org_id = new.org_id;

  yr := extract(year from (coalesce(new.created_at, now()) at time zone tz))::int;

  new.matter_seq := next_seq;
  new.matter_number := new.matter_code || '-' || yr::text || '-' || (case when next_seq < 10000 then lpad(next_seq::text, 4, '0') else next_seq::text end);
  return new;
end;
$$;

notify pgrst, 'reload schema';
