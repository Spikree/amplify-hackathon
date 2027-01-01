-- A shift can need more than one skill, like keys to open up and till to serve. Everyone on it
-- needs all of them. Each shift still has one skill of its own, so none can be without any, and
-- the rest are here.
create table public.shift_extra_skills (
  team_id uuid not null,
  shift_id uuid not null,
  skill_id uuid not null,
  primary key (shift_id, skill_id),
  foreign key (team_id, shift_id) references public.shifts(team_id, id) on delete cascade,
  -- A skill can't be removed while a shift needs it.
  foreign key (team_id, skill_id) references public.skills(team_id, id)
);
create index on public.shift_extra_skills (team_id, shift_id);
create index on public.shift_extra_skills (team_id, skill_id);

-- Managers can read their own team's. Saving goes through our server's login.
alter table public.shift_extra_skills enable row level security;
create policy own_team on public.shift_extra_skills for select to authenticated
  using (team_id in (select app.my_team_ids()));
grant select on public.shift_extra_skills to authenticated;
