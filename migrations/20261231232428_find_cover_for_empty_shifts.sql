-- Empty shifts that a manager wants to find someone for, in the same way as when someone is out.
-- A row goes if they stop looking, or someone is put on the shift by hand.
create table public.wanted_shifts (
  team_id uuid not null,
  incident_id uuid not null,
  shift_id uuid not null,
  primary key (incident_id, shift_id),
  foreign key (team_id, incident_id) references public.incidents(team_id, id) on delete cascade,
  foreign key (team_id, shift_id) references public.shifts(team_id, id) on delete cascade
);
create index on public.wanted_shifts (team_id, incident_id);
create index on public.wanted_shifts (team_id, shift_id);

-- Managers can read their own team's. Saving goes through our server's login.
alter table public.wanted_shifts enable row level security;
create policy own_team on public.wanted_shifts for select to authenticated
  using (team_id in (select app.my_team_ids()));
grant select on public.wanted_shifts to authenticated;
