create table if not exists app_kv (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

create table if not exists unlock_codes (
  id text primary key,
  code text not null unique,
  label text not null default '',
  max_uses integer,
  use_count integer not null default 0,
  disabled boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists unlock_attempts (
  id text primary key,
  ip text not null,
  created_at timestamptz not null default now()
);

create index if not exists unlock_attempts_ip_idx on unlock_attempts (ip, created_at desc);

create table if not exists scan_events (
  id text primary key,
  actor text not null,
  created_at timestamptz not null default now()
);

create index if not exists scan_events_actor_idx on scan_events (actor, created_at desc);

create table if not exists catalog_cache (
  author_key text primary key,
  payload jsonb not null,
  fetched_at timestamptz not null default now()
);
