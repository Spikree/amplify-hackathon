# Covered: architecture

Read with `SPEC.md`.

## 1. Overview

One Next.js app, one Postgres database, and a solver that knows about neither.

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js UI] <--> W[Web Worker: solver]
  end
  UI --> API[Next.js server]
  API --> V[Same solver module: validate]
  API --> DB[(Amplify Postgres)]
  Auth[Amplify Auth] --- API
```

| Part | Choice | Reason |
|---|---|---|
| Site | Next.js and TypeScript on Amplify Gen 3 | One codebase, already deploying |
| Solver | Pure TypeScript in a Web Worker | Instant, and uses no free-plan compute |
| Server | Next.js Server Actions and routes | The browser cannot be trusted, so re-check everything |
| Buttons, forms and pop-ups | shadcn/ui, copied into `src/components/ui` | Tested, accessible parts that we can restyle, shared by the whole site |
| Data | Amplify Postgres | Relational data, real transactions |
| Login | Amplify Auth, managers only, through our server | Page scripts never see the session. Staff use private links |
| AI | None | Repairs come from the solver, so they're exact and free to run |

Not using AppSync, DynamoDB, SNS, Step Functions, WebSockets or polling. Only the manager changes the rota, so live updates aren't needed.

## 2. Folders

```text
src/
  solver/        pure logic: no React, database, clock or network
    types.ts  rules.ts  shareOut.ts  solve.ts  trades.ts  direct.ts  reasons.ts  plan.ts  check.ts  bruteForce.ts  stress.ts
  rota/          pure logic for a saved rota: clock times, the chart, what needs attention, what each change does
    time.ts  week.ts  edit.ts  checks.ts  page.ts  mine.ts
  repair/        pure logic for finding cover and weak spots: who to call, what to say, and what to ask the solver
    calls.ts  words.ts  saved.ts  team.ts  weakSpots.ts
  worker/        thin Web Worker wrapper, and a small pool for the stress test
  demo/          the made-up cafe, kept in the visitor's browser, and everything our server would do with it
  server/        database, auth, repair and login limit services
  lib/           Server Actions: auth, team, rota, repairs, me
  app/           demo, app, me, api
  components/    rota/ is the week, repair/ is finding cover on it, stress/ is finding weak spots, me/ is the staff link,
                 app/ is what every page is part of, demo/ is what only the demo has
migrations/      the database, one file per change
tests/
docs/build-log.md
docs/deploying.md
```

`solver/` must not import from any other folder. Enforce it with a lint rule.

## 3. Solver contract

```ts
export type Id = string;
/** Epoch milliseconds. Ranges are [start, end). */
export type Range = { start: number; end: number };

export type Staff = {
  id: Id;
  name: string;
  skillIds: Id[];
  maxWeekMinutes: number;
  recentCovers: number;
  unavailable: Range[];
  volunteerWindows: Range[];
};

/** One person's place on a shift. They need one of `skillIds`, and all of `mustHave`. */
export type Shift = Range & { id: Id; skillIds: Id[]; mustHave?: Id[]; weekKey: string };

export type Assignment = { shiftId: Id; staffId: Id };
/**
 * `givesUp` is a shift of their own that they come off in return. `overLimits` means it's over their
 * weekly hours or leaves them less rest, and the manager chose that.
 */
export type Change = { shiftId: Id; from: Id | null; to: Id; givesUp?: Id; overLimits?: boolean };

export type SolveInput = {
  now: number;
  minRestMinutes: number;
  staff: Staff[];
  /** Include shifts around the edges of the week, so rest is checked correctly. */
  shifts: Shift[];
  assignments: Assignment[];
  absences: { staffId: Id; range: Range }[];
  /** Shifts that were empty already and need someone too. */
  wantedShiftIds: Id[];
  /** People who said no in this incident. They keep any shift they said yes to before that. */
  excludedStaffIds: Id[];
  /** People who only get a shift when nobody else can take it. */
  lastResortIds: Id[];
  /** Changes people have already agreed to, each with the shift they'd give up for it. */
  lockedChanges: Change[];
  maxChainLength: number; // 3
  timeLimitMs: number; // 10,000
};

export type RuleCode =
  | "MISSING_SKILL" | "OVERLAP" | "REST" | "MAX_HOURS"
  | "UNAVAILABLE" | "ABSENT" | "EXCLUDED" | "GIVEN_UP" | "ALREADY_STARTED";

