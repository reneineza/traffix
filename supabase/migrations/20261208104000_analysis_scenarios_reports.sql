-- ===========================================================================
-- TRAFFIX · Migration 5 of 9 — 20261208104000_analysis_scenarios_reports.sql
-- Scenarios, analysis runs, results, reports, audit log
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- scenarios
-- A scenario is a named configuration of the network to be evaluated:
-- the existing service, a rerouting proposal, a revised stop set.
-- ---------------------------------------------------------------------------
create table if not exists public.scenarios (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects(id) on delete cascade,
  name          text not null,
  code          text,
  description   text,
  -- Exactly one scenario per project should be the baseline against which the
  -- others are compared.
  is_baseline   boolean not null default false,
  -- Operational and behavioural assumptions this scenario depends on. Every
  -- entry is surfaced in the comparison UI and in generated reports so that a
  -- reader can see what the numbers rest on. Shape:
  -- { "walking_speed_kmh": 4.8, "transfer_penalty_min": 5, "source": "..." }
  assumptions   jsonb not null default '{}'::jsonb,
  status        text not null default 'draft',   -- 'draft' | 'evaluated' | 'archived'
  created_by    uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (project_id, name)
);

comment on column public.scenarios.assumptions is
  'Named assumptions the scenario depends on, with their source. Reported alongside every scenario metric; results that rely on an assumption are labelled estimated, not measured.';

create index if not exists scenarios_project_idx on public.scenarios (project_id);
create unique index if not exists scenarios_one_baseline
  on public.scenarios (project_id) where is_baseline;

-- ---------------------------------------------------------------------------
-- scenario_routes
-- Which route/alignment combination each scenario uses, plus any stops that
-- the scenario adds or removes.
-- ---------------------------------------------------------------------------
create table if not exists public.scenario_routes (
  id            uuid primary key default gen_random_uuid(),
  scenario_id   uuid not null references public.scenarios(id) on delete cascade,
  project_id    uuid not null references public.projects(id) on delete cascade,
  route_id      uuid not null references public.routes(id) on delete cascade,
  alignment_id  uuid references public.route_alignments(id) on delete set null,
  -- Stops served in this scenario. Empty array means "use the route's default
  -- stop sequence for the chosen alignment".
  served_stop_ids uuid[] not null default '{}',
  -- Stops that exist on the baseline but are not served here. Retained
  -- explicitly so walking-penalty analysis can quantify what access is lost.
  dropped_stop_ids uuid[] not null default '{}',
  headway_minutes numeric(6,2) check (headway_minutes is null or headway_minutes > 0),
  notes         text,
  created_at    timestamptz not null default now(),
  unique (scenario_id, route_id)
);

create index if not exists scenario_routes_scenario_idx on public.scenario_routes (scenario_id);
create index if not exists scenario_routes_route_idx    on public.scenario_routes (route_id);

-- ---------------------------------------------------------------------------
-- analysis_runs
-- One execution of an engineering calculation. Stores the exact inputs and
-- filters used, so any result can be reproduced and traced to its sources.
-- ---------------------------------------------------------------------------
create table if not exists public.analysis_runs (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects(id) on delete cascade,
  kind            analysis_kind not null,
  scenario_id     uuid references public.scenarios(id) on delete set null,
  label           text,
  -- The filter set applied to the observation pool:
  -- { routeIds, directions, periods, dateFrom, dateTo, statuses }
  parameters      jsonb not null default '{}'::jsonb,
  -- Assumptions actually used by this run, resolved at execution time.
  assumptions     jsonb not null default '{}'::jsonb,
  -- Identifier of the calculation module + version that produced the result,
  -- e.g. 'passenger_load@1.0.0'. Lets old results be interpreted correctly
  -- after a methodology change.
  method_ref      text not null,
  status          run_status not null default 'complete',
  confidence      result_confidence not null default 'measured',
  -- Counts of the observation pool used, for the traceability panel.
  observation_count   integer not null default 0,
  excluded_count      integer not null default 0,
  -- Narrative limitations detected during the run (missing initial load,
  -- absent vehicle capacity, unweighted sample...).
  limitations     text[] not null default '{}',
  error_message   text,
  run_by          uuid references public.profiles(id) on delete set null,
  started_at      timestamptz not null default now(),
  completed_at    timestamptz
);

comment on column public.analysis_runs.method_ref is
  'Calculation module identifier and version. Required for reproducibility: a stored result must be interpretable against the method that produced it.';
comment on column public.analysis_runs.limitations is
  'Machine-detected caveats. Rendered with the result so an incomplete calculation is never presented as a complete measurement.';

