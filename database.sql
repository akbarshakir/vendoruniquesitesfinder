-- Unique Sites Finder | Dedicated schema objects
-- Run in the SQL Editor of Supabase project: doqlqkpezgqwjquzngxa
-- These names are isolated and do not alter existing application tables.

create extension if not exists pgcrypto;

create table if not exists public.usf_settings (
  id smallint primary key default 1 check (id = 1),
  master_sheet_url text,
  master_spreadsheet_id text,
  master_last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
insert into public.usf_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.usf_master_sites (
  id uuid primary key default gen_random_uuid(),
  normalized_domain text not null unique,
  website text not null,
  source_tab text,
  source_row integer,
  source_data jsonb not null default '{}'::jsonb,
  imported_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.usf_vendors (
  id uuid primary key default gen_random_uuid(),
  vendor_name text not null,
  spreadsheet_url text not null,
  spreadsheet_id text not null unique,
  is_active boolean not null default true,
  last_scanned_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.usf_vendor_sites (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.usf_vendors(id) on delete cascade,
  normalized_domain text not null,
  website text not null,
  source_tabs text[] not null default '{}',
  source_row integer,
  source_data jsonb not null default '{}'::jsonb,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (vendor_id, normalized_domain)
);

create table if not exists public.usf_scan_history (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid references public.usf_vendors(id) on delete set null,
  scan_type text not null check (scan_type in ('master','vendor')),
  status text not null default 'pending' check (status in ('pending','running','completed','failed')),
  tabs_scanned integer not null default 0,
  rows_read integer not null default 0,
  domains_found integer not null default 0,
  unique_found integer not null default 0,
  existing_found integer not null default 0,
  error_message text,
  started_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists usf_master_domain_idx on public.usf_master_sites(normalized_domain);
create index if not exists usf_vendor_sites_domain_idx on public.usf_vendor_sites(normalized_domain);
create index if not exists usf_vendor_sites_vendor_idx on public.usf_vendor_sites(vendor_id);
create index if not exists usf_history_started_idx on public.usf_scan_history(started_at desc);

alter table public.usf_settings enable row level security;
alter table public.usf_master_sites enable row level security;
alter table public.usf_vendors enable row level security;
alter table public.usf_vendor_sites enable row level security;
alter table public.usf_scan_history enable row level security;

-- No anon/authenticated table policies are intentionally created.
-- The Edge Function uses the service-role key server-side after JWT authentication.
