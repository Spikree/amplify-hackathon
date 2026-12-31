-- The most anyone on the team should work in a week, Monday to Sunday.
-- New staff start with this. Each person's own limit is staff.max_week_minutes.
-- 2880 minutes is 48 hours.
alter table public.teams
  add column max_week_minutes int not null default 2880
  check (max_week_minutes between 0 and 10080);
