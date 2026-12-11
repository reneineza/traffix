-- ===========================================================================
-- TRAFFIX · Migration 8 of 9 — 20261208107000_geojson_views.sql
-- GeoJSON views and progress helpers
-- ===========================================================================
-- Why these views exist
-- ---------------------------------------------------------------------------
-- Supabase exposes PostGIS geometry columns over its REST API as WKB hex
-- strings, which the browser cannot use without a parsing library. These views
-- project the same rows with geometry converted to GeoJSON plus plain
-- longitude/latitude numbers, so the mapping components receive data they can
-- render directly.
--
-- Security note: a view does not inherit the RLS policies of its base tables
-- by default — it runs with the privileges of its owner. Each view below is
-- therefore declared with `security_invoker = true`, which makes it execute as
-- the querying user so the underlying policies apply. Without that flag these
-- views would be a hole straight through the tenancy boundary.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- stops_geojson
-- ---------------------------------------------------------------------------
create or replace view public.stops_geojson
with (security_invoker = true)
as
select
  s.id,
  s.project_id,
  s.code,
  s.name,
  s.kind,
  s.road_name,
  s.corridor_side,
  s.zone_id,
  s.has_shelter,
  s.has_seating,
  s.has_signage,
  s.is_accessible,
  s.notes,
  s.metadata,
  s.created_at,
  s.updated_at,
  st_x(s.location)                    as lon,
  st_y(s.location)                    as lat,
  st_asgeojson(s.location)::jsonb     as location
from public.stops s;

comment on view public.stops_geojson is
  'Stops with point geometry as GeoJSON and as plain lon/lat. Runs with security_invoker so the stops RLS policies apply.';

-- ---------------------------------------------------------------------------
-- route_alignments_geojson
-- ---------------------------------------------------------------------------
create or replace view public.route_alignments_geojson
with (security_invoker = true)
as
select
  a.id,
  a.route_id,
  a.project_id,
  a.name,
  a.kind,
  a.direction,
  a.description,
  a.length_m,
  a.is_active,
  a.source,
  a.metadata,
  a.created_at,
  st_asgeojson(a.path)::jsonb as path,
  -- Bounding box, so the map can fit the view without reading every vertex.
  case when a.path is null then null
       else jsonb_build_array(
         st_xmin(a.path::box2d), st_ymin(a.path::box2d),
         st_xmax(a.path::box2d), st_ymax(a.path::box2d))
  end as bbox,
  st_npoints(a.path) as vertex_count
from public.route_alignments a;

comment on view public.route_alignments_geojson is
  'Route alignments with LineString geometry as GeoJSON, plus bounding box and vertex count.';

-- ---------------------------------------------------------------------------
-- zones_geojson
-- ---------------------------------------------------------------------------
create or replace view public.zones_geojson
with (security_invoker = true)
as
select
  z.id,
  z.project_id,
  z.code,
  z.name,
  z.zone_level,
  z.population,
  z.population_source,
  z.population_year,
  z.metadata,
  st_x(z.centroid)                  as lon,
  st_y(z.centroid)                  as lat,
  st_asgeojson(z.centroid)::jsonb   as centroid,
  st_asgeojson(z.boundary)::jsonb   as boundary,
  -- Area in square metres, via the geography cast.
  case when z.boundary is null then null
       else round(st_area(z.boundary::geography)::numeric, 0)
  end as area_m2
from public.zones z;

comment on view public.zones_geojson is
  'Analysis zones with boundary and centroid as GeoJSON, and area in square metres.';

-- ---------------------------------------------------------------------------
-- road_segments_geojson
-- ---------------------------------------------------------------------------
create or replace view public.road_segments_geojson
with (security_invoker = true)
as
select
  r.id,
  r.project_id,
  r.code,
  r.name,
  r.road_name,
  r.from_stop_id,
  r.to_stop_id,
  r.length_m,
  r.lanes,
  r.speed_limit_kph,
  r.corridor_side,
  r.metadata,
  st_asgeojson(r.path)::jsonb as path
from public.road_segments r;

-- ---------------------------------------------------------------------------
-- project_study_areas
-- ---------------------------------------------------------------------------
create or replace view public.project_study_areas
with (security_invoker = true)
as
select
  p.id as project_id,
  p.name,
  st_asgeojson(p.study_area)::jsonb as study_area,
  st_asgeojson(p.centroid)::jsonb   as centroid,
  st_x(p.centroid) as centre_lon,
  st_y(p.centroid) as centre_lat
