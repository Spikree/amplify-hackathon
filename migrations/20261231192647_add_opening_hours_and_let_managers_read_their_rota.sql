-- The weekly rota: opening hours, and the rules that let managers read their own team's rota.
-- As before, saving goes through our server's login, so nobody is granted insert, update or delete.

-- A day with no row is closed. If "closes" isn't after "opens", it means the next day, so a
-- bar can close at 2am, and 00:00 to 00:00 is open all day.
create table public.opening_hours (
  team_id uuid not null references public.teams(id) on delete cascade,
  -- Monday is 1 and Sunday is 7.
  weekday smallint not null check (weekday between 1 and 7),
  opens time not null,
  closes time not null,
  primary key (team_id, weekday)
);
alter table public.opening_hours enable row level security;

create policy own_team on public.opening_hours for select to authenticated
  using (team_id in (select app.my_team_ids()));
create policy own_team on public.rota_weeks for select to authenticated
  using (team_id in (select app.my_team_ids()));
create policy own_team on public.shifts for select to authenticated
  using (team_id in (select app.my_team_ids()));
create policy own_team on public.assignments for select to authenticated
  using (team_id in (select app.my_team_ids()));
create policy own_team on public.staff_windows for select to authenticated
  using (team_id in (select app.my_team_ids()));

grant select on public.opening_hours, public.rota_weeks, public.shifts, public.assignments,
  public.staff_windows
  to authenticated;
