-- Everything the panel keeps. Money is whole rupees, areas whole square feet, room sizes inches.

create table projects (
  id             text primary key,
  slug           text not null unique,
  name           text not null,
  tagline        text not null default '',
  city           text not null default '',
  wordmark       text not null,
  address        text not null default '',
  nearby         jsonb not null default '[]',
  amenities      jsonb not null default '[]',
  phone          text not null default '',
  whatsapp       text not null default '',
  rera_no        text not null default '',
  rera_authority text not null default '',
  rera_url       text not null default '',
  demo           boolean not null default true,
  updated_at     timestamptz not null default now(),
  version        integer not null default 1
);

create table towers (
  project_id text not null references projects (id),
  id         text not null,
  name       text not null,
  position   integer not null,
  primary key (project_id, id)
);

create table unit_types (
  project_id  text not null references projects (id),
  id          text not null,
  name        text not null,
  beds        integer not null check (beds between 0 and 20),
  baths       integer not null check (baths between 0 and 20),
  carpet_area integer not null check (carpet_area > 0),
  rooms       jsonb not null default '{}',
  updated_at  timestamptz not null default now(),
  version     integer not null default 1,
  primary key (project_id, id)
);

create table units (
  project_id     text not null references projects (id),
  id             text not null,
  tower_id       text not null,
  floor_number   integer not null,
  slot_code      text not null,
  unit_type_id   text not null,
  status         text not null default 'available' check (status in ('available', 'hold', 'sold')),
  price          bigint not null check (price >= 0),
  parking_charge bigint not null default 0 check (parking_charge >= 0),
  other_charges  bigint not null default 0 check (other_charges >= 0),
  gst_percent    numeric(4, 2) not null default 0 check (gst_percent between 0 and 50),
  carpet_area    integer check (carpet_area > 0),
  balcony_area   integer check (balcony_area >= 0),
  built_up_area  integer check (built_up_area > 0),
  rooms          jsonb not null default '{}',
  parking_spaces integer check (parking_spaces between 0 and 20),
  furnishing     text,
  possession     date,
  status_note    text,
  notes          text,
  updated_at     timestamptz not null default now(),
  -- Goes up with every change: a save made from an older copy is refused, not written over.
  version        integer not null default 1,
  primary key (project_id, id),
  unique (project_id, tower_id, floor_number, slot_code),
  foreign key (project_id, tower_id) references towers (project_id, id),
  foreign key (project_id, unit_type_id) references unit_types (project_id, id)
);

create table users (
  id            uuid primary key default gen_random_uuid(),
  email         text not null unique check (email = lower(email)),
  name          text not null,
  role          text not null check (role in ('owner', 'manager', 'sales')),
  active        boolean not null default true,
  password_hash text,
  -- The code app: its secret, whether it has been confirmed, the last code used, and the spare codes.
  totp_secret   text,
  totp_on       boolean not null default false,
  totp_step     bigint not null default 0,
  spare_codes   jsonb not null default '[]',
  failed        integer not null default 0,
  locked_until  timestamptz,
  last_login    timestamptz,
  created_at    timestamptz not null default now()
);

-- Only a hash of each login or link is kept: reading this table lets nobody in.
create table sessions (
  token_hash   text primary key,
  user_id      uuid not null references users (id) on delete cascade,
  created_at   timestamptz not null default now(),
  last_seen    timestamptz not null default now(),
  expires_at   timestamptz not null,
  idle_minutes integer
);
create index sessions_user on sessions (user_id);

create table password_links (
  token_hash text primary key,
  user_id    uuid not null references users (id) on delete cascade,
  expires_at timestamptz not null
);

create table enquiries (
  id              bigint generated always as identity primary key,
  project_id      text not null references projects (id),
  created_at      timestamptz not null default now(),
  name            text,
  phone           text,
  -- The last ten digits: the same person asking again.
  phone_key       text,
  visit_day       date,
  visit_time      text,
  unit_id         text,
  page            text,
  stage           text not null default 'new' check (stage in ('new', 'called', 'visit', 'visited', 'negotiating', 'booked', 'lost')),
  assigned_to     uuid references users (id),
  follow_up       date,
  last_contact_at timestamptz,
  consent_text    text not null,
  consent_at      timestamptz not null,
  erased_at       timestamptz,
  version         integer not null default 1,
  foreign key (project_id, unit_id) references units (project_id, id)
);
create index enquiries_new on enquiries (project_id, created_at desc);
create index enquiries_phone on enquiries (phone_key);

create table enquiry_notes (
  id         bigint generated always as identity primary key,
  enquiry_id bigint not null references enquiries (id) on delete cascade,
  user_id    uuid references users (id),
  at         timestamptz not null default now(),
  kind       text not null check (kind in ('note', 'call')),
  body       text not null
);
create index notes_enquiry on enquiry_notes (enquiry_id);

-- Who changed what. Never a buyer's name or phone number: those can be erased, this can't.
create table activity (
  id         bigint generated always as identity primary key,
  project_id text not null,
  at         timestamptz not null default now(),
  user_id    uuid,
  user_name  text not null,
  action     text not null,
  kind       text not null,
  subject    text,
  before     jsonb,
  after      jsonb
);
create index activity_recent on activity (project_id, id desc);
create index activity_subject on activity (kind, subject);

create function activity_is_final() returns trigger language plpgsql as $$
begin
  raise exception 'The activity log cannot be changed';
end $$;
create trigger activity_final before update or delete or truncate on activity for each statement execute function activity_is_final();
