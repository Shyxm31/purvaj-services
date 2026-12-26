-- =============================================================================
-- Purvaj Website + Multi-Site Leads & Labour CRM
-- Complete Production PostgreSQL / Supabase Schema (100% Free Tier Ready)
-- Paste into Supabase Dashboard -> SQL Editor -> Run
-- =============================================================================

create extension if not exists pgcrypto;

-- 1. Workspaces (Owner tenant isolation)
create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- 2. Connected Websites (Purvaj + any other website you own)
create table if not exists public.sites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  domain text,
  site_key text not null unique,
  accent_color text not null default '#9E6327',
  allowed_origins text[] not null default array['*'],
  webhook_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 3. Client Leads
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  site_id uuid not null references public.sites(id) on delete cascade,
  reference_id text not null,
  full_name text not null,
  phone text not null,
  email text,
  city_area text,
  service_needed text,
  preferred_date date,
  estimated_range text,
  quoted_amount numeric(12,2),
  message text,
  source_page text,
  custom_fields jsonb not null default '{}'::jsonb,
  status text not null default 'new' check (status in ('new', 'contacted', 'site_visit', 'quoted', 'won', 'lost')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  follow_up_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_leads_workspace_created on public.leads (workspace_id, created_at desc);
create index if not exists idx_leads_site_status on public.leads (site_id, status);

-- 4. Call / Site Visit Notes
create table if not exists public.lead_notes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  author_name text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_lead_notes_lead on public.lead_notes (lead_id, created_at desc);

-- 5. Labour Roster (Regular Workers)
create table if not exists public.workers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  full_name text not null,
  phone text,
  role text not null default 'Painter',
  default_shift text not null default 'day' check (default_shift in ('day', 'night', 'both')),
  default_daily_wage numeric(10,2) not null default 0 check (default_daily_wage >= 0),
  photo_data text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_workers_workspace on public.workers (workspace_id, full_name);

-- 6. Daily Labour Logs (Wages, Work Site, Day/Night Shift, Attendance, Advances)
create table if not exists public.labour_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  worker_id uuid references public.workers(id) on delete set null,
  worker_name text not null,
  role text not null default 'Painter',
  work_site text not null,
  work_date date not null default current_date,
  shift text not null default 'day' check (shift in ('day', 'night', 'both')),
  attendance text not null default 'present' check (attendance in ('present', 'half_day', 'absent')),
  daily_wage numeric(10,2) not null default 0 check (daily_wage >= 0),
  overtime_pay numeric(10,2) not null default 0 check (overtime_pay >= 0),
  advance_paid numeric(10,2) not null default 0 check (advance_paid >= 0),
  wage_payable numeric(10,2) not null default 0 check (wage_payable >= 0),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'partial', 'paid')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_labour_workspace_date on public.labour_logs (workspace_id, work_date desc, created_at desc);

-- =============================================================================
-- Server-Side Triggers (Automatic Wage Calculation & updated_at)
-- =============================================================================
create or replace function public.compute_labour_wage_payable()
returns trigger
language plpgsql
as $$
declare
  v_mult numeric;
begin
  v_mult := case new.attendance
    when 'present' then 1.0
    when 'half_day' then 0.5
    else 0.0
  end;
  new.wage_payable := round((coalesce(new.daily_wage, 0) * v_mult) + coalesce(new.overtime_pay, 0), 2);
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_compute_labour_wage on public.labour_logs;
create trigger trg_compute_labour_wage
  before insert or update on public.labour_logs
  for each row execute function public.compute_labour_wage_payable();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_leads_updated_at on public.leads;
create trigger trg_leads_updated_at
  before update on public.leads
  for each row execute function public.touch_updated_at();

-- =============================================================================
-- Row Level Security (Strict Owner Isolation!)
-- =============================================================================
alter table public.workspaces enable row level security;
alter table public.sites enable row level security;
alter table public.leads enable row level security;
alter table public.lead_notes enable row level security;
alter table public.workers enable row level security;
alter table public.labour_logs enable row level security;

drop policy if exists "Owners manage own workspaces" on public.workspaces;
create policy "Owners manage own workspaces"
  on public.workspaces for all
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists "Owners manage own sites" on public.sites;
create policy "Owners manage own sites"
  on public.sites for all
  using (workspace_id in (select id from public.workspaces where owner_id = auth.uid()))
  with check (workspace_id in (select id from public.workspaces where owner_id = auth.uid()));

drop policy if exists "Owners manage own leads" on public.leads;
create policy "Owners manage own leads"
  on public.leads for all
  using (workspace_id in (select id from public.workspaces where owner_id = auth.uid()))
  with check (workspace_id in (select id from public.workspaces where owner_id = auth.uid()));

drop policy if exists "Owners manage own lead notes" on public.lead_notes;
create policy "Owners manage own lead notes"
  on public.lead_notes for all
  using (workspace_id in (select id from public.workspaces where owner_id = auth.uid()))
  with check (workspace_id in (select id from public.workspaces where owner_id = auth.uid()));