create index if not exists runs_project_idx  on public.analysis_runs (project_id, kind, started_at desc);
create index if not exists runs_scenario_idx on public.analysis_runs (scenario_id);

-- ---------------------------------------------------------------------------
-- analysis_results
-- Result rows produced by a run. Kept generic (dimension keys + metric value)
-- so new analyses do not require new tables, while remaining queryable.
-- ---------------------------------------------------------------------------
create table if not exists public.analysis_results (
  id            uuid primary key default gen_random_uuid(),
  run_id        uuid not null references public.analysis_runs(id) on delete cascade,
  project_id    uuid not null references public.projects(id) on delete cascade,
  -- Dimensions: whichever apply to this metric.
  route_id      uuid references public.routes(id) on delete set null,
  stop_id       uuid references public.stops(id) on delete set null,
  segment_id    uuid references public.road_segments(id) on delete set null,
  zone_id       uuid references public.zones(id) on delete set null,
  scenario_id   uuid references public.scenarios(id) on delete set null,
  direction     route_direction,
  period        survey_period,
  sequence      integer,
  -- Metric identity and value.
  metric_code   text not null,          -- 'total_boardings', 'load_after_stop', ...
  metric_value  numeric(18,4),
  metric_unit   text,                   -- 'passengers', 'km/h', 's', 'm', '%'
  -- Sample size behind this single metric value.
  sample_size   integer,
  confidence    result_confidence not null default 'measured',
  -- Any extra structure the metric needs (matrix cells, class breakdowns).
  detail        jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);

create index if not exists results_run_idx     on public.analysis_results (run_id);
create index if not exists results_metric_idx  on public.analysis_results (project_id, metric_code);
create index if not exists results_route_idx    on public.analysis_results (route_id, direction);
create index if not exists results_stop_idx     on public.analysis_results (stop_id);
create index if not exists results_scenario_idx on public.analysis_results (scenario_id, metric_code);

-- ---------------------------------------------------------------------------
-- result_sources
-- Explicit link from a derived result back to the observations that produced
-- it. This is what makes "every derived result is traceable to its source
-- observations" true in the data rather than only in documentation.
-- ---------------------------------------------------------------------------
create table if not exists public.result_sources (
  run_id         uuid not null references public.analysis_runs(id) on delete cascade,
  observation_id uuid not null references public.survey_observations(id) on delete cascade,
  primary key (run_id, observation_id)
);

create index if not exists result_sources_obs_idx on public.result_sources (observation_id);

-- ---------------------------------------------------------------------------
-- reports
-- ---------------------------------------------------------------------------
create table if not exists public.reports (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects(id) on delete cascade,
  title         text not null,
  subtitle      text,
  audience      text,                   -- e.g. 'Ecofleet senior management'
  template_key  text,                   -- 'technical_research_report' | 'fieldwork_progress' | ...
  -- Ordered section configuration:
  -- [{ key, title, include, source: { kind, runId? }, body? }, ...]
  sections      jsonb not null default '[]'::jsonb,
  status        report_status not null default 'draft',
  -- Runs whose results are embedded, for traceability.
  run_ids       uuid[] not null default '{}',
  -- Supabase Storage object path of the last generated file.
  file_path     text,
  file_format   report_format,
  generated_at  timestamptz,
  generated_by  uuid references public.profiles(id) on delete set null,
  error_message text,
  created_by    uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists reports_project_idx on public.reports (project_id, created_at desc);

-- ---------------------------------------------------------------------------
-- audit_logs
-- Append-only record of consequential actions.
-- ---------------------------------------------------------------------------
create table if not exists public.audit_logs (
  id          bigserial primary key,
  project_id  uuid references public.projects(id) on delete cascade,
  org_id      uuid references public.organisations(id) on delete cascade,
  actor_id    uuid references public.profiles(id) on delete set null,
  action      text not null,            -- 'observation.validated', 'project.member_added', ...
  entity_type text not null,
  entity_id   uuid,
  summary     text,
  detail      jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);

create index if not exists audit_project_idx on public.audit_logs (project_id, occurred_at desc);
create index if not exists audit_actor_idx   on public.audit_logs (actor_id, occurred_at desc);
create index if not exists audit_entity_idx  on public.audit_logs (entity_type, entity_id);

-- ---------------------------------------------------------------------------
-- Shared updated_at triggers
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['scenarios', 'reports']
  loop
    execute format(
      'drop trigger if exists touch_%1$s on public.%1$s;
       create trigger touch_%1$s before update on public.%1$s
       for each row execute function public.touch_updated_at();', t);
  end loop;
end $$;
