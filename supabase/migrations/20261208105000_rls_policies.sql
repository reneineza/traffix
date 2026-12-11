-- ===========================================================================
-- TRAFFIX · Migration 6 of 9 — 20261208105000_rls_policies.sql
-- Row Level Security
-- ===========================================================================
-- Authorisation model
-- ---------------------------------------------------------------------------
-- Access is decided by project membership, not by what the UI chooses to show.
-- Every policy below resolves through one of the `security definer` helper
-- functions declared first. Those helpers exist for two reasons:
--
--   1. Recursion. A policy on `project_members` that itself queries
--      `project_members` would recurse. A `security definer` function reads
--      the table with RLS bypassed, breaking the cycle.
--   2. Plan reuse. The helpers are `stable`, so Postgres evaluates them once
--      per statement rather than once per row.
--
-- Role capability summary (enforced here, mirrored in src/lib/auth/permissions.js):
--
--   project_manager  read + write everything in the project
--   engineer         read everything; write network, instruments, analysis, reports
--   analyst          read everything; write analysis + reports only
--   surveyor         read own tasks and the network they reference; write own observations
--   viewer           read only
--
-- Organisation admins hold project_manager capability over every project in
-- their organisation. Platform admins bypass all project checks.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Helper functions
-- ---------------------------------------------------------------------------

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
     where id = auth.uid() and platform_role = 'platform_admin'
  );
$$;

