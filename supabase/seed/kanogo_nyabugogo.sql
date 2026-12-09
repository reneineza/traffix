-- ===========================================================================
-- TRAFFIX · Seed — Kanogo–Nyabugogo Corridor Transit Study
-- ===========================================================================
-- Sets up the first real deployment: a Year 4 transportation engineering field
-- study of the Kanogo–Nyabugogo corridor.
--
-- WHAT THIS SCRIPT CREATES
-- ------------------------
--   1 organisation (if one does not already exist for you)
--   1 project with the module details and study objectives
--   5 survey groups with their planned sizes (6, 5, 6, 6, 6 — 29 students)
--   5 routes with the place sequences stated in the assignment brief
--  10 alignments — a lower-road baseline and an upper-road (DBL) alternative
--     for each route, both WITHOUT geometry
--     stop records for every named place, WITHOUT surveyed coordinates
--   2 scenarios — baseline and DBL alternative, with no assumptions preset
--
-- WHAT THIS SCRIPT DOES NOT CREATE
-- --------------------------------
--   No student names. The brief states the groups must be the same ones formed
--   for Construction Planning and Equipment Management, so the lecturer invites
--   the actual students and assigns them. Inventing 29 names would produce a
--   dashboard that looks populated and means nothing.
--
--   No route geometry. The brief directs students to look up their route on an
--   external tracking site during reconnaissance. Traffix has no authorised
--   data-access method for that site, and digitising a plausible-looking line
--   would be fabricating survey data. Alignments are created empty, to be
--   drawn or imported from GeoJSON once reconnaissance is done.
--
--   No stop coordinates. Stops are created at a shared placeholder position
--   and flagged `needsPositioning`. While that flag is set they are excluded
--   from accessibility analysis and carry no chainage, so a placeholder can
--   never quietly contribute to a catchment or a load profile.
--
--   No survey observations. Every figure in this platform comes from fieldwork.
--
--   No survey period clock times. The brief specifies AM peak, PM peak and
--   off-peak observation but does not say what hours those cover. The project
--   manager sets them in Project Settings.
--
-- HOW TO RUN
-- ----------
-- Run this AFTER applying migrations 0001–0009 and creating your account.
-- Set the two variables below, then execute the whole file.
-- ===========================================================================

do $$
declare
  -- ======================================================================
  -- CONFIGURE THESE TWO VALUES BEFORE RUNNING
  -- ======================================================================
  -- The e-mail address of the account that will own this project. It must
  -- already have signed up.
  v_owner_email  text := 'CHANGE-ME@stud.ur.ac.rw';

  -- The organisation name. Created if it does not exist.
  v_org_name     text := 'University of Rwanda — Transportation Engineering';
  -- ======================================================================

  v_owner_id     uuid;
  v_org_id       uuid;
  v_project_id   uuid;
  v_group_id     uuid;
  v_route_id     uuid;
  v_instrument_id uuid;
  v_ba_instrument uuid;
  v_stop_id      uuid;
  v_scenario_id  uuid;

  -- Placeholder position: Nyabugogo, the corridor's common terminus. Every
  -- seeded stop starts here and must be moved to its surveyed location.
  v_placeholder  geometry := st_setsrid(st_makepoint(30.0586, -1.9394), 4326);

  r              record;
  v_seq          integer;
  v_place        text;
  v_stop_count   integer;

  -- Group, route and place sequence, exactly as given in the brief.
  v_groups jsonb := '[
    {
      "name": "G1", "label": "Group 1 — Route 102", "size": 6, "colour": "#2864a5",
      "route_number": "102", "route_name": "Kabuga – Nyabugogo",
      "origin": "Kabuga", "destination": "Nyabugogo",
      "places": ["Kabuga", "Mulindi", "Remera", "Sonatubes", "Rwandex", "Nyabugogo"]
    },
    {
      "name": "G2", "label": "Group 2 — Route 214", "size": 5, "colour": "#36866b",
      "route_number": "214", "route_name": "Nyanza – Nyabugogo",
      "origin": "Nyanza", "destination": "Nyabugogo",
      "places": ["Nyanza", "Gatenga (Magerwa)", "Nyabugogo"]
    },
    {
      "name": "G3", "label": "Group 3 — Route 212", "size": 6, "colour": "#d89b36",
      "route_number": "212", "route_name": "St. Joseph – Nyabugogo",
      "origin": "St. Joseph", "destination": "Nyabugogo",
      "places": ["St. Joseph", "Kicukiro Centre de Santé", "Sonatubes", "Rwandex", "Nyabugogo"]
    },
    {
      "name": "G4", "label": "Group 4 — Route 206", "size": 6, "colour": "#6d87ac",
      "route_number": "206", "route_name": "Bwerankoli – Nyabugogo",
      "origin": "Bwerankoli", "destination": "Nyabugogo",
      "places": ["Bwerankoli", "Gikondo (Nyenyeli)", "Rwampara", "Rugunga", "Nyabugogo"]
    },
    {
      "name": "G5", "label": "Group 5 — Route 419", "size": 6, "colour": "#a33227",
      "route_number": "419", "route_name": "Nyabugogo – Miduha",
      "origin": "Nyabugogo", "destination": "Miduha",
      "places": ["Nyabugogo", "Kanogo", "Akarekare", "Cyumbati", "Miduha"]
    }
  ]'::jsonb;

