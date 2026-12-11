-- ===========================================================================
-- TRAFFIX · Migration 7 of 9 — 20261208106000_submission_rpc.sql
-- Idempotent observation submission + server-side quality checks
-- ===========================================================================
-- Why an RPC rather than plain table inserts
-- ---------------------------------------------------------------------------
-- A field submission writes two rows (the envelope and its typed payload) and
-- then runs quality checks. Doing that from the client would leave an orphaned
-- envelope whenever the connection dropped between the two calls — exactly the
-- condition the offline queue exists to handle.
--
-- `submit_observation` performs the whole operation in one statement-level
-- transaction and is idempotent on `(project_id, client_uuid)`. The offline
-- queue can therefore retry a submission any number of times: the second and
-- later attempts return the original row and report `duplicate = true` instead
-- of inserting again.
--
-- The function runs as `security invoker`, so RLS still applies: a caller
-- cannot write into a project they have no collect permission on.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- run_observation_checks
-- Server-side quality rules. Raised as rows in survey_validation_issues, which
-- never modifies the observation itself.
-- ---------------------------------------------------------------------------
create or replace function public.run_observation_checks(p_observation_id uuid)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_obs       public.survey_observations;
  v_project   uuid;
  v_raised    integer := 0;
  v_area      geometry;
  v_ba        public.boarding_alighting_observations;
  v_sd        public.speed_delay_observations;
  v_od        public.od_observations;
  v_expected_seq integer;
  v_speed_kph numeric;
