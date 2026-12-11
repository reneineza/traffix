-- ===========================================================================
-- TRAFFIX · Migration 1 of 9 — 20261208100000_extensions_and_enums.sql
-- Extensions, schemas and enumerated types
-- ===========================================================================
-- Run order matters: this migration must execute before all others because it
-- declares the enum types referenced by later table definitions.
-- ===========================================================================

-- --- Extensions ------------------------------------------------------------
create extension if not exists "pgcrypto";      -- gen_random_uuid()
create extension if not exists "postgis";       -- geometry / geography types
create extension if not exists "pg_trgm";       -- fuzzy text search on names

-- ===========================================================================
-- ENUMERATED TYPES
-- ===========================================================================

-- --- Roles -----------------------------------------------------------------
-- Platform-wide role. Held on `profiles`; only `platform_admin` is elevated.
do $$ begin
  create type platform_role as enum ('platform_admin', 'member');
exception when duplicate_object then null; end $$;

-- Role held within an organisation.
do $$ begin
  create type org_role as enum (
    'org_admin',      -- manages the organisation, its members and projects
    'org_member'      -- belongs to the organisation; project access is granted per project
  );
exception when duplicate_object then null; end $$;

-- Role held within a single project. This is the primary authorisation axis.
do $$ begin
  create type project_role as enum (
    'project_manager',   -- full control of the project
    'engineer',          -- engineering tools, datasets, analyses
    'analyst',           -- datasets and analysis, no project configuration
    'surveyor',          -- assigned fieldwork tasks only
    'viewer'             -- read-only
  );
exception when duplicate_object then null; end $$;

-- --- Project ---------------------------------------------------------------
do $$ begin
  create type project_status as enum (
    'planning', 'active', 'fieldwork', 'analysis', 'reporting', 'completed', 'archived'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type study_type as enum (
    'transit_corridor_study',
    'passenger_demand_study',
    'traffic_volume_study',
    'origin_destination_study',
    'speed_delay_study',
    'accessibility_study',
    'intersection_study',
    'road_inventory_study',
    'multimodal_study',
    'other'
  );
exception when duplicate_object then null; end $$;

-- --- Transport network -----------------------------------------------------
do $$ begin
  create type route_direction as enum ('outbound', 'inbound', 'bidirectional', 'loop');
exception when duplicate_object then null; end $$;

do $$ begin
  create type stop_kind as enum (
    'bus_stop', 'terminal', 'interchange', 'survey_point', 'intersection', 'landmark'
  );
exception when duplicate_object then null; end $$;

-- An alignment is a specific physical path a route can follow. Keeping the
-- alignment separate from the route is what makes the "lower road vs upper
-- road (DBL)" comparison expressible in the data model.
do $$ begin
  create type alignment_kind as enum ('baseline', 'alternative', 'proposed', 'historical');
exception when duplicate_object then null; end $$;

-- --- Surveys ---------------------------------------------------------------
do $$ begin
  create type survey_type as enum (
    'boarding_alighting',        -- ride-check: boardings/alightings per stop
    'passenger_od',              -- passenger origin-destination interview
    'travel_behaviour',          -- stated preference / behaviour questionnaire
    'speed_delay',               -- floating-car / ride travel-time run
    'traffic_volume',            -- directional vehicle counts
    'classified_count',          -- vehicle counts broken down by class
    'turning_movement',          -- intersection turning movement counts
    'stop_observation',          -- stop/station inventory and condition
    'custom'
  );
exception when duplicate_object then null; end $$;

-- Field data types available to the survey instrument builder.
do $$ begin
  create type question_type as enum (
    'integer', 'decimal', 'text', 'long_text', 'boolean',
    'single_select', 'multi_select', 'time', 'date', 'datetime',
    'stop_reference', 'zone_reference', 'geopoint', 'duration_seconds', 'counter'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type survey_period as enum ('am_peak', 'midday', 'pm_peak', 'off_peak', 'evening', 'full_day', 'custom');
exception when duplicate_object then null; end $$;

do $$ begin
  create type task_status as enum ('assigned', 'in_progress', 'submitted', 'complete', 'cancelled');
exception when duplicate_object then null; end $$;

-- --- Observation lifecycle -------------------------------------------------
-- The distinction between raw / validated / corrected / rejected is a product
-- requirement: raw submissions are never silently altered.
do $$ begin
  create type observation_status as enum (
    'raw',         -- as submitted from the field, untouched
    'flagged',     -- a quality issue has been raised against it
    'corrected',   -- an authorised correction has been applied (original retained)
    'validated',   -- reviewed and accepted for use in analysis
    'rejected'     -- reviewed and excluded from analysis
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type issue_severity as enum ('info', 'warning', 'error');
exception when duplicate_object then null; end $$;

do $$ begin
  create type issue_status as enum ('open', 'acknowledged', 'resolved', 'dismissed');
exception when duplicate_object then null; end $$;

-- --- Analysis & reporting --------------------------------------------------
do $$ begin
  create type analysis_kind as enum (
    'boarding_alighting', 'passenger_load', 'od_matrix', 'speed_delay',
    'traffic_volume', 'accessibility', 'route_performance', 'scenario_comparison'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type run_status as enum ('queued', 'running', 'complete', 'failed');
exception when duplicate_object then null; end $$;

-- Confidence qualifier attached to every derived result. This is how Traffix
-- avoids presenting an incomplete calculation as a complete measurement.
do $$ begin
  create type result_confidence as enum (
    'measured',      -- derived entirely from validated observations
    'partial',       -- some required inputs were missing; scope is reduced
    'estimated',     -- depends on a stated assumption rather than observation
    'insufficient'   -- not enough data to report a defensible value
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type report_status as enum ('draft', 'generating', 'ready', 'failed', 'published');
exception when duplicate_object then null; end $$;

do $$ begin
  create type report_format as enum ('pdf', 'docx', 'xlsx', 'csv');
exception when duplicate_object then null; end $$;
