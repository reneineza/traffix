-- ===========================================================================
-- TRAFFIX · Migration 4 of 9 — 20261208103000_surveys_and_observations.sql
-- Survey instruments, assignments, fieldwork tasks, observations
-- ===========================================================================
-- Design note on observation storage
-- ---------------------------------------------------------------------------
-- `survey_observations` is the single submission envelope for every survey
-- type. It carries provenance (who, when, where, which task, which device) and
-- the lifecycle status. The type-specific numeric payload lives in typed child
-- tables (`boarding_alighting_observations`, `od_observations`, ...), because
-- engineering calculations need real numeric columns with constraints and
-- indexes, not JSON extraction.
--
-- Free-form answers for configurable/custom questions live in
-- `survey_observations.answers` (jsonb) keyed by question code. This keeps the
-- instrument builder genuinely configurable while retaining typed storage for
-- the analyses Traffix actually computes.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- survey_instruments
-- ---------------------------------------------------------------------------
create table if not exists public.survey_instruments (
  id                uuid primary key default gen_random_uuid(),
  project_id        uuid not null references public.projects(id) on delete cascade,
  title             text not null,
  description       text,
  instructions      text,                  -- shown to the surveyor before data entry
  survey_type       survey_type not null,
  version           integer not null default 1,
  is_published      boolean not null default false,
  -- Restrict the instrument to specific routes/stops. Empty array = all.
  applicable_route_ids uuid[] not null default '{}',
  applicable_stop_ids  uuid[] not null default '{}',
  applicable_periods   survey_period[] not null default '{}',
  -- Instrument-level validation settings, e.g. permitted count ranges.
  settings          jsonb not null default '{}'::jsonb,
  created_by        uuid references public.profiles(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

comment on table public.survey_instruments is
  'A configurable survey form. Questions are rows in survey_questions, never hardcoded in the application.';

create index if not exists instruments_project_idx on public.survey_instruments (project_id);
create index if not exists instruments_type_idx    on public.survey_instruments (project_id, survey_type);

-- ---------------------------------------------------------------------------
-- survey_questions
-- ---------------------------------------------------------------------------
create table if not exists public.survey_questions (
  id              uuid primary key default gen_random_uuid(),
  instrument_id   uuid not null references public.survey_instruments(id) on delete cascade,
  -- Stable machine key. Answers in `survey_observations.answers` are keyed by
  -- this, so renaming a label never orphans collected data.
  code            text not null,
  label           text not null,
  help_text       text,
  question_type   question_type not null,
  unit            text,                   -- 'passengers', 'seconds', 'm', 'km/h', ...
  is_required     boolean not null default false,
  display_order   integer not null default 0,
  -- Allowed values for select types: [{ value, label }, ...]
  options         jsonb not null default '[]'::jsonb,
  -- Validation rules honoured by both the client form and the server.
  -- Recognised keys: min, max, step, maxLength, pattern, integerOnly.
  validation      jsonb not null default '{}'::jsonb,
  -- Show this question only when another question has a given value:
  -- { "questionCode": "...", "equals": ... }
  visible_when    jsonb,
  -- Marks the question as feeding a typed column rather than `answers`.
  -- e.g. 'boarding_count' maps to boarding_alighting_observations.boardings
  maps_to         text,
  created_at      timestamptz not null default now(),
  unique (instrument_id, code)
);

comment on column public.survey_questions.maps_to is
  'When set, the answer is written to a typed observation column instead of the generic answers JSON. Null means the answer is stored in survey_observations.answers.';

create index if not exists questions_instrument_idx on public.survey_questions (instrument_id, display_order);

-- ---------------------------------------------------------------------------
-- survey_assignments
-- Which group/user is responsible for which instrument, route and period.
-- ---------------------------------------------------------------------------
create table if not exists public.survey_assignments (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references public.projects(id) on delete cascade,
  instrument_id  uuid not null references public.survey_instruments(id) on delete cascade,
  group_id       uuid references public.survey_groups(id) on delete cascade,
  route_id       uuid references public.routes(id) on delete set null,
  alignment_id   uuid references public.route_alignments(id) on delete set null,
  direction      route_direction,
  period         survey_period,
  -- Window during which the work must happen.
  scheduled_start timestamptz,
  scheduled_end   timestamptz,
  -- Expected number of completed observations, used for progress tracking.
  target_count   integer check (target_count is null or target_count >= 0),
  instructions   text,
  created_by     uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint assignment_has_owner check (group_id is not null)
);

create index if not exists assignments_project_idx on public.survey_assignments (project_id);
create index if not exists assignments_group_idx   on public.survey_assignments (group_id);
create index if not exists assignments_instr_idx   on public.survey_assignments (instrument_id);

-- ---------------------------------------------------------------------------
-- fieldwork_tasks
-- The unit of work a surveyor actually opens on their phone. Derived from an
-- assignment but addressed to one person, so progress is attributable.
-- ---------------------------------------------------------------------------
create table if not exists public.fieldwork_tasks (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects(id) on delete cascade,
  assignment_id   uuid references public.survey_assignments(id) on delete cascade,
  instrument_id   uuid not null references public.survey_instruments(id) on delete cascade,
  assignee_id     uuid references public.profiles(id) on delete set null,
  group_id        uuid references public.survey_groups(id) on delete set null,
  route_id        uuid references public.routes(id) on delete set null,
  alignment_id    uuid references public.route_alignments(id) on delete set null,
  stop_id         uuid references public.stops(id) on delete set null,
  segment_id      uuid references public.road_segments(id) on delete set null,
  direction       route_direction,
  period          survey_period,
  title           text not null,
  instructions    text,
  status          task_status not null default 'assigned',
  scheduled_date  date,
  scheduled_start timestamptz,
  scheduled_end   timestamptz,
  target_count    integer check (target_count is null or target_count >= 0),
  submitted_count integer not null default 0,
  started_at      timestamptz,
  completed_at    timestamptz,
  created_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

comment on column public.fieldwork_tasks.submitted_count is
  'Maintained by trigger from survey_observations. Counts submissions excluding rejected records.';

create index if not exists tasks_project_idx  on public.fieldwork_tasks (project_id);
create index if not exists tasks_assignee_idx on public.fieldwork_tasks (assignee_id, status);
create index if not exists tasks_group_idx    on public.fieldwork_tasks (group_id);
create index if not exists tasks_status_idx   on public.fieldwork_tasks (project_id, status);

-- ---------------------------------------------------------------------------
-- survey_observations  (submission envelope)
-- ---------------------------------------------------------------------------
create table if not exists public.survey_observations (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects(id) on delete cascade,
  instrument_id   uuid not null references public.survey_instruments(id) on delete restrict,
  task_id         uuid references public.fieldwork_tasks(id) on delete set null,
  survey_type     survey_type not null,

  -- --- Idempotency -------------------------------------------------------
  -- Generated on the device before the first submission attempt. The unique
  -- constraint is what makes retries from the offline queue safe: a replayed
  -- submission collides instead of creating a duplicate record.
  client_uuid     uuid not null,

  -- --- Provenance --------------------------------------------------------
  recorded_by     uuid references public.profiles(id) on delete set null,
  group_id        uuid references public.survey_groups(id) on delete set null,
  route_id        uuid references public.routes(id) on delete set null,
  alignment_id    uuid references public.route_alignments(id) on delete set null,
  stop_id         uuid references public.stops(id) on delete set null,
  segment_id      uuid references public.road_segments(id) on delete set null,
  direction       route_direction,
  period          survey_period,

  -- --- Timing ------------------------------------------------------------
  -- `observed_at` is when the measurement was taken in the field.
  -- `uploaded_at` is when the server received it. These differ for offline
  -- submissions and must never be conflated.
  observed_at     timestamptz not null,
  uploaded_at     timestamptz not null default now(),
  -- Local wall-clock date of observation, for period grouping without
  -- timezone ambiguity in reports.
  observed_date   date,
  observed_time   time,

  -- --- Device context ----------------------------------------------------
  device_id       text,
  app_version     text,
  -- GPS fix at the moment of recording, where the device provided one.
  captured_at_location geometry(Point, 4326),
  location_accuracy_m  numeric(8,2),
  collected_offline    boolean not null default false,

  -- --- Configurable answers ---------------------------------------------
  answers         jsonb not null default '{}'::jsonb,
  notes           text,

  -- --- Lifecycle ---------------------------------------------------------
  status          observation_status not null default 'raw',
  reviewed_by     uuid references public.profiles(id) on delete set null,
  reviewed_at     timestamptz,
  review_note     text,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  -- One row per device-generated id, per project.
  unique (project_id, client_uuid),
  constraint observed_not_future check (observed_at <= now() + interval '1 day')
);

comment on column public.survey_observations.client_uuid is
  'Device-generated identifier. Makes submission idempotent: the offline queue can retry indefinitely without creating duplicates.';
comment on column public.survey_observations.observed_at is
  'When the observation was made in the field. Distinct from uploaded_at.';
comment on column public.survey_observations.answers is
  'Answers to configurable questions, keyed by survey_questions.code. Typed measurements live in the child observation tables.';

create index if not exists obs_project_idx    on public.survey_observations (project_id);
create index if not exists obs_type_idx        on public.survey_observations (project_id, survey_type);
create index if not exists obs_status_idx      on public.survey_observations (project_id, status);
create index if not exists obs_route_idx       on public.survey_observations (route_id, direction);
create index if not exists obs_stop_idx        on public.survey_observations (stop_id);
create index if not exists obs_task_idx        on public.survey_observations (task_id);
create index if not exists obs_recorded_by_idx on public.survey_observations (recorded_by);
create index if not exists obs_observed_at_idx on public.survey_observations (project_id, observed_at desc);
create index if not exists obs_period_idx      on public.survey_observations (project_id, period);
create index if not exists obs_location_gix    on public.survey_observations using gist (captured_at_location);

-- Derive the local date/time parts once on write.
create or replace function public.sync_observation_time_parts()
returns trigger
language plpgsql
as $$
begin
  if new.observed_date is null then
    new.observed_date := (new.observed_at at time zone 'UTC')::date;
  end if;
  if new.observed_time is null then
    new.observed_time := (new.observed_at at time zone 'UTC')::time;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists obs_time_parts on public.survey_observations;
create trigger obs_time_parts
  before insert or update on public.survey_observations
  for each row execute function public.sync_observation_time_parts();

-- Keep fieldwork_tasks.submitted_count accurate.
create or replace function public.sync_task_submitted_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task uuid := coalesce(new.task_id, old.task_id);
begin
  if v_task is null then
    return coalesce(new, old);
  end if;

  update public.fieldwork_tasks t
     set submitted_count = (
           select count(*) from public.survey_observations o
            where o.task_id = v_task and o.status <> 'rejected'
         ),
         status = case
           -- Promote to in_progress on first submission, but never downgrade a
           -- task a manager has already marked complete.
           when t.status = 'assigned' then 'in_progress'::task_status
           else t.status
         end,
         started_at = coalesce(t.started_at, now()),
         updated_at = now()
   where t.id = v_task;

  return coalesce(new, old);
end;
$$;

drop trigger if exists task_count_sync on public.survey_observations;
create trigger task_count_sync
  after insert or update of status or delete on public.survey_observations
  for each row execute function public.sync_task_submitted_count();

-- ---------------------------------------------------------------------------
-- boarding_alighting_observations
-- One row per stop event on a ride-check, or per stop-period on a stop-based
-- count.
-- ---------------------------------------------------------------------------
create table if not exists public.boarding_alighting_observations (
  id                uuid primary key default gen_random_uuid(),
  observation_id    uuid not null unique references public.survey_observations(id) on delete cascade,
  project_id        uuid not null references public.projects(id) on delete cascade,
  route_id          uuid references public.routes(id) on delete set null,
  stop_id           uuid not null references public.stops(id) on delete restrict,
  direction         route_direction not null,
  stop_sequence     integer check (stop_sequence is null or stop_sequence > 0),
  boardings         integer not null check (boardings >= 0),
  alightings        integer not null check (alightings >= 0),
  -- Observed on-board load *after* the stop event, when the surveyor counted
  -- it directly. Null means it was not observed, in which case the load
  -- profile is computed cumulatively and flagged as dependent on the initial
  -- load assumption.
  observed_load     integer check (observed_load is null or observed_load >= 0),
  -- Load the vehicle arrived with. Only meaningful at the first stop of a run,
  -- where it establishes L(0) instead of assuming zero.
  arriving_load     integer check (arriving_load is null or arriving_load >= 0),
  vehicle_ref       text,          -- plate / fleet number, to group a single run
  run_ref           text,          -- identifies one vehicle run end-to-end
  arrival_time      time,
  departure_time    time,
  dwell_seconds     integer check (dwell_seconds is null or dwell_seconds >= 0),
  passengers_denied integer check (passengers_denied is null or passengers_denied >= 0),
  created_at        timestamptz not null default now()
);

comment on column public.boarding_alighting_observations.arriving_load is
  'On-board load as the vehicle arrived at this stop. Recorded at the first stop of a run to establish L(0) rather than assuming an empty vehicle.';
comment on column public.boarding_alighting_observations.run_ref is
  'Groups the stop events of a single vehicle run so a load profile can be built in sequence.';

create index if not exists ba_project_idx  on public.boarding_alighting_observations (project_id);
create index if not exists ba_route_idx    on public.boarding_alighting_observations (route_id, direction);
create index if not exists ba_stop_idx     on public.boarding_alighting_observations (stop_id);
create index if not exists ba_run_idx      on public.boarding_alighting_observations (project_id, run_ref, stop_sequence);

-- ---------------------------------------------------------------------------
-- od_observations
-- One row per interviewed passenger trip.
-- ---------------------------------------------------------------------------
create table if not exists public.od_observations (
  id                 uuid primary key default gen_random_uuid(),
  observation_id     uuid not null unique references public.survey_observations(id) on delete cascade,
  project_id         uuid not null references public.projects(id) on delete cascade,
  route_id           uuid references public.routes(id) on delete set null,
  -- Origin / destination may be coded as a stop, a zone, or free text, so an
  -- interview is never blocked by a missing reference.
  origin_stop_id     uuid references public.stops(id) on delete set null,
  destination_stop_id uuid references public.stops(id) on delete set null,
  origin_zone_id     uuid references public.zones(id) on delete set null,
  destination_zone_id uuid references public.zones(id) on delete set null,
  origin_label       text,
  destination_label  text,
  boarded_stop_id    uuid references public.stops(id) on delete set null,
  alighted_stop_id   uuid references public.stops(id) on delete set null,
  trip_purpose       text,
  -- Access/egress legs. Walking distance in metres as reported or measured.
  access_mode        text,
  egress_mode        text,
  access_walk_m      numeric(8,1) check (access_walk_m is null or access_walk_m >= 0),
  egress_walk_m      numeric(8,1) check (egress_walk_m is null or egress_walk_m >= 0),
  transfers          integer check (transfers is null or transfers >= 0),
  fare_paid          numeric(10,2) check (fare_paid is null or fare_paid >= 0),
  fare_currency      text default 'RWF',
  trip_frequency     text,          -- 'daily' | 'weekly' | ...
  -- Expansion weight for sample-to-population scaling. Defaults to 1 (the
-- observation represents itself only); a manager may set it when a sampling
-- plan with known rates is in force.
  weight             numeric(10,4) not null default 1 check (weight > 0),
  created_at         timestamptz not null default now()
);

comment on column public.od_observations.weight is
  'Expansion factor for sample scaling. Defaults to 1, meaning no expansion. OD totals state whether weighting was applied.';

create index if not exists od_project_idx on public.od_observations (project_id);
create index if not exists od_origin_idx  on public.od_observations (origin_stop_id);
create index if not exists od_dest_idx    on public.od_observations (destination_stop_id);
create index if not exists od_ozone_idx   on public.od_observations (origin_zone_id);
create index if not exists od_dzone_idx   on public.od_observations (destination_zone_id);

-- ---------------------------------------------------------------------------
-- speed_delay_observations
-- One row per segment traversal on a travel-time run.
-- ---------------------------------------------------------------------------
create table if not exists public.speed_delay_observations (
  id                uuid primary key default gen_random_uuid(),
  observation_id    uuid not null unique references public.survey_observations(id) on delete cascade,
  project_id        uuid not null references public.projects(id) on delete cascade,
  route_id          uuid references public.routes(id) on delete set null,
  alignment_id      uuid references public.route_alignments(id) on delete set null,
  segment_id        uuid references public.road_segments(id) on delete set null,
  from_stop_id      uuid references public.stops(id) on delete set null,
  to_stop_id        uuid references public.stops(id) on delete set null,
  direction         route_direction not null,
  run_ref           text,
  segment_sequence  integer check (segment_sequence is null or segment_sequence > 0),
  -- Measured quantities. `running_time_s` excludes stopped time;
  -- `travel_time_s` is the total including stops.
  travel_time_s     numeric(10,2) not null check (travel_time_s > 0),
  running_time_s    numeric(10,2) check (running_time_s is null or running_time_s >= 0),
  stopped_time_s    numeric(10,2) check (stopped_time_s is null or stopped_time_s >= 0),
  -- Distance actually travelled over the segment. Falls back to the segment
  -- or alignment geometry length when not recorded by odometer.
  distance_m        numeric(12,2) check (distance_m is null or distance_m > 0),
  distance_source   text,          -- 'odometer' | 'gps' | 'alignment_geometry' | 'segment_geometry'
  -- Count and cause of stops, for delay attribution.
  stop_count        integer check (stop_count is null or stop_count >= 0),
  signal_delay_s    numeric(10,2) check (signal_delay_s is null or signal_delay_s >= 0),
  congestion_delay_s numeric(10,2) check (congestion_delay_s is null or congestion_delay_s >= 0),
  boarding_delay_s  numeric(10,2) check (boarding_delay_s is null or boarding_delay_s >= 0),
  other_delay_s     numeric(10,2) check (other_delay_s is null or other_delay_s >= 0),
  delay_cause       text,
  start_time        time,
  end_time          time,
  created_at        timestamptz not null default now(),
  constraint running_within_travel check (
    running_time_s is null or stopped_time_s is null
    or running_time_s + stopped_time_s <= travel_time_s + 1  -- 1s rounding tolerance
  )
);

comment on column public.speed_delay_observations.distance_source is
  'How distance_m was obtained. Values derived from geometry rather than measured are reported as estimated.';

create index if not exists sd_project_idx on public.speed_delay_observations (project_id);
create index if not exists sd_route_idx   on public.speed_delay_observations (route_id, direction);
create index if not exists sd_segment_idx on public.speed_delay_observations (segment_id);
create index if not exists sd_run_idx     on public.speed_delay_observations (project_id, run_ref, segment_sequence);

-- ---------------------------------------------------------------------------
-- traffic_volume_observations
-- One row per counting interval per direction. Vehicle classes are stored as
-- jsonb because the classification scheme is configurable per project.
-- ---------------------------------------------------------------------------
create table if not exists public.traffic_volume_observations (
  id                uuid primary key default gen_random_uuid(),
  observation_id    uuid not null unique references public.survey_observations(id) on delete cascade,
  project_id        uuid not null references public.projects(id) on delete cascade,
  segment_id        uuid references public.road_segments(id) on delete set null,
  stop_id           uuid references public.stops(id) on delete set null,
  direction         route_direction,
  -- Counting interval. `interval_minutes` is needed to convert a count into an
  -- hourly flow rate.
  interval_start    timestamptz not null,
  interval_minutes  integer not null check (interval_minutes > 0),
  -- { "car": 120, "minibus": 45, "bus": 12, "motorcycle": 230, ... }
  class_counts      jsonb not null default '{}'::jsonb,
  total_vehicles    integer not null check (total_vehicles >= 0),
  -- Turning movements for intersection counts:
  -- { "approach": "north", "left": 12, "through": 80, "right": 25, "uturn": 1 }
  turning_movements jsonb,
  approach_name     text,
  weather           text,
  created_at        timestamptz not null default now()
);

comment on column public.traffic_volume_observations.class_counts is
  'Counts keyed by vehicle class. The class list is configured per project rather than fixed by the platform.';

create index if not exists tv_project_idx  on public.traffic_volume_observations (project_id);
create index if not exists tv_segment_idx  on public.traffic_volume_observations (segment_id);
create index if not exists tv_interval_idx on public.traffic_volume_observations (project_id, interval_start);

-- ---------------------------------------------------------------------------
-- observation_corrections
-- Append-only correction log. A correction records the before and after value
-- of one field. The raw submission row is updated only after the original
-- value has been captured here, so the original is always recoverable.
-- ---------------------------------------------------------------------------
create table if not exists public.observation_corrections (
  id              uuid primary key default gen_random_uuid(),
  observation_id  uuid not null references public.survey_observations(id) on delete cascade,
  project_id      uuid not null references public.projects(id) on delete cascade,
  -- 'boarding_alighting_observations.boardings', 'answers.passenger_gender', ...
  field_path      text not null,
  previous_value  jsonb,
  new_value       jsonb,
  reason          text not null,
  corrected_by    uuid references public.profiles(id) on delete set null,
  corrected_at    timestamptz not null default now()
);

comment on table public.observation_corrections is
  'Append-only audit of every change made to a submitted observation. Never updated or deleted.';

create index if not exists corrections_obs_idx     on public.observation_corrections (observation_id);
create index if not exists corrections_project_idx on public.observation_corrections (project_id, corrected_at desc);

-- ---------------------------------------------------------------------------
-- survey_validation_issues
-- Quality issues raised against an observation, by the automatic checks or by
-- a reviewer.
-- ---------------------------------------------------------------------------
create table if not exists public.survey_validation_issues (
  id              uuid primary key default gen_random_uuid(),
  observation_id  uuid references public.survey_observations(id) on delete cascade,
  project_id      uuid not null references public.projects(id) on delete cascade,
  task_id         uuid references public.fieldwork_tasks(id) on delete cascade,
  -- Stable machine code, e.g. 'NEGATIVE_COUNT', 'LOAD_INCONSISTENT',
  -- 'MISSING_REQUIRED', 'DUPLICATE_SUSPECTED', 'COORDS_OUT_OF_AREA'.
  rule_code       text not null,
  severity        issue_severity not null default 'warning',
  status          issue_status not null default 'open',
  field_path      text,
  message         text not null,
  details         jsonb not null default '{}'::jsonb,
  -- Null when raised by the automatic checker.
  raised_by       uuid references public.profiles(id) on delete set null,
  raised_at       timestamptz not null default now(),
  resolved_by     uuid references public.profiles(id) on delete set null,
  resolved_at     timestamptz,
  resolution_note text
);

create index if not exists issues_obs_idx     on public.survey_validation_issues (observation_id);
create index if not exists issues_project_idx on public.survey_validation_issues (project_id, status, severity);
create index if not exists issues_rule_idx    on public.survey_validation_issues (project_id, rule_code);

-- Prevent the same automatic rule being raised twice for one field.
create unique index if not exists issues_unique_auto
  on public.survey_validation_issues (observation_id, rule_code, coalesce(field_path, ''))
  where raised_by is null;

-- ---------------------------------------------------------------------------
-- Shared updated_at triggers
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'survey_instruments', 'survey_assignments', 'fieldwork_tasks'
  ]
  loop
    execute format(
      'drop trigger if exists touch_%1$s on public.%1$s;
       create trigger touch_%1$s before update on public.%1$s
       for each row execute function public.touch_updated_at();', t);
  end loop;
end $$;
