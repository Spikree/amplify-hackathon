-- Repairs on the saved rota: who is out, what people said, and what changed.
--
-- As before, managers can only read their own team's rows. Saving goes through our server's
-- login, so nobody is granted insert, update or delete.

-- Set once the rota has been changed, or if everyone can come in after all. A team has one open
-- incident at a time, so one repair fits everybody who is out.
alter table public.incidents add column closed_at timestamptz;
create unique index one_open_incident on public.incidents (team_id) where closed_at is null;

-- Two people can't both be told that a shift is theirs.
create unique index one_yes_per_shift on public.responses (incident_id, shift_id)
  where response = 'yes';

-- For showing what happened, one incident at a time.
create index on public.events (incident_id);

create policy own_team on public.incidents for select to authenticated
  using (team_id in (select app.my_team_ids()));
create policy own_team on public.absences for select to authenticated
  using (team_id in (select app.my_team_ids()));
create policy own_team on public.responses for select to authenticated
  using (team_id in (select app.my_team_ids()));
create policy own_team on public.events for select to authenticated
  using (team_id in (select app.my_team_ids()));

grant select on public.incidents, public.absences, public.responses, public.events
  to authenticated;

-- How many shifts each person has covered lately, so it isn't always the same people. It runs as
-- whoever is asking, so the rules above still apply.
create view public.recent_covers with (security_invoker = true) as
  select team_id, staff_id, count(*)::int as covers
  from public.events
  where kind = 'cover_applied' and at > now() - interval '28 days'
  group by team_id, staff_id;
grant select on public.recent_covers to authenticated;