from public.projects p;

-- ===========================================================================
-- Convenience functions
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- route_geojson
-- One FeatureCollection per route: its alignments as LineStrings and its stops
-- as Points, ready to hand straight to Leaflet.
-- ---------------------------------------------------------------------------
create or replace function public.route_geojson(p_route_id uuid)
returns jsonb
language sql
stable
security invoker
as $$
  with alignment_features as (
    select jsonb_build_object(
      'type', 'Feature',
      'geometry', st_asgeojson(a.path)::jsonb,
      'properties', jsonb_build_object(
        'featureType', 'alignment',
        'id', a.id,
        'name', a.name,
        'kind', a.kind,
        'direction', a.direction,
        'lengthM', a.length_m,
        'isActive', a.is_active
      )
    ) as feature
    from public.route_alignments a
    where a.route_id = p_route_id and a.path is not null
  ),
  stop_features as (
    select jsonb_build_object(
      'type', 'Feature',
      'geometry', st_asgeojson(s.location)::jsonb,
      'properties', jsonb_build_object(
        'featureType', 'stop',
        'id', s.id,
        'code', s.code,
        'name', s.name,
        'kind', s.kind,
        'corridorSide', s.corridor_side,
        'roadName', s.road_name,
        'stopSequence', rs.stop_sequence,
        'direction', rs.direction,
        'cumulativeDistanceM', rs.cumulative_distance_m,
        'hasShelter', s.has_shelter,
        'isAccessible', s.is_accessible
      )
    ) as feature
    from public.route_stops rs
    join public.stops s on s.id = rs.stop_id
    where rs.route_id = p_route_id
  )
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'features', coalesce(
      (select jsonb_agg(feature) from (
        select feature from alignment_features
        union all
        select feature from stop_features
      ) all_features),
      '[]'::jsonb
    )
  );
$$;

comment on function public.route_geojson(uuid) is
  'A GeoJSON FeatureCollection for one route: alignment LineStrings and stop Points with their sequence and chainage.';

