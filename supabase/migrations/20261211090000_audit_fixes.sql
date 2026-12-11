-- ===========================================================================
-- TRAFFIX · Migration 10 of 10 — 20261211090000_audit_fixes.sql
-- Corrections found by auditing the schema against its own RLS policies
-- ===========================================================================
-- Three defects, all of the same family: code that assumed it could write a
-- row the caller has no policy to write. `force row level security` is enabled
-- on every table, so owner-bypass does not rescue them.
--
-- This is a NEW migration rather than an edit to the originals. Editing an
-- applied migration would leave the repository and the database silently
-- disagreeing; `create or replace` and `drop policy if exists` make this file
-- safe to apply whether or not the earlier ones have run.
-- ===========================================================================


-- ---------------------------------------------------------------------------
-- FIX 1 · run_observation_checks could not flag an observation
-- ---------------------------------------------------------------------------
-- The function ends by moving an envelope from 'raw' to 'flagged' when an
-- error-level issue is outstanding. It ran as `security invoker`, and UPDATE
-- on survey_observations is restricted to can_manage_project(). A surveyor
-- submitting their own record therefore updated zero rows — no error, no flag.
-- The issue row was created, but the envelope never showed it, so the review
-- queue under-reported exactly the records most in need of review.
--
-- Running as `security definer` fixes the write. That makes an explicit
-- authorisation check mandatory: without one, any caller could pass an
-- arbitrary observation id and raise issues against another project's data.
-- ---------------------------------------------------------------------------

create or replace function public.run_observation_checks(p_observation_id uuid)
returns integer
language plpgsql
security definer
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

  -- Authorisation. The function runs as definer so it can set the flag on an
  -- observation the submitting surveyor has no UPDATE right over. That makes
  -- this check the only thing standing between a caller and another project's
  -- data, so it is not optional.
  if not public.has_project_access(v_project) then
    raise exception 'Not authorised to run quality checks on this observation'
      using errcode = '42501';
  end if;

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

    if v_ba.arrival_time is not null and v_ba.departure_time is not null
       and v_ba.departure_time < v_ba.arrival_time then
      insert into public.survey_validation_issues
        (observation_id, project_id, rule_code, severity, field_path, message)
      values (p_observation_id, v_project, 'DEPARTURE_BEFORE_ARRIVAL', 'error', 'departure_time',
              'Departure time precedes arrival time at this stop.')
      on conflict do nothing;
      v_raised := v_raised + 1;
    end if;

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
      insert into public.survey_validation_issues
        (observation_id, project_id, rule_code, severity, field_path, message)
      values (p_observation_id, v_project, 'DISTANCE_MISSING', 'warning', 'distance_m',
              'No segment distance was recorded, so journey speed must be derived from route geometry rather than measurement.')
      on conflict do nothing;
      v_raised := v_raised + 1;
    end if;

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

  -- Flag the envelope when any error-level issue is outstanding. This is the
  -- write that silently did nothing before: it needs definer rights, because
  -- the surveyor who submitted the record cannot update it.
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
  'Runs server-side quality rules against a submitted observation and records any issues. Never modifies submitted values; may move the envelope from raw to flagged. Runs as definer so it can set that flag on a surveyor''s own submission, and checks project access explicitly before doing anything.';


-- ---------------------------------------------------------------------------
-- FIX 2 · Accepting an invitation required rights the invitee does not have
-- ---------------------------------------------------------------------------
-- Both invitation paths insert membership rows for the invitee:
--
--   resolve_pending_invitations()  trigger on profiles, at signup
--   claim_my_invitations()         called by the signed-in user
--
-- Neither the invitee nor the signup trigger satisfies any existing write
-- policy on project_members, organisation_members or group_members. Both
-- functions are `security definer`, so they only worked if the owning role
-- holds BYPASSRLS — and `force row level security` is deliberately enabled
-- here precisely so that owner rights are not a backdoor.
--
-- Rather than rely on an attribute of the deployment that this project does
-- not control, grant the narrow right explicitly: you may add YOURSELF to a
-- project, organisation or group when you hold a valid, unexpired invitation
-- that says so. The invitation is the authorisation.
-- ---------------------------------------------------------------------------

