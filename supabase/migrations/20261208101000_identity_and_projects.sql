-- ===========================================================================
-- TRAFFIX · Migration 2 of 9 — 20261208101000_identity_and_projects.sql
-- Identity, organisations, projects, groups
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- profiles
-- One row per authenticated user, mirroring auth.users. Supabase's auth schema
-- is not directly joinable from application queries under RLS, so a mirrored
-- profile table is the standard pattern.
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  email          text not null,
  full_name      text,
  phone          text,
  job_title      text,
  platform_role  platform_role not null default 'member',
  avatar_url     text,
  -- Free-text identifier used by institutions (student number, staff number).
  external_ref   text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

comment on table public.profiles is
  'Application-visible user profile mirroring auth.users.';
comment on column public.profiles.external_ref is
  'Institution-assigned identifier (e.g. student registration number). Optional.';

create index if not exists profiles_email_idx on public.profiles (lower(email));
create index if not exists profiles_name_trgm_idx on public.profiles using gin (full_name gin_trgm_ops);

-- Keep profiles in step with auth.users automatically.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1))
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = coalesce(public.profiles.full_name, excluded.full_name);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- organisations
-- ---------------------------------------------------------------------------
create table if not exists public.organisations (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  slug         text not null unique,
  org_type     text,          -- 'university' | 'consultancy' | 'operator' | 'government' | ...
  country      text,
  city         text,
  website      text,
  logo_url     text,
  -- Reserved for Phase 6 commercial expansion. No billing logic is
  -- implemented; the column exists so plan gating can be added without a
  -- schema migration against live data.
  plan_tier    text not null default 'foundation',
  created_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

comment on column public.organisations.plan_tier is
  'Placeholder for future subscription tiers. Not enforced anywhere yet.';

create index if not exists organisations_slug_idx on public.organisations (slug);

-- ---------------------------------------------------------------------------
-- organisation_members
-- ---------------------------------------------------------------------------
create table if not exists public.organisation_members (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  role        org_role not null default 'org_member',
  invited_by  uuid references public.profiles(id) on delete set null,
  joined_at   timestamptz not null default now(),
  unique (org_id, user_id)
);

create index if not exists org_members_user_idx on public.organisation_members (user_id);
create index if not exists org_members_org_idx  on public.organisation_members (org_id);

-- ---------------------------------------------------------------------------
-- projects
-- Every transportation study is a project. This is the main tenancy boundary
-- below the organisation.
-- ---------------------------------------------------------------------------
create table if not exists public.projects (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organisations(id) on delete cascade,
  name               text not null,
  code               text,                  -- short human reference, e.g. 'TE80764-KN'
  description        text,
  client_name        text,                  -- client or commissioning institution
  objectives         text[] not null default '{}',
  study_type         study_type not null default 'other',
  status             project_status not null default 'planning',
  study_area_name    text,
  -- Study area boundary. SRID 4326 (WGS84) throughout Traffix.
  study_area         geometry(MultiPolygon, 4326),
  -- Map centring hint for the GIS workspace.
  centroid           geometry(Point, 4326),
  start_date         date,
  end_date           date,
  manager_id         uuid references public.profiles(id) on delete set null,
  -- Arbitrary structured metadata (academic module details, contract refs...).
  metadata           jsonb not null default '{}'::jsonb,
  -- Set when the project was instantiated from a template.
  template_key       text,
  archived_at        timestamptz,
  created_by         uuid references public.profiles(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint projects_date_order check (end_date is null or start_date is null or end_date >= start_date),
  unique (org_id, code)
);

comment on column public.projects.metadata is
  'Structured project metadata. For academic projects this holds module code, programme, academic year and semester.';

create index if not exists projects_org_idx     on public.projects (org_id);
create index if not exists projects_status_idx  on public.projects (status);
create index if not exists projects_manager_idx on public.projects (manager_id);
create index if not exists projects_area_gix    on public.projects using gist (study_area);
create index if not exists projects_name_trgm_idx on public.projects using gin (name gin_trgm_ops);

-- ---------------------------------------------------------------------------
-- project_members
-- Project-level role assignment. This table drives nearly every RLS policy.
-- ---------------------------------------------------------------------------
create table if not exists public.project_members (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  role        project_role not null default 'viewer',
  added_by    uuid references public.profiles(id) on delete set null,
  added_at    timestamptz not null default now(),
  unique (project_id, user_id)
);

create index if not exists project_members_user_idx    on public.project_members (user_id);
create index if not exists project_members_project_idx on public.project_members (project_id);
create index if not exists project_members_role_idx    on public.project_members (project_id, role);

-- ---------------------------------------------------------------------------
-- survey_groups
-- A named field team within a project. For the academic deployment these are
-- the five student groups; for a consultancy they would be enumeration teams.
-- ---------------------------------------------------------------------------
create table if not exists public.survey_groups (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects(id) on delete cascade,
  name            text not null,          -- 'G1'
  label           text,                   -- 'Group 1 — Route 102'
  description     text,
  -- Target headcount. Recorded separately from actual membership so the
  -- project manager can see under/over-staffed teams before invitations are
  -- accepted. For the academic project this is the group size from the brief.
  planned_size    integer check (planned_size is null or planned_size >= 0),
  leader_id       uuid references public.profiles(id) on delete set null,
  colour          text,                   -- map/chart colour for this team
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (project_id, name)
);

comment on column public.survey_groups.planned_size is
  'Intended team headcount from the study plan. Compared against actual group_members count to surface staffing gaps.';

create index if not exists survey_groups_project_idx on public.survey_groups (project_id);

-- ---------------------------------------------------------------------------
-- group_members
-- ---------------------------------------------------------------------------
create table if not exists public.group_members (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null references public.survey_groups(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  is_leader  boolean not null default false,
  added_at   timestamptz not null default now(),
  unique (group_id, user_id)
);

create index if not exists group_members_group_idx on public.group_members (group_id);
create index if not exists group_members_user_idx  on public.group_members (user_id);

-- ---------------------------------------------------------------------------
-- project_invitations
-- Pending invitations for people who do not yet have an account. Resolved on
-- first sign-in by matching the e-mail address.
-- ---------------------------------------------------------------------------
create table if not exists public.project_invitations (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects(id) on delete cascade,
  org_id        uuid not null references public.organisations(id) on delete cascade,
  email         text not null,
  role          project_role not null default 'surveyor',
  -- Group to place the invitee in on acceptance. Nullable: membership changes
  -- must not force a route reassignment.
  group_id      uuid references public.survey_groups(id) on delete set null,
  token         text not null unique default encode(gen_random_bytes(24), 'hex'),
  invited_by    uuid references public.profiles(id) on delete set null,
  expires_at    timestamptz not null default (now() + interval '30 days'),
  accepted_at   timestamptz,
  accepted_by   uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (project_id, email)
);

create index if not exists invitations_email_idx on public.project_invitations (lower(email)) where accepted_at is null;
create index if not exists invitations_token_idx on public.project_invitations (token);

-- ---------------------------------------------------------------------------
-- Shared `updated_at` trigger
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'organisations', 'projects', 'survey_groups'
  ]
  loop
    execute format(
      'drop trigger if exists touch_%1$s on public.%1$s;
       create trigger touch_%1$s before update on public.%1$s
       for each row execute function public.touch_updated_at();', t);
  end loop;
end $$;
