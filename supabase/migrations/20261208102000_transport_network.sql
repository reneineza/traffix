-- ===========================================================================
-- TRAFFIX · Migration 3 of 9 — 20261208102000_transport_network.sql
-- Transport network: zones, stops, routes, alignments, road segments
-- ===========================================================================
-- All geometry uses SRID 4326 (WGS84 lon/lat). Distances are computed by
-- casting to `geography`, which returns metres — never raw degrees.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- zones
-- Geographic analysis zones. Used for zone-based origin-destination coding and
-- for accessibility comparisons. A zone may be an administrative unit, a
-- neighbourhood, or an ad-hoc study zone drawn by the engineer.
-- ---------------------------------------------------------------------------
create table if not exists public.zones (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects(id) on delete cascade,
  code          text not null,                 -- short code used in OD matrices
  name          text not null,
  zone_level    text,                          -- 'district' | 'sector' | 'cell' | 'neighbourhood' | 'custom'
  boundary      geometry(MultiPolygon, 4326),
  centroid      geometry(Point, 4326),
  -- Population is optional and only used where a trustworthy source exists.
  -- `population_source` must be recorded for any population-based accessibility
  -- figure to be reported.
  population        integer check (population is null or population >= 0),
  population_source text,
  population_year   integer,
  metadata      jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (project_id, code)
);

comment on column public.zones.population_source is
  'Citation for the population figure. Accessibility analysis refuses to report population coverage when this is null.';

create index if not exists zones_project_idx  on public.zones (project_id);
create index if not exists zones_boundary_gix on public.zones using gist (boundary);
create index if not exists zones_centroid_gix on public.zones using gist (centroid);

-- ---------------------------------------------------------------------------
-- stops
-- Stops, terminals, interchanges and survey points. Stops belong to a project
-- and may be shared by several routes via `route_stops`.
-- ---------------------------------------------------------------------------
create table if not exists public.stops (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects(id) on delete cascade,
  code          text not null,
  name          text not null,
  kind          stop_kind not null default 'bus_stop',
  location      geometry(Point, 4326) not null,
  zone_id       uuid references public.zones(id) on delete set null,
  -- Which road the stop physically sits on. For the Kanogo-Nyabugogo study
  -- this distinguishes lower-road stops from upper-road (DBL) stops, which is
  -- the core of the accessibility comparison.
  road_name     text,
  corridor_side text,                          -- e.g. 'lower_road' | 'upper_road_dbl'
  -- Physical inventory, captured by stop observation surveys.
  has_shelter   boolean,
  has_seating   boolean,
  has_signage   boolean,
  is_accessible boolean,                       -- step-free access
  notes         text,
  metadata      jsonb not null default '{}'::jsonb,
  created_by    uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (project_id, code)
);

comment on column public.stops.corridor_side is
  'Free-text corridor classification. Used to group stops when comparing alternative alignments (e.g. lower road vs upper road / DBL).';

create index if not exists stops_project_idx  on public.stops (project_id);
create index if not exists stops_location_gix on public.stops using gist (location);
create index if not exists stops_zone_idx     on public.stops (zone_id);
create index if not exists stops_name_trgm_idx on public.stops using gin (name gin_trgm_ops);

-- Reject coordinates outside the valid lon/lat domain. PostGIS itself permits
-- them, but they are always a data-entry error in this context.
alter table public.stops drop constraint if exists stops_coords_sane;
alter table public.stops add constraint stops_coords_sane check (
  st_x(location) between -180 and 180 and st_y(location) between -90 and 90
);

-- ---------------------------------------------------------------------------
-- routes
-- A transit route. The route is the logical service; its physical path lives in
-- `route_alignments` so that alternatives can be modelled side by side.
-- ---------------------------------------------------------------------------
create table if not exists public.routes (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects(id) on delete cascade,
  route_number    text not null,              -- '102', '214', ...
  name            text not null,
  description     text,
  origin_name     text,
  destination_name text,
  direction       route_direction not null default 'bidirectional',
  operator_name   text,
  -- Service characteristics, recorded when known. Nullable because Traffix
  -- must not invent operational parameters.
  headway_minutes numeric(6,2) check (headway_minutes is null or headway_minutes > 0),
  vehicle_capacity integer check (vehicle_capacity is null or vehicle_capacity > 0),
  -- Provenance of the route definition. 'manual' | 'geojson_import' | 'field_survey'
  source          text not null default 'manual',
  source_note     text,
  metadata        jsonb not null default '{}'::jsonb,
  created_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (project_id, route_number, direction)
);