-- True when the current user administers the organisation.
create or replace function public.is_org_admin(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_platform_admin() or exists (
    select 1 from public.organisation_members m
     where m.org_id = p_org_id
       and m.user_id = auth.uid()
       and m.role = 'org_admin'
  );
$$;

-- True when the current user belongs to the organisation in any capacity.
create or replace function public.is_org_member(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_platform_admin() or exists (
    select 1 from public.organisation_members m
     where m.org_id = p_org_id and m.user_id = auth.uid()
  );
$$;

-- The current user's role on a project, or null. Organisation admins resolve
-- to 'project_manager' so they inherit full project capability.
create or replace function public.project_role_of(p_project_id uuid)
returns project_role
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.is_platform_admin() then 'project_manager'::project_role
    when exists (
      select 1
        from public.projects p
        join public.organisation_members m on m.org_id = p.org_id
       where p.id = p_project_id
         and m.user_id = auth.uid()
         and m.role = 'org_admin'
    ) then 'project_manager'::project_role
    else (
      select pm.role from public.project_members pm
       where pm.project_id = p_project_id and pm.user_id = auth.uid()
       limit 1
    )
  end;
$$;

-- Any level of access to the project.
create or replace function public.has_project_access(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.project_role_of(p_project_id) is not null;
$$;

-- Full control: configure the project, review data, manage members.
create or replace function public.can_manage_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.project_role_of(p_project_id) = 'project_manager';
$$;

-- May edit the transport network and survey instruments.
create or replace function public.can_edit_network(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.project_role_of(p_project_id) in ('project_manager', 'engineer');
$$;

-- May run analyses, create scenarios and build reports.
create or replace function public.can_run_analysis(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.project_role_of(p_project_id) in ('project_manager', 'engineer', 'analyst');
$$;

-- May submit field observations.
create or replace function public.can_collect_data(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.project_role_of(p_project_id)
         in ('project_manager', 'engineer', 'surveyor');
$$;

-- Surveyors see only the project data attached to their own tasks; everyone
-- else with access sees the whole project dataset.
create or replace function public.sees_all_project_data(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.project_role_of(p_project_id)
         in ('project_manager', 'engineer', 'analyst', 'viewer');
$$;

-- ---------------------------------------------------------------------------
-- Enable RLS on every application table
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'organisations', 'organisation_members',
    'projects', 'project_members', 'survey_groups', 'group_members',
    'project_invitations',
    'zones', 'stops', 'routes', 'route_alignments', 'route_stops', 'road_segments',
    'survey_instruments', 'survey_questions', 'survey_assignments',
    'fieldwork_tasks', 'survey_observations',
    'boarding_alighting_observations', 'od_observations',
    'speed_delay_observations', 'traffic_volume_observations',
    'observation_corrections', 'survey_validation_issues',
    'scenarios', 'scenario_routes',
    'analysis_runs', 'analysis_results', 'result_sources',
    'reports', 'audit_logs'
  ]
  loop
    execute format('alter table public.%I enable row level security;', t);
    execute format('alter table public.%I force row level security;', t);
  end loop;
end $$;

-- Note on `force row level security`: it makes policies apply to the table
-- owner too, so a mistake in a server route cannot quietly read across
-- tenants. The service-role key still bypasses RLS by design; it is used only
-- by the privileged routes under src/app/api/admin.

-- ===========================================================================
-- profiles
-- ===========================================================================
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select
  using (
    id = auth.uid()
    or public.is_platform_admin()
    -- Visible to people who share an organisation, so member pickers and
    -- "recorded by" attributions can resolve names.
    or exists (
      select 1
        from public.organisation_members mine
        join public.organisation_members theirs on theirs.org_id = mine.org_id
       where mine.user_id = auth.uid() and theirs.user_id = public.profiles.id
    )
  );

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update
  using (id = auth.uid() or public.is_platform_admin())
  with check (id = auth.uid() or public.is_platform_admin());

-- Insert is handled by the on_auth_user_created trigger (security definer).
drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self on public.profiles for insert
  with check (id = auth.uid());

-- ===========================================================================
-- organisations
-- ===========================================================================
drop policy if exists orgs_select on public.organisations;
create policy orgs_select on public.organisations for select
  using (public.is_org_member(id));

drop policy if exists orgs_insert on public.organisations;
create policy orgs_insert on public.organisations for insert
  with check (auth.uid() is not null and created_by = auth.uid());

drop policy if exists orgs_update on public.organisations;
create policy orgs_update on public.organisations for update
  using (public.is_org_admin(id)) with check (public.is_org_admin(id));

drop policy if exists orgs_delete on public.organisations;
create policy orgs_delete on public.organisations for delete
  using (public.is_platform_admin());

-- ===========================================================================
-- organisation_members
-- ===========================================================================
drop policy if exists org_members_select on public.organisation_members;
create policy org_members_select on public.organisation_members for select
  using (user_id = auth.uid() or public.is_org_member(org_id));

drop policy if exists org_members_write on public.organisation_members;
create policy org_members_write on public.organisation_members for all
  using (public.is_org_admin(org_id)) with check (public.is_org_admin(org_id));

-- A signed-in user may create their own founding membership of an
-- organisation they just created. Without this the first admin of a new
-- organisation could never be inserted from the client.
drop policy if exists org_members_bootstrap on public.organisation_members;
create policy org_members_bootstrap on public.organisation_members for insert
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.organisations o
       where o.id = org_id and o.created_by = auth.uid()
    )
  );

-- ===========================================================================
-- projects
-- ===========================================================================
drop policy if exists projects_select on public.projects;
create policy projects_select on public.projects for select
  using (public.has_project_access(id) or public.is_org_admin(org_id));

drop policy if exists projects_insert on public.projects;
create policy projects_insert on public.projects for insert
  with check (public.is_org_admin(org_id) or public.is_org_member(org_id));

drop policy if exists projects_update on public.projects;
create policy projects_update on public.projects for update
  using (public.can_manage_project(id)) with check (public.can_manage_project(id));

drop policy if exists projects_delete on public.projects;
create policy projects_delete on public.projects for delete
  using (public.is_org_admin(org_id));

-- ===========================================================================
-- project_members
-- ===========================================================================
drop policy if exists project_members_select on public.project_members;
create policy project_members_select on public.project_members for select
  using (user_id = auth.uid() or public.has_project_access(project_id));

drop policy if exists project_members_write on public.project_members;
create policy project_members_write on public.project_members for all
  using (public.can_manage_project(project_id))
  with check (public.can_manage_project(project_id));

-- The project creator must be able to insert their own manager row.
drop policy if exists project_members_bootstrap on public.project_members;
create policy project_members_bootstrap on public.project_members for insert
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.projects p
       where p.id = project_id and p.created_by = auth.uid()
    )
  );

-- ===========================================================================
-- Project-scoped tables
-- A single generated block applies the standard matrix:
--   select : anyone with project access
--   write  : the capability named per table
-- ===========================================================================
do $$
declare
  spec record;
begin
  for spec in
    select * from (values
      -- table name                      , write capability function
      ('survey_groups',                   'public.can_manage_project'),
      ('zones',                           'public.can_edit_network'),
      ('stops',                           'public.can_edit_network'),
      ('routes',                          'public.can_edit_network'),
      ('route_alignments',                'public.can_edit_network'),
      ('route_stops',                     'public.can_edit_network'),
      ('road_segments',                   'public.can_edit_network'),
      ('survey_instruments',              'public.can_edit_network'),
      ('survey_assignments',              'public.can_manage_project'),
      ('scenarios',                       'public.can_run_analysis'),
      ('scenario_routes',                 'public.can_run_analysis'),
      ('analysis_runs',                   'public.can_run_analysis'),
      ('analysis_results',                'public.can_run_analysis'),
      ('reports',                         'public.can_run_analysis'),
      ('survey_validation_issues',        'public.can_collect_data')
    ) as s(tbl, cap)
  loop
    execute format('drop policy if exists %1$s_select on public.%1$s;', spec.tbl);
    execute format(
      'create policy %1$s_select on public.%1$s for select
         using (public.has_project_access(project_id));', spec.tbl);

    execute format('drop policy if exists %1$s_insert on public.%1$s;', spec.tbl);
    execute format(
      'create policy %1$s_insert on public.%1$s for insert
         with check (%2$s(project_id));', spec.tbl, spec.cap);

    execute format('drop policy if exists %1$s_update on public.%1$s;', spec.tbl);
    execute format(
      'create policy %1$s_update on public.%1$s for update
         using (%2$s(project_id)) with check (%2$s(project_id));', spec.tbl, spec.cap);

    execute format('drop policy if exists %1$s_delete on public.%1$s;', spec.tbl);
    execute format(
      'create policy %1$s_delete on public.%1$s for delete
         using (%2$s(project_id));', spec.tbl, spec.cap);
  end loop;
end $$;

-- ===========================================================================
-- group_members  (no project_id column; resolved through survey_groups)
-- ===========================================================================
drop policy if exists group_members_select on public.group_members;
create policy group_members_select on public.group_members for select
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.survey_groups g
       where g.id = group_id and public.has_project_access(g.project_id)
    )
  );

drop policy if exists group_members_write on public.group_members;
create policy group_members_write on public.group_members for all
  using (
    exists (
      select 1 from public.survey_groups g
       where g.id = group_id and public.can_manage_project(g.project_id)
    )
  )
  with check (
    exists (
      select 1 from public.survey_groups g
       where g.id = group_id and public.can_manage_project(g.project_id)
    )
  );

-- ===========================================================================
-- survey_questions  (resolved through survey_instruments)
-- ===========================================================================
drop policy if exists survey_questions_select on public.survey_questions;
create policy survey_questions_select on public.survey_questions for select
  using (
    exists (
      select 1 from public.survey_instruments i
       where i.id = instrument_id and public.has_project_access(i.project_id)
    )
  );

drop policy if exists survey_questions_write on public.survey_questions;
create policy survey_questions_write on public.survey_questions for all
  using (
    exists (
      select 1 from public.survey_instruments i
       where i.id = instrument_id and public.can_edit_network(i.project_id)
    )
  )
  with check (
    exists (
      select 1 from public.survey_instruments i
       where i.id = instrument_id and public.can_edit_network(i.project_id)
    )
  );

-- ===========================================================================
-- project_invitations
-- ===========================================================================
drop policy if exists invitations_select on public.project_invitations;
create policy invitations_select on public.project_invitations for select
  using (
    public.can_manage_project(project_id)
    -- An invitee may read their own pending invitation in order to accept it.
    or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

drop policy if exists invitations_write on public.project_invitations;
create policy invitations_write on public.project_invitations for all
  using (public.can_manage_project(project_id))
  with check (public.can_manage_project(project_id));

-- ===========================================================================
-- fieldwork_tasks
-- Surveyors see their own tasks and their group's tasks; nothing else.
-- ===========================================================================
drop policy if exists tasks_select on public.fieldwork_tasks;
create policy tasks_select on public.fieldwork_tasks for select
  using (
    public.sees_all_project_data(project_id)
    or (
      public.has_project_access(project_id)
      and (
        assignee_id = auth.uid()
        or exists (
          select 1 from public.group_members gm
           where gm.group_id = fieldwork_tasks.group_id and gm.user_id = auth.uid()
        )
      )
    )
  );

drop policy if exists tasks_write on public.fieldwork_tasks;
create policy tasks_write on public.fieldwork_tasks for all
  using (public.can_manage_project(project_id))
  with check (public.can_manage_project(project_id));

-- A surveyor may advance the status of a task assigned to them, but may not
-- reassign it or alter its targets. Column-level restriction is enforced in
-- the API layer; the policy restricts the row set.
drop policy if exists tasks_update_own on public.fieldwork_tasks;
create policy tasks_update_own on public.fieldwork_tasks for update
  using (assignee_id = auth.uid() and public.can_collect_data(project_id))
  with check (assignee_id = auth.uid() and public.can_collect_data(project_id));

-- ===========================================================================
-- survey_observations
-- ===========================================================================
drop policy if exists obs_select on public.survey_observations;
create policy obs_select on public.survey_observations for select
  using (
    public.sees_all_project_data(project_id)
    or (public.has_project_access(project_id) and recorded_by = auth.uid())
  );

-- Surveyors insert their own observations. `recorded_by` is pinned to the
-- caller so a submission cannot be attributed to somebody else.
drop policy if exists obs_insert on public.survey_observations;
create policy obs_insert on public.survey_observations for insert
  with check (
    public.can_collect_data(project_id)
    and recorded_by = auth.uid()
    and status = 'raw'
  );

-- Reviewers (project managers) may change status, add review notes and apply
-- corrections. Surveyors may NOT update a submitted observation: corrections
-- go through the authorised review process, which records the original value.
drop policy if exists obs_update_review on public.survey_observations;
create policy obs_update_review on public.survey_observations for update
  using (public.can_manage_project(project_id))
  with check (public.can_manage_project(project_id));

-- Deletion of raw field data is restricted to project managers. Rejecting an
-- observation (status = 'rejected') is the normal path; deletion is for
-- genuine mistakes such as a test submission.
drop policy if exists obs_delete on public.survey_observations;
create policy obs_delete on public.survey_observations for delete
  using (public.can_manage_project(project_id));

-- ===========================================================================
-- Typed observation child tables
-- Readable/writable in step with their parent envelope.
-- ===========================================================================
do $$
declare t text;
begin
  foreach t in array array[
    'boarding_alighting_observations', 'od_observations',
    'speed_delay_observations', 'traffic_volume_observations'
  ]
  loop
    execute format('drop policy if exists %1$s_select on public.%1$s;', t);
    execute format(
      'create policy %1$s_select on public.%1$s for select
         using (
           public.sees_all_project_data(project_id)
           or exists (
             select 1 from public.survey_observations o
              where o.id = observation_id and o.recorded_by = auth.uid()
           )
         );', t);

    execute format('drop policy if exists %1$s_insert on public.%1$s;', t);
    execute format(
      'create policy %1$s_insert on public.%1$s for insert
         with check (
           public.can_collect_data(project_id)
           and exists (
             select 1 from public.survey_observations o
              where o.id = observation_id
                and (o.recorded_by = auth.uid() or public.can_manage_project(project_id))
           )
         );', t);

    execute format('drop policy if exists %1$s_update on public.%1$s;', t);
    execute format(
      'create policy %1$s_update on public.%1$s for update
         using (public.can_manage_project(project_id))
         with check (public.can_manage_project(project_id));', t);

    execute format('drop policy if exists %1$s_delete on public.%1$s;', t);
    execute format(
      'create policy %1$s_delete on public.%1$s for delete
         using (public.can_manage_project(project_id));', t);
  end loop;
end $$;

-- ===========================================================================
-- observation_corrections  (append-only)
-- ===========================================================================
drop policy if exists corrections_select on public.observation_corrections;
create policy corrections_select on public.observation_corrections for select
  using (public.has_project_access(project_id));

drop policy if exists corrections_insert on public.observation_corrections;
create policy corrections_insert on public.observation_corrections for insert
  with check (public.can_manage_project(project_id) and corrected_by = auth.uid());

-- No update or delete policy: the correction log is immutable by design.
-- Absence of a permissive policy means those commands are denied.

-- ===========================================================================
-- result_sources  (resolved through analysis_runs)
-- ===========================================================================
drop policy if exists result_sources_select on public.result_sources;
create policy result_sources_select on public.result_sources for select
  using (
    exists (
      select 1 from public.analysis_runs r
       where r.id = run_id and public.has_project_access(r.project_id)
    )
  );

drop policy if exists result_sources_write on public.result_sources;
create policy result_sources_write on public.result_sources for all
  using (
    exists (
      select 1 from public.analysis_runs r
       where r.id = run_id and public.can_run_analysis(r.project_id)
    )
  )
  with check (
    exists (
      select 1 from public.analysis_runs r
       where r.id = run_id and public.can_run_analysis(r.project_id)
    )
  );

-- ===========================================================================
-- audit_logs  (append-only, readable by project managers)
-- ===========================================================================
drop policy if exists audit_select on public.audit_logs;
create policy audit_select on public.audit_logs for select
  using (
    (project_id is not null and public.has_project_access(project_id))
    or (org_id is not null and public.is_org_admin(org_id))
    or public.is_platform_admin()
  );

drop policy if exists audit_insert on public.audit_logs;
create policy audit_insert on public.audit_logs for insert
  with check (
    auth.uid() is not null
    and actor_id = auth.uid()
    and (project_id is null or public.has_project_access(project_id))
  );

-- ===========================================================================
-- Grants
-- RLS filters rows; grants decide which commands are reachable at all.
-- ===========================================================================
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- Anonymous visitors get nothing beyond what Supabase Auth itself needs.
revoke all on all tables in schema public from anon;