begin
  -- --- Owner -------------------------------------------------------------
  select id into v_owner_id from public.profiles where lower(email) = lower(v_owner_email);

  if v_owner_id is null then
    raise exception
      'No Traffix account found for %. Create the account first (sign up in the application), then set v_owner_email at the top of this script and run it again.',
      v_owner_email;
  end if;

  raise notice 'Seeding as % (%)', v_owner_email, v_owner_id;

  -- --- Organisation ------------------------------------------------------
  select o.id into v_org_id
    from public.organisations o
    join public.organisation_members m on m.org_id = o.id
   where m.user_id = v_owner_id and o.name = v_org_name
   limit 1;

  if v_org_id is null then
    insert into public.organisations (name, slug, org_type, country, city, created_by)
    values (
      v_org_name,
      'ur-transport-eng-' || substr(md5(random()::text), 1, 5),
      'university',
      'Rwanda',
      'Kigali',
      v_owner_id
    )
    returning id into v_org_id;

    insert into public.organisation_members (org_id, user_id, role)
    values (v_org_id, v_owner_id, 'org_admin')
    on conflict (org_id, user_id) do nothing;

    raise notice 'Created organisation %', v_org_name;
  else
    raise notice 'Using existing organisation %', v_org_name;
  end if;

  -- --- Project -----------------------------------------------------------
  select id into v_project_id
    from public.projects
   where org_id = v_org_id and code = 'TE80764-KN';

  if v_project_id is not null then
    raise exception
      'A project with code TE80764-KN already exists in this organisation (id %). Delete it first, or change the code in this script, to avoid creating a duplicate.',
      v_project_id;
  end if;

  insert into public.projects (
    org_id, name, code, description, client_name, objectives, study_type, status,
    study_area_name, centroid, manager_id, created_by, template_key, metadata
  ) values (
    v_org_id,
    'Kanogo–Nyabugogo Corridor Transit Study',
    'TE80764-KN',
    'An empirical field study establishing actual passenger demand along the Kanogo–Nyabugogo corridor, and assessing the operational viability of rerouting certain bus routes via the upper road (DBL) as opposed to the lower road. The study compares passenger access, traffic conditions, travel time, efficiency, delays, transfer penalties and walking penalties between the two alignments, and develops viable route configurations for comparison.',
    'Ecofleet',
    array[
      'Establish stop-level passenger demand through boarding and alighting counts, including time-of-day variation across AM peak, PM peak and off-peak periods.',
      'Measure directional passenger flows and construct passenger load profiles for each study route.',
      'Compare accessibility on the lower road with accessibility on the upper road (DBL), particularly around Sopetrade, Péage and Muhima.',
      'Assess road traffic conditions and collect travel-time observations along both alignments.',
      'Assess the operational impacts of diverting selected routes via DBL, including efficiency, delays, transfer penalties and walking penalties.',
      'Develop viable route configurations and compare them on passenger demand, route coverage, access and operational efficiency.',
      'Produce a comprehensive technical research report for Ecofleet senior management with evidence-based recommendations.'
    ],
    'transit_corridor_study',
    'planning',
    'Kanogo–Nyabugogo corridor, Kigali',
    v_placeholder,
    v_owner_id,
    v_owner_id,
    'kanogo_nyabugogo_corridor',
    jsonb_build_object(
      'academic', jsonb_build_object(
        'moduleCode', 'TE80764',
        'moduleName', 'Transport Project Design (Annual Pattern)',
        'programme', 'Y4 TRE',
        'academicYear', '2026–2027',
        'semester', 'I',
        'classSize', 29,
        'groupCount', 5
      ),
      'keyAccessPoints', jsonb_build_array(
        'Sopetrade', 'Péage', 'Rond-Point (Lon Point)', 'Muhima', 'Nyabugogo'
      ),
      'observation', jsonb_build_object(
        'durationDescription', 'One week of observation, as specified in the assignment brief.',
        'periodsRequired', jsonb_build_array('am_peak', 'pm_peak', 'off_peak'),
        'periodTimesConfigured', false,
        'periodTimesNote',
          'The assignment brief specifies AM peak, PM peak and off-peak observation but does not state the clock times each period covers. Set them in Project Settings before fieldwork so observations are attributed correctly.'
      ),
      'externalReferences', jsonb_build_array(
        jsonb_build_object(
          'name', 'Ecofleet route and live bus tracking website',
          'url', 'https://bisi.ecofleet.rw',
          'purpose', 'Students are instructed to look up their group''s route, stops and alignment before and during reconnaissance.',
          'integrationStatus', 'reference_only',
          'note', 'Traffix does not read from this site. No public API has been confirmed and no authorised data-access method has been established, so route and stop records are created manually or imported from GeoJSON.'
        )
      ),
      'deliverable', jsonb_build_object(
        'title', 'Comprehensive Technical Research Report',
        'audience', 'Ecofleet senior management',
        'requiredSections', jsonb_build_array(
          'Methodology and mobilisation plan, including survey design, sampling and team deployment',
          'Demand, accessibility and traffic findings, including lower versus DBL alignment comparison',
          'Comparative scenario evaluation, including baseline versus alternative route options',
          'Evidence-based recommendations, including prioritised route adjustments and implementation steps'
        )
      ),
      'seededAt', now()
    )
  )
  returning id into v_project_id;

  insert into public.project_members (project_id, user_id, role, added_by)
  values (v_project_id, v_owner_id, 'project_manager', v_owner_id)
  on conflict (project_id, user_id) do nothing;

  raise notice 'Created project % (TE80764-KN)', v_project_id;

  -- --- Groups, routes, alignments and stops -------------------------------
  for r in select * from jsonb_array_elements(v_groups) as g(spec)
  loop
    -- Route
    insert into public.routes (
      project_id, route_number, name, origin_name, destination_name,
      direction, operator_name, source, source_note, created_by, metadata
    ) values (
      v_project_id,
      r.spec ->> 'route_number',
      r.spec ->> 'route_name',
      r.spec ->> 'origin',
      r.spec ->> 'destination',
      'bidirectional',
      'Ecofleet',
      'manual',
      'Route identity and place sequence created from the assignment brief. The alignment geometry and stop coordinates must be established during reconnaissance — they are not supplied by this seed.',
      v_owner_id,
      jsonb_build_object('templateSequence', r.spec -> 'places')
    )
    returning id into v_route_id;

    -- Two alignments, both WITHOUT geometry.
    insert into public.route_alignments
      (route_id, project_id, name, kind, direction, description, is_active, source, created_by)
    values
      (v_route_id, v_project_id, 'Lower road (existing)', 'baseline', 'outbound',
       'The alignment currently in service, following the lower road. Draw or import the geometry during reconnaissance.',
       true, 'manual', v_owner_id),
      (v_route_id, v_project_id, 'Upper road (DBL) — proposed', 'alternative', 'outbound',
       'Proposed alternative alignment via the upper road (DBL). Draw or import the geometry during reconnaissance, then compare against the baseline in Scenario Evaluation.',
       false, 'manual', v_owner_id);

    -- Stops for each named place, at the placeholder position.
    v_seq := 0;
    v_stop_count := jsonb_array_length(r.spec -> 'places');

    for v_place in select jsonb_array_elements_text(r.spec -> 'places')
    loop
      v_seq := v_seq + 1;

      insert into public.stops (
        project_id, code, name, kind, location, created_by, notes, metadata
      ) values (
        v_project_id,
        (r.spec ->> 'route_number') || '-' || lpad(v_seq::text, 2, '0'),
        v_place,
        case when v_seq = 1 or v_seq = v_stop_count then 'terminal' else 'bus_stop' end,
        v_placeholder,
        v_owner_id,
        'Created from the assignment brief. The position is a placeholder: move this stop to its surveyed location during reconnaissance.',
        jsonb_build_object(
          'needsPositioning', true,
          'source', 'assignment_brief',
          'templateRoute', r.spec ->> 'route_number',
          'templateSequence', v_seq
        )
      )
      on conflict (project_id, code) do update set name = excluded.name
      returning id into v_stop_id;

      -- Outbound sequence, and the reverse for inbound.
      insert into public.route_stops
        (route_id, project_id, stop_id, direction, stop_sequence)
      values
        (v_route_id, v_project_id, v_stop_id, 'outbound', v_seq),
        (v_route_id, v_project_id, v_stop_id, 'inbound', v_stop_count - v_seq + 1)
      on conflict do nothing;
    end loop;

    -- Group
    insert into public.survey_groups
      (project_id, name, label, planned_size, colour, description)
    values (
      v_project_id,
      r.spec ->> 'name',
      r.spec ->> 'label',
      (r.spec ->> 'size')::integer,
      r.spec ->> 'colour',
      'Survey team for route ' || (r.spec ->> 'route_number') ||
      '. Membership is assigned by the lecturer — these must be the same groups formed for Construction Planning and Equipment Management.'
    )
    returning id into v_group_id;

    raise notice '  Group % · route % · % stops',
      r.spec ->> 'name', r.spec ->> 'route_number', v_stop_count;
  end loop;

  -- --- Scenarios ----------------------------------------------------------
  insert into public.scenarios
    (project_id, name, code, description, is_baseline, assumptions, created_by)
  values (
    v_project_id,
    'Baseline — existing lower road',
    'BASE',
    'Current service pattern with all study routes following the lower road. The reference against which alternatives are compared.',
    true,
    '{}'::jsonb,
    v_owner_id
  );

  insert into public.scenarios
    (project_id, name, code, description, is_baseline, assumptions, created_by)
  values (
    v_project_id,
    'Alternative — selected routes via DBL',
    'ALT-DBL',
    'Selected routes diverted via the upper road (DBL). Choose which routes to divert and which stops each serves, then record the operational and behavioural assumptions the comparison depends on.',
    false,
    '{}'::jsonb,
    v_owner_id
  );

  -- --- Audit --------------------------------------------------------------
  insert into public.audit_logs
    (project_id, org_id, actor_id, action, entity_type, entity_id, summary, detail)
  values (
    v_project_id, v_org_id, v_owner_id,
    'project.seeded', 'project', v_project_id,
    'Seeded the Kanogo–Nyabugogo Corridor Transit Study from the assignment brief',
    jsonb_build_object(
      'groups', 5,
      'routes', 5,
      'alignments', 10,
      'scenarios', 2,
      'note', 'No student names, route geometry, stop coordinates or observations were created. All of those come from the project team and from fieldwork.'
    )
  );

  raise notice '';
  raise notice '=== Seed complete ===';
  raise notice 'Project id: %', v_project_id;
  raise notice '';
  raise notice 'Next steps:';
  raise notice '  1. Project Settings -> set the survey period clock times.';
  raise notice '  2. Members -> invite the 29 students and assign them to G1..G5.';
  raise notice '  3. Survey Management -> create instruments from templates and publish them.';
  raise notice '  4. Transport Network -> position the stops and import the alignment geometry.';
  raise notice '  5. Survey Management -> assign surveys to each group to generate fieldwork tasks.';
  raise notice '';
  raise notice 'Every stop currently holds a placeholder position and is excluded from';
  raise notice 'accessibility analysis until moved. No observations exist: all figures';
  raise notice 'in this platform come from fieldwork.';
end $$;