export type Score = {
  uncovered: number;
  /** Shifts given to people who are a last resort. */
  lastResorts: number;
  peopleChanged: number;
  nonVolunteers: number;
  recentCovers: number;
  minutesMoved: number;
};

export type Repair = {
  changes: Change[];
  uncoveredShiftIds: Id[];
  score: Score;
  reasons: { staffId: Id; code: string; values: Record<string, string | number> }[];
};

export type SolveResult = {
  best: Repair;
  alternatives: Repair[]; // at most 2
  provenBest: boolean; // false if the time limit was hit
  blockers: { shiftId: Id; staffId: Id; rule: RuleCode }[];
  /** No repair keeps every locked change. Ask the manager before dropping one. */
  lockedConflict: boolean;
};

/** The timer is passed in, so the solver never reads a clock itself. */
export function solve(input: SolveInput, elapsedMs: () => number): SolveResult;

export type Plan = {
  result: SolveResult;
  /** At most 5 more repairs, where someone who is out swaps shifts with whoever covers for them. */
  swaps: Repair[];
  /** At most 3 ways to leave everyone's own shifts alone. Some go past a limit. */
  direct: Repair[];
  /** A better repair that means dropping something already agreed. */
  withoutPromises?: SolveResult;
};

/** Everything the page offers. It calls `solve()`, then looks for the other ways. */
export function plan(input: SolveInput, elapsedMs: () => number): Plan;
```

`now` is passed in, so tests and the demo can control time. `weekKey` is the Monday of the shift's week in the team's time zone.

### Algorithm

**First, people who can simply take the shifts** (`shareOut.ts`). Swaps are rarely needed, and searching for them first ran out of time when someone was off all week.

1. Remove absent people from their affected shifts. Those shifts become the open list, with any empty ones the manager wants filled.
2. For each person, list every set of open shifts they could take on top of their own.
3. Add people one at a time, keeping only the best 3 ways to cover each set of shifts. This finds the best repairs without a swap, exactly, in a few milliseconds. More than 8 shifts are done 8 at a time, which is quick but not exact.

**Then swaps**, by depth-first search with branch and bound:

4. If shifts are still empty, keep that repair and look for swaps that fill them. After that, search everything.
5. Pick the open shift with the fewest possible people. For each person who could take it:
   - If it fits, assign it.
   - If one of their own shifts is in the way, free that shift, add it to the open list, and continue the chain. Stop at `maxChainLength` people.
6. Also try leaving the shift uncovered.
7. Drop a branch when it can no longer beat the third-best result found so far, or when the people in it don't have enough spare hours between them.
8. Before searching, work out which shifts can't be filled without leaving a gap somewhere. The search then knows the fewest gaps it can hope for.
9. Search repairs with few people first, then allow one more at a time.
10. Stop when nothing better is possible or time runs out. Set `provenBest` to match.

**Agreed changes** (`lockedChanges`) are in every repair. A swap that was agreed is put in place first, then the rest is shared out. If they can't all be kept, `lockedConflict` says so instead of dropping one silently. A yes can depend on coming off one of their own shifts (`givesUp`). Then that shift needs someone too, they can't be given it back, and nothing else can be taken from them for the same cover.

The page shows an answer after about 1 second at most, then keeps checking for up to 10 more. Once the manager acts on a repair, it stops changing.

Details that matter:
- Never give a person back the shift they just gave up.
- Check everyone who gains a shift against **all** the rules in the final rota.
- Two routes to the same final rota count as one result.
- Someone who is out can gain a shift at another time, but only as a last resort.
- Each gained shift can free at most one of that person's own shifts, and only one that is in the way.
- An existing rule break elsewhere in the rota must not block a repair. Show it as a warning.
- Use real instants for rest and hours, so clock changes are handled correctly.

`bruteForce.ts` tries every allowed assignment for tiny rotas and is used only in tests. It must use the same chain limits, and share the rule checks but **not** the search code.

### Just asking one person

`direct.ts` only looks when the best repair moves someone's own shift or leaves a gap.

1. Solve it with nobody giving anything up (`maxChainLength` 1).
2. For the first shift nobody is free for, list everyone who could take it if only rest and weekly hours were in the way. Sort them by who it suits best.
3. For each one, lock that change with `overLimits` and solve the rest the same way, until nothing is left that someone could take.

A shift someone agreed to past their limits counts as theirs before the search starts, because a limit the rota already breaks never stops a repair. So the search itself didn't change. They keep their own shifts for it, and every other rule is still checked (`isOverLimits()` in `src/solver/rules.ts`).

### Swapping shifts

`trades.ts` finds ways for whoever is out to swap shifts with the person who covers for them. The code calls this a *trade*, because in the search a *swap* is any step where someone gives up a shift.

1. Check every pair of shifts in the same week. The other person has to be able to take the one that needs cover, and whoever is out has to be able to take theirs. This uses the same rules as the search, on the rota as it will be once everyone has done what they agreed to.
2. Put them in order: whoever the best repair would ask, then people who are OK to ask, volunteers, the closest in length, and the fewest recent covers. Everyone gets one turn before anyone gets two.
3. Solve each one with both halves as agreed changes, so it covers every other open shift too. Leave it out if it has more gaps than the best repair, or if it was found already. Stop at 5, or when time runs out.

### Stress test

`stress.ts` is pure logic on top of `solve()`. It lists the cases and rates each result. It never starts workers itself.

```ts
/** One person out for one local day. */
export type StressCase = { staffId: Id; dayKey: string; absence: Range };
export type StressRating = "safe" | "fragile" | "breaks" | "unknown";
export type StressResult = { case: StressCase; rating: StressRating; repair: Repair; blockers: Blocker[] };
```

**Building a case**
- One case per person per local day on which one of their shifts starts, in the team's time zone.
- The absence covers that whole day, extended to the end of any shift that starts that day. If a shift from the night before runs into it, the absence starts when that shift ends.
- Keep unavailable times. Leave `excludedStaffIds` and `lockedChanges` empty.

**Rating a result,** in this order:
1. `provenBest` is false: `unknown`.
2. A shift opened by this absence is still uncovered: `breaks`.
3. `peopleChanged` is 2 or more: `fragile`.
4. Otherwise: `safe`.

"Breaks" means no repair exists within `maxChainLength`, so the app says so.

**Running it**
- Use up to 4 workers, and always leave one core free. Each worker solves one case at a time and posts its result, which drives the progress count.
- Make each case's input only when a worker is free for it. All of a big team's at once would fill the memory.
- `solveCase()` first checks if one person can simply take every shift. No search could beat that, so it stops there: under 1 ms instead of 20 to 80 ms for a team of 150. A test checks it against `solve()`.
- Cancel by emptying the queue and ignoring late answers. Each case has a 3-second limit. Results so far stay on screen, marked incomplete.
- Give each run an ID and ignore messages from older runs.
- Keep results in memory only. No server route, table or event is needed.

**On a saved rota** (`src/repair/weakSpots.ts`)
- Test only the shifts that haven't started. Keep the weeks on either side, so the rest between them still counts.
- Anyone who is out or away comes off those shifts first, so each test is only about one person. Empty places aren't part of any test.
- Several people can share a shift, so list each gap once, with everyone it's about.
- Training needs no second run. A weak spot is cleared exactly when one person can take everything in it, so `trainingFor()` checks the rules for that directly. A test compares it with a full re-test for 150 random teams.
- A small team takes under a second. One of 150 took 9 to 17 seconds on a busy laptop, and the page stays usable.

## 4. Repair flow

```mermaid
sequenceDiagram
  actor M as Manager
  participant S as Solver (browser)
  participant A as Server
  participant D as Postgres
  M->>A: Sam's out
  A->>D: Save incident and absence
  A-->>S: The rota, who is out, what people said
  S-->>M: Best repair, reasons, who to call
  loop Each call
    M->>A: Yes, no or no answer
    A->>D: Save it
    S-->>M: Another repair, if it's needed
  end
  M->>A: Change the rota
  A->>D: Begin, lock the team and weeks, check versions
  A->>A: Re-check every yes and every rule
  A->>D: Update rota, bump versions, log, commit