-- ---------------------------------------------------------------------------
-- import_alignment_geojson
-- Replace an alignment path from a GeoJSON LineString, then recompute the
-- chainage of every stop on it.
-- ---------------------------------------------------------------------------
create or replace function public.import_alignment_geojson(
  p_alignment_id uuid,
  p_geojson      jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_project   uuid;
  v_geom      geometry;
  v_type      text;
  v_length    numeric;
  v_stops     integer;
begin
  select project_id into v_project
    from public.route_alignments where id = p_alignment_id;

  if v_project is null then
    raise exception 'Alignment not found' using errcode = 'P0002';
  end if;

  if not public.can_edit_network(v_project) then
    raise exception 'Not authorised to edit the transport network on this project'
      using errcode = '42501';
  end if;

  v_type := p_geojson ->> 'type';

  -- Accept a bare geometry, a Feature, or a FeatureCollection whose first
  -- LineString is taken. Being liberal here matters: exported GeoJSON from
  -- different tools wraps geometry differently, and a surveyor should not have
  -- to unwrap it by hand.
  if v_type = 'FeatureCollection' then
    select st_geomfromgeojson(f -> 'geometry')
      into v_geom
    from jsonb_array_elements(p_geojson -> 'features') as f
    where f -> 'geometry' ->> 'type' in ('LineString', 'MultiLineString')
    limit 1;
  elsif v_type = 'Feature' then
    v_geom := st_geomfromgeojson(p_geojson -> 'geometry');
  else
    v_geom := st_geomfromgeojson(p_geojson);
  end if;

  if v_geom is null then
    raise exception 'No LineString geometry found in the supplied GeoJSON'
      using errcode = '22023';
  end if;

  -- Collapse a MultiLineString into a single LineString so the alignment has
  -- one continuous path for chainage calculation.
  if st_geometrytype(v_geom) = 'ST_MultiLineString' then
    v_geom := st_linemerge(v_geom);
  end if;

  if st_geometrytype(v_geom) <> 'ST_LineString' then
    raise exception 'Alignment geometry must be a single continuous LineString. The supplied geometry is %, which usually means the route is drawn as disconnected segments.',
      st_geometrytype(v_geom) using errcode = '22023';
  end if;

  v_geom := st_setsrid(v_geom, 4326);

  update public.route_alignments
     set path = v_geom,
         source = 'geojson_import',
         updated_at = now()
   where id = p_alignment_id;

  select length_m into v_length from public.route_alignments where id = p_alignment_id;

  -- Reproject the stops onto the new path.
  v_stops := public.recompute_route_stop_chainage(p_alignment_id);

  return jsonb_build_object(
    'alignmentId', p_alignment_id,
    'lengthM', v_length,
    'vertexCount', st_npoints(v_geom),
    'stopsRechained', v_stops
  );
end;
$$;

comment on function public.import_alignment_geojson(uuid, jsonb) is
  'Imports a GeoJSON LineString as an alignment path and recomputes stop chainage. Accepts a geometry, Feature or FeatureCollection.';

-- ---------------------------------------------------------------------------
-- project_dashboard_counts
-- Aggregate counts for the project dashboard in one round trip rather than a
-- dozen separate queries.
-- ---------------------------------------------------------------------------
create or replace function public.project_dashboard_counts(p_project_id uuid)
returns jsonb
language sql
stable
security invoker
as $$
  select jsonb_build_object(
    'routes',        (select count(*) from public.routes where project_id = p_project_id),
    'stops',         (select count(*) from public.stops where project_id = p_project_id),
    'alignments',    (select count(*) from public.route_alignments where project_id = p_project_id),
    'zones',         (select count(*) from public.zones where project_id = p_project_id),
    'segments',      (select count(*) from public.road_segments where project_id = p_project_id),
    'groups',        (select count(*) from public.survey_groups where project_id = p_project_id),
    'members',       (select count(*) from public.project_members where project_id = p_project_id),
    'pendingInvitations',
                     (select count(*) from public.project_invitations
                       where project_id = p_project_id and accepted_at is null),
    'instruments',   (select count(*) from public.survey_instruments where project_id = p_project_id),
    'publishedInstruments',
                     (select count(*) from public.survey_instruments
                       where project_id = p_project_id and is_published),
    'tasks',         (select count(*) from public.fieldwork_tasks where project_id = p_project_id),
    'tasksComplete', (select count(*) from public.fieldwork_tasks
                       where project_id = p_project_id and status = 'complete'),
    'observations',  (select count(*) from public.survey_observations where project_id = p_project_id),
    'observationsValidated',
                     (select count(*) from public.survey_observations
                       where project_id = p_project_id and status = 'validated'),
    'observationsRaw',
                     (select count(*) from public.survey_observations
                       where project_id = p_project_id and status = 'raw'),
    'observationsFlagged',
                     (select count(*) from public.survey_observations
                       where project_id = p_project_id and status = 'flagged'),
    'openIssues',    (select count(*) from public.survey_validation_issues
                       where project_id = p_project_id and status = 'open'),
    'openErrors',    (select count(*) from public.survey_validation_issues
                       where project_id = p_project_id and status = 'open' and severity = 'error'),
    'analysisRuns',  (select count(*) from public.analysis_runs where project_id = p_project_id),
    'scenarios',     (select count(*) from public.scenarios where project_id = p_project_id),
    'reports',       (select count(*) from public.reports where project_id = p_project_id)
  );
$$;

comment on function public.project_dashboard_counts(uuid) is
  'Single-call aggregate counts for the project dashboard. Runs as the caller, so counts reflect only rows the caller may read.';

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
grant select on public.stops_geojson              to authenticated;
grant select on public.route_alignments_geojson   to authenticated;
grant select on public.zones_geojson              to authenticated;
grant select on public.road_segments_geojson      to authenticated;
grant select on public.project_study_areas        to authenticated;

grant execute on function public.route_geojson(uuid)                        to authenticated;
grant execute on function public.import_alignment_geojson(uuid, jsonb)      to authenticated;
grant execute on function public.project_dashboard_counts(uuid)             to authenticated;
grant execute on function public.stop_catchments(uuid, numeric)             to authenticated;
grant execute on function public.recompute_route_stop_chainage(uuid)        to authenticated;
grant execute on function public.submit_observation(jsonb)                  to authenticated;
grant execute on function public.run_observation_checks(uuid)               to authenticated;
grant execute on function public.apply_observation_correction(uuid, text, jsonb, text) to authenticated;
