-- Team setup: managers can read their own team through the data API, and invite each other.
--
-- Reads go through the data API with the manager's own login, so these rules apply to them.
-- Saving still goes through our server's admin login, so nobody is granted insert, update
-- or delete here.

-- One team per person for now. Drop this if people ever need to run several.
drop index public.team_managers_user_id_idx;
alter table public.team_managers add constraint one_team_per_manager unique (user_id);

-- "Till" and "till" are the same skill.
create unique index skills_name_any_case on public.skills (team_id, lower(name));

-- An invite is deleted when it is used or cancelled, so each link works once.
create table public.team_invites (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  -- A scrambled copy of the link, never the link itself.
  token_hash bytea not null unique,
  created_by text not null references auth."user"(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
create index on public.team_invites (team_id);
create index on public.team_invites (created_by);
alter table public.team_invites enable row level security;

-- Kept out of `public`, so the data API doesn't offer it. It has to skip the rules itself:
-- a rule on team_managers that reads team_managers would go round in circles.
create function app.my_team_ids() returns setof uuid
language sql stable security definer set search_path = ''
as $$ select team_id from public.team_managers where user_id = (select auth.uid()) $$;
revoke all on function app.my_team_ids() from public;
grant usage on schema app to authenticated;
grant execute on function app.my_team_ids() to authenticated;

create policy own_team on public.teams for select to authenticated
  using (id in (select app.my_team_ids()));
create policy own_team on public.team_managers for select to authenticated
  using (team_id in (select app.my_team_ids()));
create policy own_team on public.skills for select to authenticated
  using (team_id in (select app.my_team_ids()));
create policy own_team on public.staff for select to authenticated
  using (team_id in (select app.my_team_ids()));
create policy own_team on public.staff_skills for select to authenticated
  using (team_id in (select app.my_team_ids()));
create policy own_team on public.team_invites for select to authenticated
  using (team_id in (select app.my_team_ids()));

grant select on public.teams, public.team_managers, public.skills, public.staff_skills
  to authenticated;
-- Everything except the scrambled links.
grant select (id, team_id, display_name, phone, contact_agreed_at, max_week_minutes, active)
  on public.staff to authenticated;
grant select (id, team_id, created_by, created_at, expires_at)
  on public.team_invites to authenticated;

-- Names and emails of the people who run the caller's team. Accounts belong to Amplify, so
-- they can't be read directly.
create function public.my_team_managers() returns table (user_id text, name text, email text)
language sql stable security definer set search_path = ''
as $$
  select m.user_id, u.name, u.email
  from public.team_managers m
  join auth."user" u on u.id = m.user_id
  where m.team_id in (select app.my_team_ids())
  order by u.name, m.user_id
$$;
revoke all on function public.my_team_managers() from public, anon;
grant execute on function public.my_team_managers() to authenticated;