```

**A repair is only saved once it's used.** Until then the browser works it out from the saved rota, who is out and what people have said, so another manager can carry on from the same place. The page reads all of that again when someone comes back to it, such as after a phone call. Which repair the manager picked is only remembered in their own browser tab. Once someone says yes to part of it, every manager is shown a repair that keeps that.

**Applying a repair** (`applyRepair()`), in one transaction:
1. Lock the `teams` row, then the `rota_weeks` rows in date order.
2. If this repair is already applied, return success and change nothing. The browser makes its ID, so sending it twice is safe.
3. If the incident is finished, or a week's `version` isn't the one the repair was worked out from, refuse. The page then works out a new one.
4. Check the repair on fresh data with `solver/check.ts`: every shift that needs cover is dealt with, everyone has said yes to exactly this, and no rule is broken. It shares the rules with the search but **not** the code.
5. Update the assignments, add 1 to each `version`, save the repair, write events and close the incident.

Repair states: `proposed`, `applied`, `replaced`, `cancelled`. Only `applied` is used so far.

## 5. Database

A shift that needs two people is stored as two shift rows.

The files in `migrations/` are the real thing. This is the same design without the extra indexes.

```sql
create extension if not exists btree_gist with schema extensions;
create schema if not exists app;

create table teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  timezone text not null default 'Europe/London',
  min_rest_minutes int not null default 660 check (min_rest_minutes >= 0),
  -- New staff start with this limit. Each person's own is in staff.
  max_week_minutes int not null default 2880 check (max_week_minutes between 0 and 10080),
  created_at timestamptz not null default now(),
  -- How far past this week the staff links show. 0 is only this week.
  staff_weeks_ahead smallint not null default 1 check (staff_weeks_ahead between 0 and 12)
);

