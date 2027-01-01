-- Someone can agree to cover even if it's over their weekly hours or leaves them less rest than
-- usual. The manager has to choose that, so it's kept with the yes. They keep their own shifts.
alter table public.responses
  add column over_limits boolean not null default false,
  add check (not over_limits or (response = 'yes' and gives_up_shift_id is null));