begin
  select * into v_obs from public.survey_observations where id = p_observation_id;
  if not found then
    return 0;
  end if;
  v_project := v_obs.project_id;

  -- Helper: insert an issue, ignoring the duplicate-rule unique index.
  -- (Implemented inline below as repeated `on conflict do nothing` inserts.)

  -- --- Rule: required answers missing ------------------------------------
  insert into public.survey_validation_issues
    (observation_id, project_id, rule_code, severity, field_path, message, details)
  select p_observation_id, v_project, 'MISSING_REQUIRED', 'error',
         'answers.' || q.code,
         format('Required field "%s" was submitted empty.', q.label),
         jsonb_build_object('questionCode', q.code, 'questionLabel', q.label)
    from public.survey_questions q
   where q.instrument_id = v_obs.instrument_id
     and q.is_required
     and q.maps_to is null
     and (
       v_obs.answers -> q.code is null
       or v_obs.answers ->> q.code is null
       or btrim(v_obs.answers ->> q.code) = ''
     )
  on conflict do nothing;
  v_raised := v_raised + coalesce((select count(*) from public.survey_questions q
     where q.instrument_id = v_obs.instrument_id and q.is_required and q.maps_to is null
       and (v_obs.answers -> q.code is null or btrim(coalesce(v_obs.answers ->> q.code, '')) = '')), 0);

  -- --- Rule: observation timestamp missing or implausible ----------------
  if v_obs.observed_at is null then
    insert into public.survey_validation_issues
      (observation_id, project_id, rule_code, severity, field_path, message)
    values (p_observation_id, v_project, 'MISSING_TIMESTAMP', 'error', 'observed_at',
            'The observation has no recorded observation time.')
    on conflict do nothing;
    v_raised := v_raised + 1;
  elsif v_obs.observed_at > now() + interval '2 hours' then
    insert into public.survey_validation_issues
      (observation_id, project_id, rule_code, severity, field_path, message, details)
    values (p_observation_id, v_project, 'TIMESTAMP_IN_FUTURE', 'warning', 'observed_at',
            'The observation time is in the future, which usually means the device clock is wrong.',
            jsonb_build_object('observedAt', v_obs.observed_at))
    on conflict do nothing;
    v_raised := v_raised + 1;
  end if;

  -- --- Rule: GPS fix outside the declared study area ---------------------
  if v_obs.captured_at_location is not null then
    select study_area into v_area from public.projects where id = v_project;
    if v_area is not null and not st_intersects(v_area, v_obs.captured_at_location) then
      insert into public.survey_validation_issues
        (observation_id, project_id, rule_code, severity, field_path, message, details)
      values (p_observation_id, v_project, 'COORDS_OUT_OF_AREA', 'warning', 'captured_at_location',
              'The recorded position falls outside the project study area.',
              jsonb_build_object(
                'lon', st_x(v_obs.captured_at_location),
                'lat', st_y(v_obs.captured_at_location)))
      on conflict do nothing;
      v_raised := v_raised + 1;
    end if;
  end if;

  -- =======================================================================
  -- Boarding / alighting rules
  -- =======================================================================
  select * into v_ba
    from public.boarding_alighting_observations
   where observation_id = p_observation_id;

  if found then
    -- Stop must actually belong to the route in the stated direction.
    if v_ba.route_id is not null then
      if not exists (
        select 1 from public.route_stops rs
         where rs.route_id = v_ba.route_id
           and rs.stop_id = v_ba.stop_id
           and (rs.direction = v_ba.direction or rs.direction in ('bidirectional', 'loop'))
      ) then
        insert into public.survey_validation_issues
          (observation_id, project_id, rule_code, severity, field_path, message, details)
        values (p_observation_id, v_project, 'STOP_NOT_ON_ROUTE', 'error', 'stop_id',
                'The stop is not part of this route in the stated direction.',
                jsonb_build_object('routeId', v_ba.route_id, 'stopId', v_ba.stop_id,
                                   'direction', v_ba.direction))
        on conflict do nothing;
        v_raised := v_raised + 1;
      end if;

      -- Stop sequence should match the configured sequence for the route.
      select rs.stop_sequence into v_expected_seq
        from public.route_stops rs
       where rs.route_id = v_ba.route_id
         and rs.stop_id = v_ba.stop_id
         and (rs.direction = v_ba.direction or rs.direction in ('bidirectional', 'loop'))
       limit 1;

      if v_ba.stop_sequence is not null and v_expected_seq is not null
         and v_ba.stop_sequence <> v_expected_seq then
        insert into public.survey_validation_issues
          (observation_id, project_id, rule_code, severity, field_path, message, details)
        values (p_observation_id, v_project, 'SEQUENCE_MISMATCH', 'warning', 'stop_sequence',
                format('Recorded stop sequence %s does not match the configured sequence %s for this stop.',
                       v_ba.stop_sequence, v_expected_seq),
                jsonb_build_object('recorded', v_ba.stop_sequence, 'configured', v_expected_seq))
        on conflict do nothing;
        v_raised := v_raised + 1;
      end if;
    end if;

    -- A directly observed load must be consistent with the boarding and
    -- alighting counts at the same stop: load cannot be below the number who
    -- just boarded, and alightings cannot exceed the load that arrived.
    if v_ba.observed_load is not null and v_ba.observed_load < v_ba.boardings then
      insert into public.survey_validation_issues
        (observation_id, project_id, rule_code, severity, field_path, message, details)
      values (p_observation_id, v_project, 'LOAD_BELOW_BOARDINGS', 'error', 'observed_load',
              'The observed on-board load is smaller than the number of passengers recorded boarding at this stop.',
              jsonb_build_object('observedLoad', v_ba.observed_load, 'boardings', v_ba.boardings))
      on conflict do nothing;
      v_raised := v_raised + 1;
    end if;

    if v_ba.arriving_load is not null and v_ba.alightings > v_ba.arriving_load then
      insert into public.survey_validation_issues
        (observation_id, project_id, rule_code, severity, field_path, message, details)
      values (p_observation_id, v_project, 'ALIGHTINGS_EXCEED_LOAD', 'error', 'alightings',
              'More passengers alighted than were on board when the vehicle arrived.',
              jsonb_build_object('alightings', v_ba.alightings, 'arrivingLoad', v_ba.arriving_load))
      on conflict do nothing;
      v_raised := v_raised + 1;
    end if;

    -- Dwell time sanity: departure must follow arrival.
    if v_ba.arrival_time is not null and v_ba.departure_time is not null
       and v_ba.departure_time < v_ba.arrival_time then
      insert into public.survey_validation_issues
        (observation_id, project_id, rule_code, severity, field_path, message)
      values (p_observation_id, v_project, 'DEPARTURE_BEFORE_ARRIVAL', 'error', 'departure_time',
              'Departure time precedes arrival time at this stop.')
      on conflict do nothing;
      v_raised := v_raised + 1;
    end if;

    -- Implausibly large single-stop count. Threshold is deliberately high: it
    -- flags a probable data-entry slip without second-guessing a real surge.
    if v_ba.boardings > 300 or v_ba.alightings > 300 then
      insert into public.survey_validation_issues
        (observation_id, project_id, rule_code, severity, field_path, message, details)
      values (p_observation_id, v_project, 'COUNT_IMPLAUSIBLE', 'warning', 'boardings',
              'Passenger count at a single stop is unusually high. Please confirm it was entered correctly.',
              jsonb_build_object('boardings', v_ba.boardings, 'alightings', v_ba.alightings))
      on conflict do nothing;
      v_raised := v_raised + 1;
    end if;
  end if;

  -- =======================================================================
  -- Speed / delay rules
  -- =======================================================================
  select * into v_sd
    from public.speed_delay_observations
   where observation_id = p_observation_id;

  if found then
    -- Derive the implied average speed and flag physically implausible runs.
    if v_sd.distance_m is not null and v_sd.travel_time_s > 0 then
      v_speed_kph := (v_sd.distance_m / 1000.0) / (v_sd.travel_time_s / 3600.0);

      if v_speed_kph > 120 then
        insert into public.survey_validation_issues
          (observation_id, project_id, rule_code, severity, field_path, message, details)
        values (p_observation_id, v_project, 'SPEED_IMPLAUSIBLE_HIGH', 'error', 'travel_time_s',
                format('The recorded distance and time imply an average speed of %s km/h, which is not plausible for this corridor.',
                       round(v_speed_kph, 1)),
                jsonb_build_object('impliedSpeedKph', round(v_speed_kph, 1),
                                   'distanceM', v_sd.distance_m, 'travelTimeS', v_sd.travel_time_s))
        on conflict do nothing;
        v_raised := v_raised + 1;
      elsif v_speed_kph < 1 then
        insert into public.survey_validation_issues
          (observation_id, project_id, rule_code, severity, field_path, message, details)
        values (p_observation_id, v_project, 'SPEED_IMPLAUSIBLE_LOW', 'warning', 'travel_time_s',
                format('The recorded distance and time imply an average speed of %s km/h. Confirm whether the vehicle was held for an extended period.',
                       round(v_speed_kph, 2)),
                jsonb_build_object('impliedSpeedKph', round(v_speed_kph, 2)))
        on conflict do nothing;
        v_raised := v_raised + 1;
      end if;
    else
      -- No distance recorded: journey speed cannot be computed from this row.
      insert into public.survey_validation_issues
        (observation_id, project_id, rule_code, severity, field_path, message)
      values (p_observation_id, v_project, 'DISTANCE_MISSING', 'warning', 'distance_m',
              'No segment distance was recorded, so journey speed must be derived from route geometry rather than measurement.')
      on conflict do nothing;
      v_raised := v_raised + 1;
    end if;

    -- Delay components must not exceed the total travel time.
    if coalesce(v_sd.signal_delay_s, 0) + coalesce(v_sd.congestion_delay_s, 0)
       + coalesce(v_sd.boarding_delay_s, 0) + coalesce(v_sd.other_delay_s, 0)
       > v_sd.travel_time_s + 1 then
      insert into public.survey_validation_issues
        (observation_id, project_id, rule_code, severity, field_path, message)
      values (p_observation_id, v_project, 'DELAY_EXCEEDS_TRAVEL_TIME', 'error', 'travel_time_s',
              'The itemised delays add up to more than the total travel time recorded for the segment.')
      on conflict do nothing;
      v_raised := v_raised + 1;
    end if;
  end if;

  -- =======================================================================
  -- Origin-destination rules
  -- =======================================================================
  select * into v_od
    from public.od_observations
   where observation_id = p_observation_id;

  if found then
    -- An OD record needs an origin and a destination in some codeable form.
    if coalesce(v_od.origin_stop_id::text, v_od.origin_zone_id::text,
                nullif(btrim(coalesce(v_od.origin_label, '')), '')) is null then
      insert into public.survey_validation_issues
        (observation_id, project_id, rule_code, severity, field_path, message)
      values (p_observation_id, v_project, 'OD_ORIGIN_UNCODED', 'error', 'origin',
              'No origin was recorded as a stop, a zone or a place name.')
      on conflict do nothing;
      v_raised := v_raised + 1;
    end if;

    if coalesce(v_od.destination_stop_id::text, v_od.destination_zone_id::text,
                nullif(btrim(coalesce(v_od.destination_label, '')), '')) is null then
      insert into public.survey_validation_issues
        (observation_id, project_id, rule_code, severity, field_path, message)
      values (p_observation_id, v_project, 'OD_DESTINATION_UNCODED', 'error', 'destination',
              'No destination was recorded as a stop, a zone or a place name.')
      on conflict do nothing;
      v_raised := v_raised + 1;
    end if;

    -- Identical origin and destination stop is almost always a mis-tap.
    if v_od.origin_stop_id is not null
       and v_od.origin_stop_id = v_od.destination_stop_id then
      insert into public.survey_validation_issues
        (observation_id, project_id, rule_code, severity, field_path, message)
      values (p_observation_id, v_project, 'OD_SAME_ORIGIN_DESTINATION', 'warning', 'destination_stop_id',
              'Origin and destination are the same stop.')
      on conflict do nothing;
      v_raised := v_raised + 1;
    end if;
  end if;

  -- Flag the envelope when any error-level issue is outstanding. This changes
  -- the review state only; no submitted value is altered.
  if exists (
    select 1 from public.survey_validation_issues
     where observation_id = p_observation_id
       and severity = 'error' and status = 'open'
  ) then
    update public.survey_observations
       set status = 'flagged'
     where id = p_observation_id and status = 'raw';
  end if;

  return v_raised;
