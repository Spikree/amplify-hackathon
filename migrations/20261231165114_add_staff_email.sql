-- Optional, like the phone number. Only managers of the team can read it.
alter table public.staff add column email text check (length(email) <= 254);
grant select (email) on public.staff to authenticated;
