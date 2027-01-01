-- The note in the migration before this one was wrong. Nobody has to have every skill: the people
-- on a shift need them between them. The table itself is right.
comment on table public.shift_extra_skills is
  'Any skills a shift needs besides its own skill_id. The people on the shift need them all between them, not each.';
