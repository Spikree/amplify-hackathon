-- Teams, rotas, repairs and the log. See ARCHITECTURE.md, section 5.
--
-- Everything goes through the app's own server, which checks the login and the team.
-- So these tables have row level security on, with no grants and no policies: the
-- public Data API can't read or change any of them.

create extension if not exists "btree_gist" with schema extensions cascade;
create schema app;

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  timezone text not null default 'Europe/London',
  min_rest_minutes int not null default 660 check (min_rest_minutes between 0 and 1440),
  created_at timestamptz not null default now()
);

create table public.team_managers (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id text not null references auth."user"(id) on delete cascade,
  primary key (team_id, user_id)
);
create index on public.team_managers (user_id);

create table public.skills (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 40),
  unique (team_id, name),
  unique (team_id, id)
);

create table public.staff (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  display_name text not null check (length(display_name) <= 80),
  phone text check (length(phone) <= 30),
  contact_agreed_at timestamptz,
  max_week_minutes int not null check (max_week_minutes between 0 and 10080),
  -- A scrambled copy of the private link, never the link itself.
  link_token_hash bytea unique,
  active boolean not null default true,
  unique (team_id, id)
);

create table public.staff_skills (
  team_id uuid not null,
  staff_id uuid not null,
  skill_id uuid not null,
  primary key (staff_id, skill_id),
  foreign key (team_id, staff_id) references public.staff(team_id, id) on delete cascade,
  foreign key (team_id, skill_id) references public.skills(team_id, id) on delete cascade
);
create index on public.staff_skills (team_id, staff_id);
create index on public.staff_skills (team_id, skill_id);

create table public.rota_weeks (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  -- Goes up by one on every change, so a repair made from an old rota can be refused.
  version int not null default 1,
  unique (team_id, week_start),
  unique (team_id, id)
);

-- A shift that needs two people is two rows.
create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null,
  rota_week_id uuid not null,
  skill_id uuid not null,
  during tstzrange not null check (
    not isempty(during) and lower_inc(during) and not upper_inc(during)
    and not lower_inf(during) and not upper_inf(during)
  ),
  unique (team_id, id, during),
  unique (team_id, id),
  foreign key (team_id, rota_week_id) references public.rota_weeks(team_id, id) on delete cascade,
  foreign key (team_id, skill_id) references public.skills(team_id, id)
);
create index on public.shifts (team_id, rota_week_id);
create index on public.shifts (team_id, skill_id);

-- "during" is copied from the shift, and the foreign key keeps it in step.
create table public.assignments (
  shift_id uuid primary key,
  team_id uuid not null,
  staff_id uuid not null,
  during tstzrange not null,
  foreign key (team_id, shift_id, during)
    references public.shifts(team_id, id, during) on update cascade on delete cascade,
  foreign key (team_id, staff_id) references public.staff(team_id, id),
  -- Checked when the transaction ends, so people can swap shifts within one.
  constraint no_double_booking
    exclude using gist (staff_id with =, during with &&)
    deferrable initially deferred
);
create index on public.assignments (team_id, shift_id, during);
create index on public.assignments (team_id, staff_id);

create table public.staff_windows (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null,
  staff_id uuid not null,
  kind text not null check (kind in ('unavailable', 'volunteer')),
  during tstzrange not null check (not isempty(during)),
  foreign key (team_id, staff_id) references public.staff(team_id, id) on delete cascade
);
create index on public.staff_windows (team_id, staff_id);
create index on public.staff_windows using gist (staff_id, during);

create table public.incidents (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  opened_at timestamptz not null default now(),
  covered_at timestamptz,
  unique (team_id, id)
);

-- No column for why someone is off, on purpose.
create table public.absences (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null,
  incident_id uuid not null,
  staff_id uuid not null,
  during tstzrange not null check (not isempty(during)),
  cancelled_at timestamptz,
  foreign key (team_id, incident_id) references public.incidents(team_id, id) on delete cascade,
  foreign key (team_id, staff_id) references public.staff(team_id, id)
);
create index on public.absences (team_id, incident_id);
create index on public.absences (team_id, staff_id);

create table public.repairs (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null,
  incident_id uuid not null,
  status text not null default 'proposed'
    check (status in ('proposed', 'applied', 'replaced', 'cancelled')),
  proven_best boolean not null,
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  unique (team_id, id),
  foreign key (team_id, incident_id) references public.incidents(team_id, id) on delete cascade
);
create index on public.repairs (team_id, incident_id);

create table public.repair_weeks (
  team_id uuid not null,
  repair_id uuid not null,
  rota_week_id uuid not null,
  base_version int not null,
  primary key (repair_id, rota_week_id),
  foreign key (team_id, repair_id) references public.repairs(team_id, id) on delete cascade,
  foreign key (team_id, rota_week_id) references public.rota_weeks(team_id, id) on delete cascade
);
create index on public.repair_weeks (team_id, repair_id);
create index on public.repair_weeks (team_id, rota_week_id);

create table public.repair_changes (
  team_id uuid not null,
  repair_id uuid not null,
  shift_id uuid not null,
  from_staff_id uuid,
  to_staff_id uuid not null,
  primary key (repair_id, shift_id),
  foreign key (team_id, repair_id) references public.repairs(team_id, id) on delete cascade,
  foreign key (team_id, shift_id) references public.shifts(team_id, id) on delete cascade,
  foreign key (team_id, from_staff_id) references public.staff(team_id, id),
  foreign key (team_id, to_staff_id) references public.staff(team_id, id)
);
create index on public.repair_changes (team_id, repair_id);
create index on public.repair_changes (team_id, shift_id);
create index on public.repair_changes (team_id, from_staff_id);
create index on public.repair_changes (team_id, to_staff_id);

-- A "yes" is for one exact shift. A "no" leaves the person out of this incident.
create table public.responses (
  team_id uuid not null,
  incident_id uuid not null,
  staff_id uuid not null,
  shift_id uuid not null,
  response text not null check (response in ('yes', 'no', 'no_answer')),
  responded_at timestamptz not null default now(),
  primary key (incident_id, staff_id, shift_id),
  foreign key (team_id, incident_id) references public.incidents(team_id, id) on delete cascade,
  foreign key (team_id, staff_id) references public.staff(team_id, id),
  foreign key (team_id, shift_id) references public.shifts(team_id, id) on delete cascade
);
create index on public.responses (team_id, incident_id);
create index on public.responses (team_id, staff_id);
create index on public.responses (team_id, shift_id);

-- The permanent log. IDs only: no names, phone numbers or reasons.
create table public.events (
  id bigint generated always as identity primary key,
  team_id uuid not null,
  incident_id uuid,
  actor text not null check (actor in ('manager', 'staff', 'system')),
  kind text not null,
  staff_id uuid,
  shift_id uuid,
  at timestamptz not null default now()
);
create index on public.events (team_id, at);

create function app.block_event_changes() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'events cannot be changed';
end $$;

create trigger events_append_only
  before update or delete or truncate on public.events
  for each statement execute function app.block_event_changes();

alter table public.teams enable row level security;
alter table public.team_managers enable row level security;
alter table public.skills enable row level security;
alter table public.staff enable row level security;
alter table public.staff_skills enable row level security;
alter table public.rota_weeks enable row level security;
alter table public.shifts enable row level security;
alter table public.assignments enable row level security;
alter table public.staff_windows enable row level security;
alter table public.incidents enable row level security;
alter table public.absences enable row level security;
alter table public.repairs enable row level security;
alter table public.repair_weeks enable row level security;
alter table public.repair_changes enable row level security;
alter table public.responses enable row level security;
alter table public.events enable row level security;
