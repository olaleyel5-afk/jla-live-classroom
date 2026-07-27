-- JLA Live Classroom — Supabase schema
-- Run this once in your Supabase project's SQL Editor before first use.

create table if not exists kv_store (
  key text primary key,
  value text not null,
  shared boolean not null default true,
  updated_at timestamptz not null default now()
);

create index if not exists kv_store_prefix_idx on kv_store (key text_pattern_ops);

-- Row Level Security: this app has no real user accounts on the database side
-- (staff logins are handled inside the app itself via passcodes stored as rows
-- in this same table), so we allow the anon key full read/write access here —
-- the same trust model the original Claude-artifact version used. Do not put
-- highly sensitive data in this table.
alter table kv_store enable row level security;

create policy "Allow anon read" on kv_store
  for select using (true);

create policy "Allow anon insert" on kv_store
  for insert with check (true);

create policy "Allow anon update" on kv_store
  for update using (true);

create policy "Allow anon delete" on kv_store
  for delete using (true);
