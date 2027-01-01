-- Counts wrong passwords, and requests for emails, so that an address which keeps trying has to
-- wait. Used by src/server/limits.ts, which has the limits themselves.
create table public.tries (
  -- What is being counted, scrambled, so no email or internet address can be read from here.
  key bytea primary key,
  count int not null default 0,
  -- The count starts again after this.
  counts_until timestamptz not null default now(),
  -- Set when the limit is reached.
  blocked_until timestamptz,
  -- How many times that has happened, because some waits get longer.
  blocks int not null default 0,
  -- The row is deleted some time after this.
  forget_at timestamptz not null default now()
);
create index on public.tries (forget_at);

-- Only our server uses this, with its own login. No policies and no grants means nobody else can.
alter table public.tries enable row level security;