end;
$$;

comment on function public.run_observation_checks(uuid) is
  'Runs server-side quality rules against a submitted observation and records any issues. Never modifies submitted values; may move the envelope status from raw to flagged.';

-- ---------------------------------------------------------------------------
-- submit_observation
-- Single entry point for every field submission. Idempotent on client_uuid.
--
-- p_payload shape:
-- {
--   "clientUuid":   "uuid",            -- required, generated on the device
--   "projectId":    "uuid",            -- required
--   "instrumentId": "uuid",            -- required
--   "surveyType":   "boarding_alighting",
--   "taskId":       "uuid" | null,
--   "observedAt":   "2026-03-04T07:12:00Z",
--   "routeId", "alignmentId", "stopId", "segmentId", "groupId": uuid | null,
--   "direction":    "outbound" | null,
--   "period":       "am_peak" | null,
--   "deviceId", "appVersion": text | null,
--   "lon", "lat", "accuracyM": number | null,
--   "collectedOffline": boolean,
--   "answers":      { ... },
--   "notes":        text | null,
--   "payload":      { ...type-specific fields... }
-- }
--
-- Returns: { observationId, duplicate, issueCount, status }
-- ---------------------------------------------------------------------------
create or replace function public.submit_observation(p_payload jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_client_uuid uuid := (p_payload ->> 'clientUuid')::uuid;
  v_project_id  uuid := (p_payload ->> 'projectId')::uuid;
  v_obs_id      uuid;
  v_existing    uuid;
  v_type        survey_type := (p_payload ->> 'surveyType')::survey_type;
  v_payload     jsonb := coalesce(p_payload -> 'payload', '{}'::jsonb);
  v_issues      integer := 0;
  v_status      observation_status;
  v_lon         numeric := nullif(p_payload ->> 'lon', '')::numeric;
  v_lat         numeric := nullif(p_payload ->> 'lat', '')::numeric;
  v_geom        geometry;
begin
  if v_client_uuid is null then
    raise exception 'clientUuid is required' using errcode = '22023';
  end if;
  if v_project_id is null then
    raise exception 'projectId is required' using errcode = '22023';
  end if;

  -- --- Idempotency gate --------------------------------------------------
  -- If this client_uuid has already been accepted, return the original row.
  -- This is the behaviour the offline queue relies on when a response is lost
  -- after the server committed.
  select id, status into v_existing, v_status
    from public.survey_observations
   where project_id = v_project_id and client_uuid = v_client_uuid;

  if v_existing is not null then
    return jsonb_build_object(
      'observationId', v_existing,
      'duplicate', true,
      'issueCount', (
        select count(*) from public.survey_validation_issues
         where observation_id = v_existing and status = 'open'
      ),
      'status', v_status
    );
  end if;

  if v_lon is not null and v_lat is not null then
    v_geom := st_setsrid(st_makepoint(v_lon, v_lat), 4326);
  end if;

  -- --- Envelope ----------------------------------------------------------
  insert into public.survey_observations (
    project_id, instrument_id, task_id, survey_type, client_uuid,
    recorded_by, group_id, route_id, alignment_id, stop_id, segment_id,
    direction, period, observed_at, device_id, app_version,
    captured_at_location, location_accuracy_m, collected_offline,
    answers, notes, status
  ) values (
    v_project_id,
    (p_payload ->> 'instrumentId')::uuid,
    nullif(p_payload ->> 'taskId', '')::uuid,
    v_type,
    v_client_uuid,
    auth.uid(),
    nullif(p_payload ->> 'groupId', '')::uuid,
    nullif(p_payload ->> 'routeId', '')::uuid,
    nullif(p_payload ->> 'alignmentId', '')::uuid,
    nullif(p_payload ->> 'stopId', '')::uuid,
    nullif(p_payload ->> 'segmentId', '')::uuid,
    nullif(p_payload ->> 'direction', '')::route_direction,
    nullif(p_payload ->> 'period', '')::survey_period,
    coalesce(nullif(p_payload ->> 'observedAt', '')::timestamptz, now()),
    nullif(p_payload ->> 'deviceId', ''),
    nullif(p_payload ->> 'appVersion', ''),
    v_geom,
    nullif(p_payload ->> 'accuracyM', '')::numeric,
    coalesce((p_payload ->> 'collectedOffline')::boolean, false),
    coalesce(p_payload -> 'answers', '{}'::jsonb),
    nullif(p_payload ->> 'notes', ''),
    'raw'
  )
  -- Guards against two devices replaying the same id concurrently.
  on conflict (project_id, client_uuid) do nothing
  returning id into v_obs_id;

  if v_obs_id is null then
    -- Lost the race; the other transaction committed first.
    select id, status into v_existing, v_status
      from public.survey_observations
     where project_id = v_project_id and client_uuid = v_client_uuid;
    return jsonb_build_object(
      'observationId', v_existing, 'duplicate', true,
      'issueCount', 0, 'status', v_status
    );
  end if;

  -- --- Typed payload -----------------------------------------------------
  if v_type = 'boarding_alighting' then
    insert into public.boarding_alighting_observations (
      observation_id, project_id, route_id, stop_id, direction, stop_sequence,
      boardings, alightings, observed_load, arriving_load,
      vehicle_ref, run_ref, arrival_time, departure_time, dwell_seconds,
      passengers_denied
    ) values (
      v_obs_id, v_project_id,
      nullif(p_payload ->> 'routeId', '')::uuid,
      (p_payload ->> 'stopId')::uuid,
      coalesce(nullif(p_payload ->> 'direction', '')::route_direction, 'outbound'),
      nullif(v_payload ->> 'stopSequence', '')::integer,
      coalesce(nullif(v_payload ->> 'boardings', '')::integer, 0),
      coalesce(nullif(v_payload ->> 'alightings', '')::integer, 0),
      nullif(v_payload ->> 'observedLoad', '')::integer,
      nullif(v_payload ->> 'arrivingLoad', '')::integer,
      nullif(v_payload ->> 'vehicleRef', ''),
      nullif(v_payload ->> 'runRef', ''),
      nullif(v_payload ->> 'arrivalTime', '')::time,
      nullif(v_payload ->> 'departureTime', '')::time,
      nullif(v_payload ->> 'dwellSeconds', '')::integer,
      nullif(v_payload ->> 'passengersDenied', '')::integer
    );

  elsif v_type = 'passenger_od' or v_type = 'travel_behaviour' then
    insert into public.od_observations (
      observation_id, project_id, route_id,
      origin_stop_id, destination_stop_id, origin_zone_id, destination_zone_id,
      origin_label, destination_label, boarded_stop_id, alighted_stop_id,
      trip_purpose, access_mode, egress_mode, access_walk_m, egress_walk_m,
      transfers, fare_paid, fare_currency, trip_frequency, weight
    ) values (
      v_obs_id, v_project_id,
      nullif(p_payload ->> 'routeId', '')::uuid,
      nullif(v_payload ->> 'originStopId', '')::uuid,
      nullif(v_payload ->> 'destinationStopId', '')::uuid,
      nullif(v_payload ->> 'originZoneId', '')::uuid,
      nullif(v_payload ->> 'destinationZoneId', '')::uuid,
      nullif(v_payload ->> 'originLabel', ''),
      nullif(v_payload ->> 'destinationLabel', ''),
      nullif(v_payload ->> 'boardedStopId', '')::uuid,
      nullif(v_payload ->> 'alightedStopId', '')::uuid,
      nullif(v_payload ->> 'tripPurpose', ''),
      nullif(v_payload ->> 'accessMode', ''),
      nullif(v_payload ->> 'egressMode', ''),
      nullif(v_payload ->> 'accessWalkM', '')::numeric,
      nullif(v_payload ->> 'egressWalkM', '')::numeric,
      nullif(v_payload ->> 'transfers', '')::integer,
      nullif(v_payload ->> 'farePaid', '')::numeric,
      coalesce(nullif(v_payload ->> 'fareCurrency', ''), 'RWF'),
      nullif(v_payload ->> 'tripFrequency', ''),
      coalesce(nullif(v_payload ->> 'weight', '')::numeric, 1)
    );

  elsif v_type = 'speed_delay' then
    insert into public.speed_delay_observations (
      observation_id, project_id, route_id, alignment_id, segment_id,
      from_stop_id, to_stop_id, direction, run_ref, segment_sequence,
      travel_time_s, running_time_s, stopped_time_s, distance_m, distance_source,
      stop_count, signal_delay_s, congestion_delay_s, boarding_delay_s,
      other_delay_s, delay_cause, start_time, end_time
    ) values (
      v_obs_id, v_project_id,
      nullif(p_payload ->> 'routeId', '')::uuid,
      nullif(p_payload ->> 'alignmentId', '')::uuid,
      nullif(p_payload ->> 'segmentId', '')::uuid,
      nullif(v_payload ->> 'fromStopId', '')::uuid,
      nullif(v_payload ->> 'toStopId', '')::uuid,
      coalesce(nullif(p_payload ->> 'direction', '')::route_direction, 'outbound'),
      nullif(v_payload ->> 'runRef', ''),
      nullif(v_payload ->> 'segmentSequence', '')::integer,
      (v_payload ->> 'travelTimeS')::numeric,
      nullif(v_payload ->> 'runningTimeS', '')::numeric,
      nullif(v_payload ->> 'stoppedTimeS', '')::numeric,
      nullif(v_payload ->> 'distanceM', '')::numeric,
      nullif(v_payload ->> 'distanceSource', ''),
      nullif(v_payload ->> 'stopCount', '')::integer,
      nullif(v_payload ->> 'signalDelayS', '')::numeric,
      nullif(v_payload ->> 'congestionDelayS', '')::numeric,
      nullif(v_payload ->> 'boardingDelayS', '')::numeric,
      nullif(v_payload ->> 'otherDelayS', '')::numeric,
      nullif(v_payload ->> 'delayCause', ''),
      nullif(v_payload ->> 'startTime', '')::time,
      nullif(v_payload ->> 'endTime', '')::time
    );

  elsif v_type in ('traffic_volume', 'classified_count', 'turning_movement') then
    insert into public.traffic_volume_observations (
      observation_id, project_id, segment_id, stop_id, direction,
      interval_start, interval_minutes, class_counts, total_vehicles,
      turning_movements, approach_name, weather
    ) values (
      v_obs_id, v_project_id,
      nullif(p_payload ->> 'segmentId', '')::uuid,
      nullif(p_payload ->> 'stopId', '')::uuid,
      nullif(p_payload ->> 'direction', '')::route_direction,
      coalesce(nullif(v_payload ->> 'intervalStart', '')::timestamptz,
               nullif(p_payload ->> 'observedAt', '')::timestamptz, now()),
      coalesce(nullif(v_payload ->> 'intervalMinutes', '')::integer, 15),
      coalesce(v_payload -> 'classCounts', '{}'::jsonb),
      coalesce(
        nullif(v_payload ->> 'totalVehicles', '')::integer,
        -- Derive the total from the class breakdown when not sent explicitly.
        (select coalesce(sum((value)::numeric), 0)::integer
           from jsonb_each_text(coalesce(v_payload -> 'classCounts', '{}'::jsonb))
          where value ~ '^[0-9]+$')
      ),
      v_payload -> 'turningMovements',
      nullif(v_payload ->> 'approachName', ''),
      nullif(v_payload ->> 'weather', '')
    );
  end if;
  -- 'stop_observation' and 'custom' instruments store everything in `answers`;
  -- no typed child row is required.

  -- --- Quality checks ----------------------------------------------------
  v_issues := public.run_observation_checks(v_obs_id);

  select status into v_status from public.survey_observations where id = v_obs_id;

  return jsonb_build_object(
    'observationId', v_obs_id,
    'duplicate', false,
    'issueCount', v_issues,
    'status', v_status
  );
end;
$$;

comment on function public.submit_observation(jsonb) is
  'Atomic, idempotent field submission. Writes the observation envelope and its typed payload in one transaction, then runs quality checks. Replaying the same clientUuid returns the original row with duplicate = true.';

-- ---------------------------------------------------------------------------
-- apply_observation_correction
-- The only sanctioned way to change a submitted value. Records the original in
-- observation_corrections before writing the new value.
-- ---------------------------------------------------------------------------
create or replace function public.apply_observation_correction(
  p_observation_id uuid,
  p_field_path     text,
  p_new_value      jsonb,
  p_reason         text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_project uuid;
  v_table   text;
  v_column  text;
  v_prev    jsonb;
  v_allowed text[] := array[
    'boardings', 'alightings', 'observed_load', 'arriving_load', 'dwell_seconds',
    'passengers_denied', 'stop_sequence',
    'travel_time_s', 'running_time_s', 'stopped_time_s', 'distance_m',
    'signal_delay_s', 'congestion_delay_s', 'boarding_delay_s', 'other_delay_s',
    'total_vehicles', 'interval_minutes',
    'transfers', 'access_walk_m', 'egress_walk_m', 'fare_paid', 'weight'
  ];
begin
  select project_id into v_project
    from public.survey_observations where id = p_observation_id;
  if v_project is null then
    raise exception 'Observation not found' using errcode = 'P0002';
  end if;

  if not public.can_manage_project(v_project) then
    raise exception 'Not authorised to correct observations on this project'
      using errcode = '42501';
  end if;

  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'A reason is required for every correction' using errcode = '22023';
  end if;

  -- field_path is 'table.column' or 'answers.<questionCode>'.
  v_table  := split_part(p_field_path, '.', 1);
  v_column := split_part(p_field_path, '.', 2);

  if v_table = 'answers' then
    select answers -> v_column into v_prev
      from public.survey_observations where id = p_observation_id;

    insert into public.observation_corrections
      (observation_id, project_id, field_path, previous_value, new_value, reason, corrected_by)
    values (p_observation_id, v_project, p_field_path, v_prev, p_new_value, p_reason, auth.uid());

    update public.survey_observations
       set answers = jsonb_set(answers, array[v_column], p_new_value, true),
           status = case when status = 'raw' then 'corrected'::observation_status else status end
     where id = p_observation_id;

  else
    -- Whitelist the column to keep this out of dynamic-SQL injection range.
    if not (v_column = any (v_allowed)) then
      raise exception 'Field % is not correctable through this function', p_field_path
        using errcode = '22023';
    end if;

    if v_table not in ('boarding_alighting_observations', 'od_observations',
                       'speed_delay_observations', 'traffic_volume_observations') then
      raise exception 'Unknown observation table %', v_table using errcode = '22023';
    end if;

    execute format(
      'select to_jsonb(%I) from public.%I where observation_id = $1',
      v_column, v_table)
      into v_prev using p_observation_id;

    insert into public.observation_corrections
      (observation_id, project_id, field_path, previous_value, new_value, reason, corrected_by)
    values (p_observation_id, v_project, p_field_path, v_prev, p_new_value, p_reason, auth.uid());

    execute format(
      'update public.%I set %I = ($1 #>> ''{}'')::numeric where observation_id = $2',
      v_table, v_column)
      using p_new_value, p_observation_id;

    update public.survey_observations
       set status = case when status in ('raw', 'flagged') then 'corrected'::observation_status else status end
     where id = p_observation_id;
  end if;

  -- Re-run the checks: a correction may clear the issue that prompted it.
  perform public.run_observation_checks(p_observation_id);

  return jsonb_build_object(
    'observationId', p_observation_id,
    'fieldPath', p_field_path,
    'previousValue', v_prev,
    'newValue', p_new_value
  );
end;
$$;

comment on function public.apply_observation_correction(uuid, text, jsonb, text) is
  'Applies an authorised correction to a submitted observation, writing the original value to the append-only correction log first. Requires a reason.';