comment on column public.routes.source is
  'How this route definition was obtained. Traffix does not scrape external tracking sites; routes are entered manually, imported from GeoJSON, or recorded during reconnaissance.';
comment on column public.routes.vehicle_capacity is
  'Seated+standing capacity of the typical vehicle. Null until observed or supplied by the operator; load-factor analysis is withheld while null.';

create index if not exists routes_project_idx on public.routes (project_id);
create index if not exists routes_number_idx  on public.routes (project_id, route_number);

-- ---------------------------------------------------------------------------
-- route_alignments
-- A specific physical path for a route. Exactly one alignment per route should
-- be marked `is_active` as the current/baseline representation.
-- ---------------------------------------------------------------------------
create table if not exists public.route_alignments (
  id            uuid primary key default gen_random_uuid(),
  route_id      uuid not null references public.routes(id) on delete cascade,
  project_id    uuid not null references public.projects(id) on delete cascade,
  name          text not null,              -- 'Lower road (baseline)' | 'Upper road (DBL)'
  kind          alignment_kind not null default 'baseline',
  direction     route_direction not null default 'outbound',
  description   text,
  path          geometry(LineString, 4326),
  -- Cached length in metres, maintained by trigger from `path`. Stored so that
  -- list views and exports do not each recompute it.
  length_m      numeric(12,2),
  is_active     boolean not null default false,
  source        text not null default 'manual',
  metadata      jsonb not null default '{}'::jsonb,
  created_by    uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on column public.route_alignments.length_m is
  'Geodesic length in metres, recomputed by trigger whenever `path` changes. Null when no geometry has been drawn or imported yet.';

create index if not exists alignments_route_idx   on public.route_alignments (route_id);
create index if not exists alignments_project_idx on public.route_alignments (project_id);
create index if not exists alignments_path_gix    on public.route_alignments using gist (path);
create unique index if not exists alignments_one_active_per_direction
  on public.route_alignments (route_id, direction) where is_active;

-- Maintain `length_m` from the geometry. Casting to geography yields metres on
-- the WGS84 spheroid, which is correct for corridor-scale distances.
create or replace function public.sync_alignment_length()
returns trigger
language plpgsql
as $$
begin
  if new.path is null then
    new.length_m := null;
  else
    new.length_m := round(st_length(new.path::geography)::numeric, 2);
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists alignment_length_sync on public.route_alignments;
create trigger alignment_length_sync
  before insert or update of path on public.route_alignments
  for each row execute function public.sync_alignment_length();

-- ---------------------------------------------------------------------------
-- route_stops
-- Ordered stop sequence for a route, optionally specific to one alignment.
-- `cumulative_distance_m` is the chainage from the first stop, which the
-- passenger-load profile and stop-spacing analysis both depend on.
-- ---------------------------------------------------------------------------
create table if not exists public.route_stops (
  id                     uuid primary key default gen_random_uuid(),
  route_id               uuid not null references public.routes(id) on delete cascade,
  alignment_id           uuid references public.route_alignments(id) on delete cascade,
  stop_id                uuid not null references public.stops(id) on delete cascade,
  project_id             uuid not null references public.projects(id) on delete cascade,
  direction              route_direction not null default 'outbound',
  stop_sequence          integer not null check (stop_sequence > 0),
  -- Distance from the route origin along the alignment, in metres. Computed by
  -- `recompute_route_stop_chainage()` when an alignment path exists; may also
  -- be entered manually from odometer readings taken during reconnaissance.
  cumulative_distance_m  numeric(12,2) check (cumulative_distance_m is null or cumulative_distance_m >= 0),
  -- Scheduled dwell, where a timetable exists.
  dwell_seconds          integer check (dwell_seconds is null or dwell_seconds >= 0),
  is_timing_point        boolean not null default false,
  notes                  text,
  created_at             timestamptz not null default now(),
  unique (route_id, direction, alignment_id, stop_sequence),
  unique (route_id, direction, alignment_id, stop_id)
);

create index if not exists route_stops_route_idx on public.route_stops (route_id, direction, stop_sequence);
create index if not exists route_stops_stop_idx  on public.route_stops (stop_id);
create index if not exists route_stops_align_idx on public.route_stops (alignment_id);

-- Project the ordered stops onto the alignment and store their chainage.
-- Uses ST_LineLocatePoint (0..1 fraction along the line) scaled by the
-- geodesic length. This is an approximation when a stop sits off the line;
-- the offset distance is small for correctly digitised corridors.
create or replace function public.recompute_route_stop_chainage(p_alignment_id uuid)
returns integer
language plpgsql
security invoker
as $$
declare
  v_path     geometry;
  v_length   numeric;
  v_updated  integer := 0;
begin
  select path, st_length(path::geography)::numeric
    into v_path, v_length
  from public.route_alignments
  where id = p_alignment_id;

  if v_path is null then
    return 0;
  end if;

  with located as (
    select rs.id,
           round((st_linelocatepoint(v_path, s.location) * v_length)::numeric, 2) as chainage
    from public.route_stops rs
    join public.stops s on s.id = rs.stop_id
    where rs.alignment_id = p_alignment_id
  )
  update public.route_stops rs
     set cumulative_distance_m = located.chainage
    from located
   where rs.id = located.id;

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

comment on function public.recompute_route_stop_chainage(uuid) is
  'Recomputes cumulative_distance_m for every stop on an alignment by projecting stop locations onto the alignment path. Returns the number of rows updated.';

-- ---------------------------------------------------------------------------
-- road_segments
-- Segments used for speed-delay analysis and traffic counts. A segment is the
-- stretch of road between two reference points.
-- ---------------------------------------------------------------------------
create table if not exists public.road_segments (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects(id) on delete cascade,
  code            text not null,
  name            text not null,
  road_name       text,
  from_stop_id    uuid references public.stops(id) on delete set null,
  to_stop_id      uuid references public.stops(id) on delete set null,
  path            geometry(LineString, 4326),
  length_m        numeric(12,2),
  lanes           integer check (lanes is null or lanes > 0),
  -- Posted speed limit in km/h, where signed and observed. Traffix never
  -- substitutes an assumed free-flow speed for a missing value.
  speed_limit_kph numeric(5,1) check (speed_limit_kph is null or speed_limit_kph > 0),
  corridor_side   text,
  metadata        jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (project_id, code)
);

comment on column public.road_segments.speed_limit_kph is
  'Posted limit, recorded only where observed in the field. Delay analysis that needs a reference speed reports it as estimated and names the source.';

create index if not exists segments_project_idx on public.road_segments (project_id);
create index if not exists segments_path_gix    on public.road_segments using gist (path);

drop trigger if exists segment_length_sync on public.road_segments;
create trigger segment_length_sync
  before insert or update of path on public.road_segments
  for each row execute function public.sync_alignment_length();

-- ---------------------------------------------------------------------------
-- Shared updated_at triggers
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['zones', 'stops', 'routes']
  loop
    execute format(
      'drop trigger if exists touch_%1$s on public.%1$s;
       create trigger touch_%1$s before update on public.%1$s
       for each row execute function public.touch_updated_at();', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Spatial helper: stop catchment areas
-- Returns a walking-distance buffer around each stop of a project. The buffer
-- is a straight-line (Euclidean) radius computed on the geography type, NOT a
-- pedestrian-network distance. Callers must label it accordingly.
-- ---------------------------------------------------------------------------
create or replace function public.stop_catchments(
  p_project_id uuid,
  p_radius_m   numeric default 400
)
returns table (
  stop_id   uuid,
  stop_code text,
  stop_name text,
  radius_m  numeric,
  catchment jsonb
)
language sql
stable
security invoker
as $$
  select s.id,
         s.code,
         s.name,
         p_radius_m,
         st_asgeojson(
           st_buffer(s.location::geography, p_radius_m)::geometry
         )::jsonb
  from public.stops s
  where s.project_id = p_project_id
  order by s.code;
$$;

comment on function public.stop_catchments(uuid, numeric) is
  'Euclidean (as-the-crow-flies) buffers around project stops, in metres. These are NOT pedestrian-network walking distances and must be presented as straight-line catchments.';