drop policy if exists "Owners manage own workers" on public.workers;
create policy "Owners manage own workers"
  on public.workers for all
  using (workspace_id in (select id from public.workspaces where owner_id = auth.uid()))
  with check (workspace_id in (select id from public.workspaces where owner_id = auth.uid()));

drop policy if exists "Owners manage own labour logs" on public.labour_logs;
create policy "Owners manage own labour logs"
  on public.labour_logs for all
  using (workspace_id in (select id from public.workspaces where owner_id = auth.uid()))
  with check (workspace_id in (select id from public.workspaces where owner_id = auth.uid()));

-- Explicit table grants for signed-in owner role (required on newer Supabase defaults).
-- Public visitors (anon) receive NO direct table access — only submit_public_lead().
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table
  public.workspaces,
  public.sites,
  public.leads,
  public.lead_notes,
  public.workers,
  public.labour_logs
to authenticated;

-- =============================================================================
-- Safe Owner Bootstrap RPC (Creates Workspace + Default Purvaj Site once)
-- =============================================================================
create or replace function public.bootstrap_owner_workspace(
  p_workspace_name text default 'Purvaj Services'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_ws record;
  v_site_exists boolean;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select id, name into v_ws
  from public.workspaces
  where owner_id = v_uid
  limit 1;

  if not found then
    insert into public.workspaces (name, owner_id)
    values (coalesce(nullif(trim(p_workspace_name), ''), 'Purvaj Services'), v_uid)
    returning id, name into v_ws;
  end if;

  select exists(
    select 1 from public.sites where workspace_id = v_ws.id
  ) into v_site_exists;

  if not v_site_exists then
    insert into public.sites (workspace_id, name, domain, site_key, accent_color, allowed_origins, is_active)
    values (
      v_ws.id,
      'Purvaj Painting & Polishing Services',
      'purvajservices.com',
      case
        when exists(select 1 from public.sites where site_key = 'purvaj-services-live')
          then 'site-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)
        else 'purvaj-services-live'
      end,
      '#9E6327',
      array['*'],
      true
    );
  end if;

  return jsonb_build_object('id', v_ws.id, 'name', v_ws.name);
end;
$$;

revoke all on function public.bootstrap_owner_workspace(text) from public, anon;
grant execute on function public.bootstrap_owner_workspace(text) to authenticated;

-- =============================================================================
-- Safe Public Lead Intake RPC (Write-only! Visitors can NEVER read leads!)
-- =============================================================================
create or replace function public.submit_public_lead(
  p_site_key text,
  p_full_name text,
  p_phone text,
  p_email text default null,
  p_city_area text default null,
  p_service_needed text default null,
  p_preferred_date date default null,
  p_estimated_range text default null,
  p_message text default null,
  p_source_page text default null,
  p_custom_fields jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_site record;
  v_ref text;
  v_lead_id uuid;
  v_phone text;
  v_prefix text;
begin
  select id, workspace_id, name into v_site
  from public.sites
  where site_key = trim(coalesce(p_site_key, '')) and is_active = true
  limit 1;

  if not found then
    raise exception 'Unknown or paused website key';
  end if;

  if length(trim(coalesce(p_full_name, ''))) < 2 then
    raise exception 'Valid full name is required';
  end if;

  v_phone := regexp_replace(coalesce(p_phone, ''), '[^\d+]', '', 'g');
  if length(regexp_replace(v_phone, '\D', '', 'g')) < 7 then
    raise exception 'Valid phone number is required';
  end if;

  v_prefix := coalesce(nullif(upper(left(regexp_replace(v_site.name, '[^A-Za-z]', '', 'g'), 3)), ''), 'LD');
  v_ref := v_prefix || '-' || (100000 + floor(random() * 899999)::int);

  insert into public.leads (
    workspace_id, site_id, reference_id, full_name, phone, email,
    city_area, service_needed, preferred_date, estimated_range,
    message, source_page, custom_fields
  ) values (
    v_site.workspace_id, v_site.id, v_ref,
    left(trim(p_full_name), 100),
    left(v_phone, 20),
    nullif(left(trim(coalesce(p_email, '')), 160), ''),
    nullif(left(trim(coalesce(p_city_area, '')), 120), ''),
    nullif(left(trim(coalesce(p_service_needed, '')), 120), ''),
    p_preferred_date,
    nullif(left(trim(coalesce(p_estimated_range, '')), 80), ''),
    nullif(left(trim(coalesce(p_message, '')), 2000), ''),
    nullif(left(trim(coalesce(p_source_page, '')), 260), ''),
    coalesce(p_custom_fields, '{}'::jsonb)
  ) returning id into v_lead_id;

  return jsonb_build_object('ok', true, 'id', v_lead_id, 'reference_id', v_ref);
end;
$$;

grant execute on function public.submit_public_lead(
  text, text, text, text, text, text, date, text, text, text, jsonb
) to anon, authenticated;
