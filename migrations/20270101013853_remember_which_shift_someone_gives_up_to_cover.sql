-- Someone can agree to cover a shift if they come off one of their own. That yes is for both
-- together, so it never means they'd cover and keep their own shift too.
alter table public.responses
  add column gives_up_shift_id uuid,
  add check (gives_up_shift_id is null or (response = 'yes' and gives_up_shift_id <> shift_id)),
  -- If their own shift goes, so does what they agreed.
  add foreign key (team_id, gives_up_shift_id) references public.shifts(team_id, id) on delete cascade;
create index on public.responses (team_id, gives_up_shift_id);