drop policy if exists project_members_accept_invitation on public.project_members;
create policy project_members_accept_invitation on public.project_members for insert
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.project_invitations i
       where i.project_id = project_members.project_id
         and i.role = project_members.role
         and lower(i.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
         and i.accepted_at is null
         and i.expires_at > now()
    )
  );

drop policy if exists org_members_accept_invitation on public.organisation_members;
create policy org_members_accept_invitation on public.organisation_members for insert
  with check (
    user_id = auth.uid()
    -- Only ever as an ordinary member. An invitation cannot make somebody an
    -- organisation administrator; that is granted deliberately, afterwards.
    and role = 'org_member'
    and exists (
      select 1 from public.project_invitations i
       where i.org_id = organisation_members.org_id
         and lower(i.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
         and i.accepted_at is null
         and i.expires_at > now()
    )
  );

drop policy if exists group_members_accept_invitation on public.group_members;
create policy group_members_accept_invitation on public.group_members for insert
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.project_invitations i
       where i.group_id = group_members.group_id
         and lower(i.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
         and i.accepted_at is null
         and i.expires_at > now()
    )
  );

-- The invitee must also be able to mark their own invitation accepted.
drop policy if exists invitations_accept_own on public.project_invitations;
create policy invitations_accept_own on public.project_invitations for update
  using (
    lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    and accepted_at is null
    and expires_at > now()
  )
  with check (
    lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    and accepted_by = auth.uid()
  );


-- ---------------------------------------------------------------------------
-- FIX 3 · A failed invitation resolution must never block signup
-- ---------------------------------------------------------------------------
-- The trigger runs during the insert into public.profiles, before any JWT
-- exists, so auth.uid() is null and the policies above cannot help it. If any
-- write inside it raises, the exception propagates and the signup itself
-- fails — the user cannot create an account at all.
--
-- Losing an audit row, or deferring an invitation to first sign-in, is a far
-- better outcome than refusing to create the account. Each invitation is now
-- resolved in its own exception block, and claim_my_invitations() picks up
-- anything that did not land.
-- ---------------------------------------------------------------------------

create or replace function public.resolve_pending_invitations()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invitation record;
begin
  for v_invitation in
    select *
      from public.project_invitations
     where lower(email) = lower(new.email)
       and accepted_at is null
       and expires_at > now()
  loop
    begin
      insert into public.project_members (project_id, user_id, role, added_by)
      values (v_invitation.project_id, new.id, v_invitation.role, v_invitation.invited_by)
      on conflict (project_id, user_id) do nothing;

      insert into public.organisation_members (org_id, user_id, role, invited_by)
      values (v_invitation.org_id, new.id, 'org_member', v_invitation.invited_by)
      on conflict (org_id, user_id) do nothing;

      if v_invitation.group_id is not null then
        insert into public.group_members (group_id, user_id)
        values (v_invitation.group_id, new.id)
        on conflict (group_id, user_id) do nothing;
      end if;

      update public.project_invitations
         set accepted_at = now(),
             accepted_by = new.id
       where id = v_invitation.id;

      begin
        insert into public.audit_logs
          (project_id, org_id, actor_id, action, entity_type, entity_id, summary, detail)
        values (
          v_invitation.project_id,
          v_invitation.org_id,
          v_invitation.invited_by,
          'invitation.accepted',
          'project_invitation',
          v_invitation.id,
          format('%s accepted an invitation and joined as %s', new.email, v_invitation.role),
          jsonb_build_object('email', new.email, 'role', v_invitation.role,
                             'groupId', v_invitation.group_id)
        );
      exception when others then
        -- An audit gap is acceptable; a failed signup is not.
        null;
      end;

    exception when others then
      -- Leave this invitation pending. claim_my_invitations() will retry it on
      -- first sign-in, when the user has a JWT and the acceptance policies
      -- above apply.
      null;
    end;
  end loop;

  return new;
end;
$$;

comment on function public.resolve_pending_invitations() is
  'Resolves pending invitations matching a new profile''s e-mail address. Each invitation is handled in its own exception block: a failure leaves it pending for claim_my_invitations() rather than aborting the signup.';
