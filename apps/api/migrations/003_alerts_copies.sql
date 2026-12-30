-- Enquiries also come by phone and at the sales office, written in by the team.
alter table enquiries add column source text not null default 'site' check (source in ('site', 'walkin', 'call', 'broker', 'referral', 'other'));

-- Where alerts go: one row for each browser on which someone turned them on.
create table devices (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references users (id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
create index devices_user on devices (user_id);

-- What the server made for itself once, such as the pair of keys that alerts are signed with.
create table own_keys (
  name  text primary key,
  value jsonb not null
);

-- Everything as it stood on a day: gzipped JSON. A copy made just before putting one back says so.
create table copies (
  id         bigint generated always as identity primary key,
  project_id text not null references projects (id),
  at         timestamptz not null,
  day        date not null,
  why        text not null check (why in ('daily', 'before')),
  homes      integer not null,
  enquiries  integer not null,
  body       bytea not null
);
create unique index copies_daily on copies (project_id, day) where why = 'daily';
create index copies_recent on copies (project_id, at desc);
