-- Non-destructive migration for HXSN Command Center (Clients, Projects, Schedules, Owner Settings)

-- 1. Extend project_inquiries safely for read tracking, test-data exclusion, and conversions
alter table public.project_inquiries
  add column if not exists is_read boolean not null default false,
  add column if not exists is_test boolean not null default false,
  add column if not exists converted_client_id uuid,
  add column if not exists converted_project_id uuid;

create index if not exists project_inquiries_is_test_created_idx
  on public.project_inquiries (is_test, created_at desc);

-- 2. Confirmed Clients table
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  client_code text unique not null,
  full_name text not null,
  email text not null,
  phone text,
  company text,
  country text,
  associated_services text[] not null default '{}',
  status text not null default 'active' check (status in ('active', 'inactive', 'archived')),
  private_notes text,
  source_inquiry_id uuid references public.project_inquiries(id) on delete set null,
  last_contact_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists clients_source_inquiry_uidx
  on public.clients (source_inquiry_id)
  where source_inquiry_id is not null;

create unique index if not exists clients_active_email_uidx
  on public.clients (lower(email))
  where status <> 'archived';

create index if not exists clients_status_created_idx
  on public.clients (status, created_at desc);

-- 3. Client Projects table
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  project_code text unique not null,
  name text not null,
  client_id uuid references public.clients(id) on delete set null,
  source_inquiry_id uuid references public.project_inquiries(id) on delete set null,
  service_category text not null default 'Web Development',
  description text,
  start_date date,
  deadline date,
  agreed_budget numeric(12, 2),
  currency text not null default 'USD',
  progress integer not null default 0 check (progress >= 0 and progress <= 100),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'in_review', 'on_hold', 'completed', 'cancelled', 'archived')),
  deliverables text,
  private_notes text,
  relevant_files jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists projects_source_inquiry_uidx
  on public.projects (source_inquiry_id)
  where source_inquiry_id is not null;

create index if not exists projects_status_deadline_idx
  on public.projects (status, deadline);

create index if not exists projects_client_idx
  on public.projects (client_id);

-- 4. Calendar / Schedule table
create table if not exists public.admin_schedules (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  event_type text not null default 'meeting' check (event_type in ('meeting', 'follow_up', 'deadline', 'reminder')),
  scheduled_at timestamptz not null,
  client_id uuid references public.clients(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  inquiry_id uuid references public.project_inquiries(id) on delete set null,
  notes text,
  status text not null default 'scheduled' check (status in ('scheduled', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists admin_schedules_time_idx
  on public.admin_schedules (status, scheduled_at asc);

-- 5. Owner Profile & Availability Settings table
create table if not exists public.owner_settings (
  id text primary key default 'default',
  display_name text not null default 'Muhammad Hasnain',
  brand_name text not null default 'HXSN Digital Technologies',
  title text not null default 'Digital Marketer & Web Developer',
  bio text,
  location text not null default 'Pakistan',
  avatar_url text not null default '/images/hasnain-photo-640.webp',
  contact_email text not null default 'muhammadhasnayn007@gmail.com',
  contact_phone text,
  social_links jsonb not null default '{}'::jsonb,
  availability_status text not null default 'available' check (availability_status in ('available', 'limited', 'booked', 'unavailable')),
  updated_at timestamptz not null default now()
);

-- 6. Strict Row Level Security (service_role / server-side admin only; no public read/write)
alter table public.clients enable row level security;
alter table public.projects enable row level security;
alter table public.admin_schedules enable row level security;
alter table public.owner_settings enable row level security;

drop policy if exists "Service role full access on clients" on public.clients;
create policy "Service role full access on clients" on public.clients
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');

drop policy if exists "Service role full access on projects" on public.projects;
create policy "Service role full access on projects" on public.projects
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');

drop policy if exists "Service role full access on admin_schedules" on public.admin_schedules;
create policy "Service role full access on admin_schedules" on public.admin_schedules
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');

drop policy if exists "Service role full access on owner_settings" on public.owner_settings;
create policy "Service role full access on owner_settings" on public.owner_settings
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
