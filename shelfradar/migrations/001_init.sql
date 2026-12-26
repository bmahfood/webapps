create table if not exists shelves (
  user_id text primary key,
  language text not null default 'en',
  last_checked_at timestamptz,
  next_check_at timestamptz,
  last_check_new_count integer not null default 0,
  last_check_status text,
  radar_status text not null default 'idle',
  radar_progress jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists authors (
  id text primary key,
  user_id text not null,
  name text not null,
  active boolean not null default true,
  last_checked_at timestamptz,
  added_at timestamptz not null default now(),
  unique (user_id, name)
);

create index if not exists authors_user_id_idx on authors (user_id);

create table if not exists read_books (
  id text primary key,
  user_id text not null,
  title text not null,
  normalized_title text not null,
  author text not null,
  source text,
  isbn text,
  date_added timestamptz not null default now()
);

create index if not exists read_books_user_id_idx on read_books (user_id);

create table if not exists catalog_books (
  user_id text not null,
  work_key text not null,
  title text not null,
  author text not null,
  authors jsonb not null default '[]'::jsonb,
  published_date text,
  published_year integer,
  language text,
  isbn text,
  cover_urls jsonb not null default '[]'::jsonb,
  description text,
  sources jsonb not null default '[]'::jsonb,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  discovered_in_check_id text,
  primary key (user_id, work_key)
);

create table if not exists book_flags (
  user_id text not null,
  work_key text not null,
  wishlist boolean not null default false,
  dismissed boolean not null default false,
  primary key (user_id, work_key)
);

create table if not exists radar_checks (
  id text primary key,
  user_id text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  trigger text not null,
  new_count integer not null default 0,
  scanned_authors integer not null default 0,
  status text not null default 'running'
);

create index if not exists radar_checks_user_id_idx on radar_checks (user_id, started_at desc);

create table if not exists radar_new_books (
  check_id text not null,
  user_id text not null,
  work_key text not null,
  primary key (check_id, work_key)
);
