-- Each person can have a private link to see their own shifts, without an account. staff already has
-- a scrambled copy of it, which managers can't read. This is how they know that there is one.
alter table public.staff add column link_made_at timestamptz;
update public.staff set link_made_at = now() where link_token_hash is not null;
alter table public.staff
  add constraint link_has_a_date check ((link_token_hash is null) = (link_made_at is null));
grant select (link_made_at) on public.staff to authenticated;

-- How far past this week the links show. 0 is only this week.
alter table public.teams
  add column staff_weeks_ahead smallint not null default 1 check (staff_weeks_ahead between 0 and 12);