create table team_managers (
  team_id uuid not null references teams(id) on delete cascade,
  user_id text not null references auth."user"(id) on delete cascade,
  primary key (team_id, user_id)
);

create table skills (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references teams(id) on delete cascade,
  name text not null,
  unique (team_id, name),
  unique (team_id, id)
);

create table staff (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references teams(id) on delete cascade,
  display_name text not null,
  phone text,
  email text,
  contact_agreed_at timestamptz,
  max_week_minutes int not null check (max_week_minutes >= 0),
  link_token_hash bytea unique,
  active boolean not null default true,
  -- Managers can read this, but not the scrambled link.
  link_made_at timestamptz,
  unique (team_id, id),
  constraint link_has_a_date check ((link_token_hash is null) = (link_made_at is null))
);

create table staff_skills (
  team_id uuid not null,
  staff_id uuid not null,
  skill_id uuid not null,
  primary key (staff_id, skill_id),
  foreign key (team_id, staff_id) references staff(team_id, id) on delete cascade,
  foreign key (team_id, skill_id) references skills(team_id, id) on delete cascade
);

create table rota_weeks (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references teams(id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  version int not null default 1,
  unique (team_id, week_start),
  unique (team_id, id)
);

create table shifts (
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
  foreign key (team_id, rota_week_id) references rota_weeks(team_id, id) on delete cascade,
  foreign key (team_id, skill_id) references skills(team_id, id)
);

-- Any skills a shift needs besides its own skill_id. Its people need them all between them.
create table shift_extra_skills (
  team_id uuid not null,
  shift_id uuid not null,
  skill_id uuid not null,
  primary key (shift_id, skill_id),
  foreign key (team_id, shift_id) references shifts(team_id, id) on delete cascade,
  foreign key (team_id, skill_id) references skills(team_id, id)
);

-- "during" is copied from the shift, and the foreign key keeps it in step.
create table assignments (
  shift_id uuid primary key,
  team_id uuid not null,
  staff_id uuid not null,
  during tstzrange not null,
  foreign key (team_id, shift_id, during)
    references shifts(team_id, id, during) on update cascade on delete cascade,
  foreign key (team_id, staff_id) references staff(team_id, id),
  constraint no_double_booking
    exclude using gist (staff_id with =, during with &&)
    deferrable initially deferred
);

create table staff_windows (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null,
  staff_id uuid not null,
  kind text not null check (kind in ('unavailable', 'volunteer')),
  during tstzrange not null check (not isempty(during)),
  foreign key (team_id, staff_id) references staff(team_id, id) on delete cascade
);

-- No row means closed. If "closes" isn't after "opens", it means the next day, and 00:00 to
-- 00:00 is open all day. Monday is 1.
create table opening_hours (
  team_id uuid not null references teams(id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  opens time not null,
  closes time not null,
  primary key (team_id, weekday)
);

create table incidents (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references teams(id) on delete cascade,
  opened_at timestamptz not null default now(),
  covered_at timestamptz,
  -- The rota has been changed, or it was called off.
  closed_at timestamptz,
  unique (team_id, id)
);
-- One repair fits everybody who is out.
create unique index one_open_incident on incidents (team_id) where closed_at is null;

-- No reason column, on purpose.
create table absences (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null,
  incident_id uuid not null,
  staff_id uuid not null,
  during tstzrange not null check (not isempty(during)),
  cancelled_at timestamptz,
  foreign key (team_id, incident_id) references incidents(team_id, id) on delete cascade,
  foreign key (team_id, staff_id) references staff(team_id, id)
);

-- Empty shifts that a manager wants to find someone for.
create table wanted_shifts (
  team_id uuid not null,
  incident_id uuid not null,
  shift_id uuid not null,
  primary key (incident_id, shift_id),
  foreign key (team_id, incident_id) references incidents(team_id, id) on delete cascade,
  foreign key (team_id, shift_id) references shifts(team_id, id) on delete cascade
);

create table repairs (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null,
  incident_id uuid not null,
  status text not null default 'proposed'
    check (status in ('proposed', 'applied', 'replaced', 'cancelled')),
  proven_best boolean not null,
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  unique (team_id, id),
  foreign key (team_id, incident_id) references incidents(team_id, id) on delete cascade
);

create table repair_weeks (
  team_id uuid not null,
  repair_id uuid not null,
  rota_week_id uuid not null,
  base_version int not null,
  primary key (repair_id, rota_week_id),
  foreign key (team_id, repair_id) references repairs(team_id, id) on delete cascade,
  foreign key (team_id, rota_week_id) references rota_weeks(team_id, id) on delete cascade
);

create table repair_changes (
  team_id uuid not null,
  repair_id uuid not null,
  shift_id uuid not null,
  from_staff_id uuid,
  to_staff_id uuid not null,
  primary key (repair_id, shift_id),
  foreign key (team_id, repair_id) references repairs(team_id, id) on delete cascade,
  foreign key (team_id, shift_id) references shifts(team_id, id) on delete cascade,
  foreign key (team_id, from_staff_id) references staff(team_id, id),
  foreign key (team_id, to_staff_id) references staff(team_id, id)
);

-- A "yes" is for one exact shift. A "no" leaves the person out of this incident, apart from any
-- other shift they had already said yes to.
create table responses (
  team_id uuid not null,
  incident_id uuid not null,
  staff_id uuid not null,
  shift_id uuid not null,
  response text not null check (response in ('yes', 'no', 'no_answer')),
  responded_at timestamptz not null default now(),
  -- A shift of their own that they come off in return. The yes is for both together.
  gives_up_shift_id uuid,
  check (gives_up_shift_id is null or (response = 'yes' and gives_up_shift_id <> shift_id)),
  foreign key (team_id, gives_up_shift_id) references shifts(team_id, id) on delete cascade,
  -- They agreed even though it's over their weekly hours or leaves them less rest.
  over_limits boolean not null default false,
  check (not over_limits or (response = 'yes' and gives_up_shift_id is null)),
  primary key (incident_id, staff_id, shift_id),
  foreign key (team_id, incident_id) references incidents(team_id, id) on delete cascade,
  foreign key (team_id, staff_id) references staff(team_id, id),
  foreign key (team_id, shift_id) references shifts(team_id, id) on delete cascade
);
create unique index one_yes_per_shift on responses (incident_id, shift_id) where response = 'yes';

-- IDs only: no names, phone numbers or absence reasons.
create table events (
  id bigint generated always as identity primary key,
  team_id uuid not null,
  incident_id uuid,
  actor text not null check (actor in ('manager', 'staff', 'system')),
  kind text not null,
  staff_id uuid,
  shift_id uuid,
  at timestamptz not null default now()
);

create function app.block_event_changes() returns trigger
language plpgsql as $$
begin
  raise exception 'events cannot be changed';
end $$;

create trigger events_append_only
  before update or delete on events
  for each row execute function app.block_event_changes();

-- How many shifts each person has covered lately. It runs as whoever is asking.
create view recent_covers with (security_invoker = true) as
  select team_id, staff_id, count(*)::int as covers from events
  where kind = 'cover_applied' and at > now() - interval '28 days'
  group by team_id, staff_id;

create index on assignments (staff_id);
create index on shifts (rota_week_id);
create index on staff_windows using gist (staff_id, during);
create index on events (team_id, at);

-- One team per person for now.
alter table team_managers add constraint one_team_per_manager unique (user_id);

-- Deleted when used or cancelled, so each link works once.
create table team_invites (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references teams(id) on delete cascade,
  token_hash bytea not null unique,
  created_by text not null references auth."user"(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);

-- How often each address has got a password wrong or asked for an email. Only our server uses it.
create table tries (
  key bytea primary key, -- scrambled, so it holds no readable email or address
  count int not null default 0,
  counts_until timestamptz not null default now(),
  blocked_until timestamptz,
  blocks int not null default 0, -- some waits get longer each time
  forget_at timestamptz not null default now() -- deleted after this, within about two days
);

-- Every table has row level security on. Logged-in managers may read their own team's rows
-- in the tables the app needs, and may never write through the data API.
create function app.my_team_ids() returns setof uuid
language sql stable security definer set search_path = ''
as $$ select team_id from public.team_managers where user_id = (select auth.uid()) $$;
create policy own_team on staff for select to authenticated
  using (team_id in (select app.my_team_ids())); -- and the same on the other tables
```

Notes:
- **`no_double_booking`** makes Postgres refuse overlapping shifts even if the code has a bug. It is checked at commit, so people can trade shifts in one transaction. The other rules are checked in code.
- **All data goes through our server.** The browser never talks to the database or the data API.
- **Reading** (`getTeam()` in `src/server/team.ts`, `getRota()` in `src/server/rota.ts`, `getOpenRepair()` in `src/server/repairs.ts`) uses the data API with the manager's own login, so the database only returns their team, even if our code has a mistake.
- **Saving** (`changeTeam()`) uses the server's own database login, which skips those rules and can't switch to a limited role. The team comes from the login, never from the request, and every query must include it. Each action needs a test for the wrong team.
- **A new table** needs a policy and a `select` grant before the app can read it.
- **One change at a time:** changing shifts, opening hours or the time zone, adding time away, removing someone and every step of finding cover all lock the team's `teams` row first. A change to a week also adds 1 to its `version`, so an old repair is refused.
- **Changing shifts** (`changeShifts()`): `src/rota/edit.ts` works out what a drag, press or form would change, and the page shows it before it's saved. Each change says what the place on the shift was like before. If that isn't what's saved now, another manager got there first and nothing is saved. Shifts are updated in place, because repairs refer to them. Changing one by hand drops any yes about it, because they agreed to how it was before.
- **One repair at a time:** a team has one open incident, and anyone else who is out joins it. Someone who is out counts as away everywhere else too, such as when copying a week.
- **Several skills on one shift:** the search checks one place at a time, so `skillJobs` makes each skill one place's job first. It goes to someone who is staying, then to whoever is out, then to an empty place. Whoever takes over that place must have it. The server works this out again before it saves.
- **Who is out** only blocks the times they're out. The solver treats them as a last resort for anything else (`lastResorts` in `src/solver/rules.ts`), and the server checks the times again when they answer.
- **Going past someone's limits:** the yes says so (`over_limits`). The server refuses the repair if the page doesn't say the same, and still checks every other rule.
- **Swapping shifts:** a yes is saved with the shift they'd give up, and the server only changes the rota if that shift is dealt with too. If either shift is changed by hand, or whoever is out can come in after all, both yeses go (`forgetYeses()` in `src/server/repairs.ts`). Nobody is left owing a shift for nothing.
- **Empty shifts** only join a repair when a manager asks for that. Then they have a row in `wanted_shifts`, which goes if the manager stops looking or fills the shift by hand.
- **Finding cover again:** `wantCover()` also takes a shift with someone on it, but only if they're out or away then. They're marked as out for that shift in the open repair, because whatever marked them before may belong to one that's finished.
- **Dragging** is our own code on pointer events, in `src/components/rota/Carry.tsx`, with no library. The team list and the chart only mark what each part of them is. A finger also has to scroll the page, so it can only drag names, the handles of a shift that was tapped, and a shift it has held still for 0.3 seconds.
- **The rota chart** is the same page on every screen. CSS puts time across a wide one, and down a narrow one that shows a single day. A wide screen always fits the whole week, so a short shift puts its words on more lines. A very short one cuts them off, and shows them all on hover.
- **Times:** the page sends clock times, and Postgres turns them into moments in the team's time zone, so weeks with a clock change come out right. The time zone can't change once there are shifts or time away.
- **Size limit:** the data API returns at most 1,000 rows for each list, so a week can hold 1,000 shifts.
- **Creating a team** adds the team and its first manager together, in one transaction.
- **The log** also refuses `truncate`. It isn't linked to `teams`, so deleting a team leaves its log entries, which hold only IDs.
- **Removing staff:** empty their upcoming shifts, take them out of any open repair, clear the name, phone, email and link, and set `active` to false. Their events then hold only an ID.
- **Fairness count:** `cover_applied` events in the last 28 days, through the `recent_covers` view.

## 6. Server Actions and routes

Everything a manager does is a Server Action:

| File | Does |
|---|---|
| `src/lib/auth.ts` | Sign up, confirm an email, log in, log out and reset a password |
| `src/lib/team.ts` | Teams, skills, staff, staff links, managers and invites |
| `src/lib/rota.ts` | Shifts, copying a week, opening hours and time away |
| `src/lib/repairs.ts` | Mark someone as out or back in, look for someone for an empty shift, save or undo an answer, start again, change the rota |

Two of them read something for anyone who has a link, with no login. `getMyShifts()` in `src/lib/me.ts` is what a staff link opens. `openInvite()` in `src/lib/team.ts` gives the name of the team an invite is for. Joining still needs a login.

Every action and route validates its input with a schema, and finds the team from the login or link rather than the request. When one refuses, it returns a message to show, and routes add a code.

### The demo

`/demo` shows the same components as `/app`, so the two can't drift apart. They get their actions, links, clock and workers from `useApp()` in `src/components/app/App.tsx`:

- **`ServerApp`** gives them the Server Actions above.
- **`DemoApp`** gives them functions with the same names from `src/demo/store.ts`, which change a cafe kept in `localStorage`. Nothing is sent to a server.

How it works:
- **`src/demo/` does what our server does,** in TypeScript instead of SQL. `team.ts`, `rota.ts` and `repairs.ts` make each change, and `read.ts` gives the pages what the database would.
- **A rule or message that changes on the server has to change there too.** `tests/backend/demo.test.ts` makes the same random changes to both, and fails if either one says or shows anything different.
- **Anything both can share is in one place:** `src/rota/checks.ts` has the limits and refusals, `page.ts` what the rota page shows, and `mine.ts` what a staff link shows.
- **The cafe is made in the browser** by `freshCafe.ts`, at 6am on the Monday of the current week. If its shape changes, raise `SHAPE` in `store.ts`, and anyone with an older copy starts again.
- **If the browser won't keep anything,** the cafe lasts until the page is closed.
- **There are no network calls once it has loaded.** Every page is in `/demo/[[...page]]`, links only change the address, and the workers load with the page.

## 7. Security and privacy

- Managers confirm their email before their first login, with an 8-digit code we email them. Another code sets a new password, which logs out every device. A code works once, for 15 minutes, and three wrong tries use it up.
- **Emails hold a code, not a link,** because Amplify opens its own error page for a link that has expired, and has no setting for that.
- **Our server checks that an email is confirmed.** Amplify can only check it with links, so that setting is off. `startSession()` ends the session of anyone who hasn't typed their code, and `getManager()` treats them as logged out. They have no team either, so the database shows them nothing.
- The session is in an `HttpOnly` cookie. Every page and action that needs a manager calls `requireManager()`. Layouts don't count, because they aren't run again on each visit.
- Signing up, asking for a code and typing a wrong one give the same answer whether or not the email has an account.
- **Too many tries make an internet address wait.** Amplify has its own limit, but it sees our server as one address. `src/server/limits.ts` counts in our database instead:

  | What is counted, for each address | Limit | Wait |
  |---|---|---|
  | Wrong passwords for one email | 5 in 15 minutes | 15 minutes, for that email only |
  | Wrong passwords for any email | 30 in 15 minutes | 15 minutes, then an hour, then a day |
  | Sign-ups, confirmation emails and password resets | 20 a day | A day |

  - Nothing counts against the account itself, or anyone could lock a manager out.
  - A try is counted before the password is checked, so sending many at once doesn't help.
  - The address comes from `cloudfront-viewer-address`, which Amplify sets. **Never use `x-forwarded-for`:** we checked on the preview, and a visitor can put a made-up address at the front of it.
  - IPv6 addresses are grouped by their first four parts, because one home has a huge number of them.
  - On your own computer there is no such header, so nothing is limited there.
  - Someone with many addresses can still guess slowly, or use up Amplify's 100 emails a day. Stopping that needs the paid firewall.
- Staff links use 32 random bytes. Store only the hash.
- **A staff link is `/me#secret`, not `/me/secret`, and an invite for a manager is `/join#secret`.** Amplify's access log keeps the address of each page, but browsers never send the part after the `#`. The page sends it in the body of a request instead. Apps that fetch a page to preview a link don't get it either.
- `/me` and `/join` send `Referrer-Policy: same-origin`, so other sites never learn the address. `no-referrer` can make a browser hide where a form came from, and Next.js would then refuse it.
- Phone numbers go only to managers of that team.
- Never put names or phone numbers in application logs or the event log.
- Secrets go in with `aws amplifygen3 var set`. Never in git or `amplify.jsonc`.
- Staff links have no rate limit. They're far too long to guess, they can't change anything, and anything the wrong shape is refused before it reaches the database. Amplify's free firewall can't limit a flood of made-up links; that needs a paid plan.

## 8. Photo import: cancelled

See section 2 of `SPEC.md`.

## 9. Free plan limits

Checked in December 2026. Confirm them again before launch.

- 5 vCPU-hours of compute a month, including builds: solve in the browser and avoid pointless deploys.
- The backend sleeps after 5 minutes idle: `/demo` must not need it, and `/app` needs a loading state.
- The backend pauses after 7 days unused: open it weekly while judging runs.

## 10. Checked before building stage 2

Details and sources are in `docs/build-log.md`.

1. **Who is logged in:** our server asks Amplify Auth, using the session cookie. For reading, it swaps the cookie for a 15-minute pass, and row level security uses that to find the team.
2. **`btree_gist`:** allowed, and tested on the local database.
3. **Transactions:** `pg`, connected with `@aws-amplifygen3/db-js`, through `inTransaction()` in `src/server/db.ts`. The login is `amplify_admin`, which skips row level security.
4. **Bedrock:** not used, because stage 3 was cancelled.
5. **Limits:** 6 MB and 60 seconds for each request.

## 11. Tests

| Area | Test |
|---|---|
| Rules | Each rule: just inside, exactly on, and just past the limit |
| Solver | 500 random rotas against brute force, same input gives same output |
| Stress test | Each rating, a two-shift day, an overnight shift, the quick check against the solver |
| Weak spots on a saved rota | A week under way, the weeks on either side, someone who is out already, shifts that need several skills, each gap listed once, training against a full re-test |
| The demo | What the cafe has to show, in any week of the next two years. What each tip promises, and the numbers on the home page. Keeping changes, resetting, other tabs, a browser that won't keep anything. The same random changes made to it and to our server give the same answers |
| Worker pool | Progress reaches the total, cancel stops all work, messages from an old run are ignored |
| Time | A week containing a clock change, and an overnight shift |
| Rota | Gaps in opening hours, closing after midnight, each warning, copying a week, past weeks, time away, two managers saving at once |
| Changing the rota | What each drag, press and copy does, undoing it, a change from an out-of-date page |
| Database | Double booking refused, chain swap allowed, teams never mix, the log can't change, the data API shows managers only their own team and saves nothing |
| Login | Sign up, confirm, log in, log out, reset, a code that is wrong, old or used, signing up with someone else's email, bad input, a forged site address, the backend out of reach |
| Finding cover | Who is out and for how long, each answer, a second person out, an empty shift, a gap nobody can fill, an old version, a repeated request, two managers at once, a failure halfway, a repair across two weeks |
| Just asking one person | Agreed exceptions against brute force on 300 random rotas, every offer on 400 passes the server's check, the other rules still hold, a plain yes isn't enough |
| Swapping shifts | Against trying every pair on 400 random rotas, and agreed swaps against brute force. Both halves agreed, only one, one person changing their mind, either shift changed by hand |
| Browser | Mark someone as out, say no, say yes, swap shifts, see the rota change. Run the stress test, tap a weak spot, cancel a run, and see that the rota hasn't changed. Make a rota with a mouse, a finger and the keyboard. Resize and move a shift on a phone and a tablet. In the demo: every page and a whole repair with the network off, a refresh, a staff link, a second tab and a reset |

## 12. Rules for the coding agent

1. Build one stage at a time. Show a plan before each stage and wait for approval.
2. Use the `aws-amplify` skill for all Amplify work, and log it in `docs/build-log.md`.
3. Write the rule tests before the search code.
4. Do not add services, libraries or features that are not in these files without asking.
5. Never commit secrets, `.env` files or the AWS account ID.
6. Ask before production deploys, deletions or database resets.
7. Check login and team access inside every server route. Never rely on middleware alone.
8. Keep Next.js and React on the latest patched versions. Run `npm audit` before each deploy.
9. Every route needs tests for: not logged in, wrong team, and invalid input.
