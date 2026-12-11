import "server-only";

/**
 * Server-side data access.
 *
 * Keeping queries here rather than inside page components means the select
 * lists, joins and geometry conversions live in one place, and a page reads as
 * a description of its layout rather than a pile of query builders.
 *
 * Every function here uses the RLS-respecting server client, so a caller
 * cannot read across projects regardless of what it asks for.
 *
 * GEOMETRY
 * --------
 * PostGIS geometry columns come back from the REST API as WKB hex, which is
 * not useful in the browser. Where geometry is needed, these queries select it
 * through the database functions declared in the `geojson_views` migration, which return
 * GeoJSON.
 */

import { createClient } from "../supabase/server.js";

/* -------------------------------------------------------------------------- */
/* Transport network                                                          */
/* -------------------------------------------------------------------------- */

export async function getRoutes(projectId) {
  const supabase = await createClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("routes")
    .select(
      `id, route_number, name, description, origin_name, destination_name,
       direction, operator_name, headway_minutes, vehicle_capacity, source,
       source_note, metadata, created_at,
       route_alignments(id, name, kind, direction, length_m, is_active, source, description)`
    )
    .eq("project_id", projectId)
    .order("route_number");

  if (error) {
    console.error("[traffix] getRoutes", error.message);
    return [];
  }
  return data ?? [];
}

export async function getRoute(projectId, routeId) {
  const supabase = await createClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("routes")
    .select(
      `id, project_id, route_number, name, description, origin_name,
       destination_name, direction, operator_name, headway_minutes,
       vehicle_capacity, source, source_note, metadata, created_at,
       route_alignments(id, name, kind, direction, length_m, is_active, source, description, metadata)`
    )
    .eq("project_id", projectId)
    .eq("id", routeId)
    .maybeSingle();

  if (error || !data) return null;
  return data;
}

/**
 * Stops for a project, with their coordinates as plain numbers.
 *
 * Uses the `stops_geojson` view so the point geometry arrives
 * as usable longitude and latitude rather than WKB.
 */
export async function getStops(projectId, { routeId = null } = {}) {
  const supabase = await createClient();
  if (!supabase) return [];

  let query = supabase
    .from("stops_geojson")
    .select(
      `id, code, name, kind, road_name, corridor_side, zone_id, has_shelter,
       has_seating, has_signage, is_accessible, notes, lon, lat, location`
    )
    .eq("project_id", projectId)
    .order("code");

  const { data, error } = await query;
  if (error) {
    console.error("[traffix] getStops", error.message);
    return [];
  }

  let stops = data ?? [];

  // Narrow to one route's stops when asked. Done as a second query rather than
  // a join so that the stop list itself stays cacheable per project.
  if (routeId) {
    const { data: links } = await supabase
      .from("route_stops")
      .select("stop_id, stop_sequence, direction, cumulative_distance_m, alignment_id, is_timing_point")
      .eq("route_id", routeId)
      .order("stop_sequence");

    const byStop = new Map((links ?? []).map((l) => [l.stop_id, l]));
    stops = stops
      .filter((s) => byStop.has(s.id))
      .map((s) => ({ ...s, ...byStop.get(s.id) }))
      .sort((a, b) => (a.stop_sequence ?? 0) - (b.stop_sequence ?? 0));
  }

  return stops;
}

/** Ordered stop sequence for a route, with stop detail joined. */
export async function getRouteStops(projectId, routeId, { direction = null } = {}) {
  const supabase = await createClient();
  if (!supabase) return [];

  let query = supabase
    .from("route_stops")
    .select(
      `id, stop_sequence, direction, cumulative_distance_m, dwell_seconds,
       is_timing_point, alignment_id, notes,
       stops!inner(id, code, name, kind, road_name, corridor_side, zone_id,
                   has_shelter, has_seating, has_signage, is_accessible)`
    )
    .eq("project_id", projectId)
    .eq("route_id", routeId)
    .order("stop_sequence");

  if (direction) query = query.eq("direction", direction);

  const { data, error } = await query;
  if (error) {
    console.error("[traffix] getRouteStops", error.message);
    return [];
  }

  return (data ?? []).map((row) => ({
    routeStopId: row.id,
    stopSequence: row.stop_sequence,
    direction: row.direction,
    cumulativeDistanceM: row.cumulative_distance_m,
    dwellSeconds: row.dwell_seconds,
    isTimingPoint: row.is_timing_point,
    alignmentId: row.alignment_id,
    notes: row.notes,
    ...row.stops,
  }));
}

/** Route alignments with GeoJSON paths, for the map. */
export async function getAlignmentsGeoJson(projectId, { routeId = null } = {}) {
  const supabase = await createClient();
  if (!supabase) return [];

  let query = supabase
    .from("route_alignments_geojson")
    .select("id, route_id, name, kind, direction, length_m, is_active, description, path")
    .eq("project_id", projectId);

  if (routeId) query = query.eq("route_id", routeId);

  const { data, error } = await query;
  if (error) {
    console.error("[traffix] getAlignmentsGeoJson", error.message);
    return [];
  }
  return data ?? [];
}

export async function getZones(projectId) {
  const supabase = await createClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("zones_geojson")
    .select(
      "id, code, name, zone_level, population, population_source, population_year, lon, lat, centroid, boundary"
    )
    .eq("project_id", projectId)
    .order("code");

  if (error) {
    console.error("[traffix] getZones", error.message);
    return [];
  }
  return data ?? [];
}

export async function getRoadSegments(projectId) {
  const supabase = await createClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("road_segments")
    .select(
      "id, code, name, road_name, from_stop_id, to_stop_id, length_m, lanes, speed_limit_kph, corridor_side"
    )
    .eq("project_id", projectId)
    .order("code");

  if (error) return [];
  return data ?? [];
}

/* -------------------------------------------------------------------------- */
/* Groups and members                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Survey groups with their membership and route assignment.
 *
 * `planned_size` comes from the study plan; the actual member count comes from
 * accepted memberships. Both are returned so the project manager can see
 * staffing gaps before fieldwork starts.
 */
export async function getSurveyGroups(projectId) {
  const supabase = await createClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("survey_groups")
    .select(
      `id, name, label, description, planned_size, leader_id, colour, created_at,
       group_members(id, user_id, is_leader, added_at,
                     profiles(id, full_name, email, external_ref))`
    )
    .eq("project_id", projectId)
    .order("name");

  if (error) {
    console.error("[traffix] getSurveyGroups", error.message);
    return [];
  }

  // Resolve each group's route through its survey assignments.
  const { data: assignments } = await supabase
    .from("survey_assignments")
    .select("group_id, route_id, routes(id, route_number, name, origin_name, destination_name)")
    .eq("project_id", projectId);

  const routesByGroup = new Map();
  for (const a of assignments ?? []) {
    if (!a.group_id || !a.routes) continue;
    if (!routesByGroup.has(a.group_id)) routesByGroup.set(a.group_id, new Map());
    routesByGroup.get(a.group_id).set(a.routes.id, a.routes);
  }

  const { data: invitations } = await supabase
    .from("project_invitations")
    .select("group_id, email, role, accepted_at")
    .eq("project_id", projectId)
    .is("accepted_at", null);

  const pendingByGroup = new Map();
  for (const inv of invitations ?? []) {
    if (!inv.group_id) continue;
    pendingByGroup.set(inv.group_id, (pendingByGroup.get(inv.group_id) ?? 0) + 1);
  }

  return (data ?? []).map((g) => {
    const members = (g.group_members ?? []).map((m) => ({
      membershipId: m.id,
      userId: m.user_id,
      isLeader: m.is_leader,
      addedAt: m.added_at,
      fullName: m.profiles?.full_name ?? null,
      email: m.profiles?.email ?? null,
      externalRef: m.profiles?.external_ref ?? null,
    }));

    return {
      id: g.id,
      name: g.name,
      label: g.label,
      description: g.description,
      plannedSize: g.planned_size,
      leaderId: g.leader_id,
      colour: g.colour,
      members,
      memberCount: members.length,
      pendingInvitations: pendingByGroup.get(g.id) ?? 0,
      routes: [...(routesByGroup.get(g.id)?.values() ?? [])],
    };
  });
}

export async function getProjectMembers(projectId) {
  const supabase = await createClient();
  if (!supabase) return [];

  // The embed names the foreign key explicitly. project_members has TWO
  // foreign keys to profiles — `user_id` and `added_by` — so a bare
  // `profiles(...)` is ambiguous and PostgREST refuses the request outright.
  const { data, error } = await supabase
    .from("project_members")
    .select(
      "id, role, added_at, user_id, profiles!project_members_user_id_fkey(id, full_name, email, job_title, external_ref)"
    )
    .eq("project_id", projectId);

  if (error) return [];

  return (data ?? []).map((m) => ({
    membershipId: m.id,
    userId: m.user_id,
    role: m.role,
    addedAt: m.added_at,
    fullName: m.profiles?.full_name ?? null,
    email: m.profiles?.email ?? null,
    jobTitle: m.profiles?.job_title ?? null,
    externalRef: m.profiles?.external_ref ?? null,
  }));
}

export async function getPendingInvitations(projectId) {
  const supabase = await createClient();
  if (!supabase) return [];

  const { data } = await supabase
    .from("project_invitations")
    .select("id, email, role, group_id, expires_at, created_at, survey_groups(name, label)")
    .eq("project_id", projectId)
    .is("accepted_at", null)
    .order("created_at", { ascending: false });

  return data ?? [];
}

/* -------------------------------------------------------------------------- */
/* Survey instruments                                                         */
/* -------------------------------------------------------------------------- */

export async function getInstruments(projectId) {
  const supabase = await createClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("survey_instruments")
    .select(
      `id, title, description, instructions, survey_type, version, is_published,
       applicable_route_ids, applicable_stop_ids, applicable_periods, settings, created_at,
       survey_questions(id, code, label, help_text, question_type, unit, is_required,
                        display_order, options, validation, visible_when, maps_to)`
    )
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("[traffix] getInstruments", error.message);
    return [];
  }

  return (data ?? []).map((i) => ({
    ...i,
    survey_questions: [...(i.survey_questions ?? [])].sort(
      (a, b) => (a.display_order ?? 0) - (b.display_order ?? 0)
    ),
  }));
}

export async function getInstrument(projectId, instrumentId) {
  const instruments = await getInstruments(projectId);
  return instruments.find((i) => i.id === instrumentId) ?? null;
}

/* -------------------------------------------------------------------------- */
/* Fieldwork                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Fieldwork tasks.
 *
 * RLS already narrows a surveyor to their own and their group's tasks, so no
 * extra filtering is needed here — asking for all tasks returns only what the
 * caller may see.
 */
export async function getFieldworkTasks(projectId, { assigneeId = null, status = null } = {}) {
  const supabase = await createClient();
  if (!supabase) return [];

  let query = supabase
    .from("fieldwork_tasks")
    .select(
      `id, title, instructions, status, scheduled_date, scheduled_start, scheduled_end,
       period, direction, target_count, submitted_count, started_at, completed_at, created_at,
       assignee_id, group_id, route_id, alignment_id, stop_id, segment_id, instrument_id,
       survey_instruments(id, title, survey_type, is_published),
       routes(id, route_number, name),
       survey_groups(id, name, label, colour),
       stops(id, code, name),
       profiles!fieldwork_tasks_assignee_id_fkey(id, full_name, email)`
    )
    .eq("project_id", projectId)
    .order("scheduled_date", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false });

  if (assigneeId) query = query.eq("assignee_id", assigneeId);
  if (status) query = query.eq("status", status);

  const { data, error } = await query;
  if (error) {
    console.error("[traffix] getFieldworkTasks", error.message);
    return [];
  }
  return data ?? [];
}

export async function getFieldworkTask(projectId, taskId) {
  const tasks = await getFieldworkTasks(projectId);
  return tasks.find((t) => t.id === taskId) ?? null;
}

export async function getSurveyAssignments(projectId) {
  const supabase = await createClient();
  if (!supabase) return [];

  const { data } = await supabase
    .from("survey_assignments")
    .select(
      `id, direction, period, scheduled_start, scheduled_end, target_count, instructions, created_at,
       survey_instruments(id, title, survey_type),
       survey_groups(id, name, label, colour),
       routes(id, route_number, name)`
    )
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });

  return data ?? [];
}

/* -------------------------------------------------------------------------- */
/* Observations                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Observations with their typed payload, shaped for the analysis modules.
 *
 * `surveyType` decides which child table is joined. The analysis modules
 * accept either a flat row or `{ ...envelope, payload }`, and this returns the
 * latter.
 */
export async function getObservations(
  projectId,
  {
    surveyType = null,
    routeIds = null,
    directions = null,
    periods = null,
    statuses = null,
    dateFrom = null,
    dateTo = null,
    limit = 5000,
  } = {}
) {
  const supabase = await createClient();
  if (!supabase) return [];

  const childSelect = {
    boarding_alighting:
      "boarding_alighting_observations(route_id, stop_id, direction, stop_sequence, boardings, alightings, observed_load, arriving_load, vehicle_ref, run_ref, arrival_time, departure_time, dwell_seconds, passengers_denied)",
    passenger_od:
      "od_observations(route_id, origin_stop_id, destination_stop_id, origin_zone_id, destination_zone_id, origin_label, destination_label, boarded_stop_id, alighted_stop_id, trip_purpose, access_mode, egress_mode, access_walk_m, egress_walk_m, transfers, fare_paid, trip_frequency, weight)",
    travel_behaviour:
      "od_observations(route_id, origin_stop_id, destination_stop_id, origin_zone_id, destination_zone_id, origin_label, destination_label, trip_purpose, access_mode, egress_mode, access_walk_m, egress_walk_m, transfers, fare_paid, trip_frequency, weight)",
    speed_delay:
      "speed_delay_observations(route_id, alignment_id, segment_id, from_stop_id, to_stop_id, direction, run_ref, segment_sequence, travel_time_s, running_time_s, stopped_time_s, distance_m, distance_source, stop_count, signal_delay_s, congestion_delay_s, boarding_delay_s, other_delay_s, delay_cause, start_time, end_time)",
    traffic_volume:
      "traffic_volume_observations(segment_id, stop_id, direction, interval_start, interval_minutes, class_counts, total_vehicles, turning_movements, approach_name, weather)",
  };
  childSelect.classified_count = childSelect.traffic_volume;
  childSelect.turning_movement = childSelect.traffic_volume;

  const child = surveyType ? (childSelect[surveyType] ?? "") : "";

  let query = supabase
    .from("survey_observations")
    .select(
      `id, survey_type, status, observed_at, observed_date, observed_time, uploaded_at,
       route_id, alignment_id, stop_id, segment_id, direction, period, group_id,
       recorded_by, task_id, instrument_id, answers, notes, collected_offline,
       device_id, review_note, reviewed_at,
       routes(id, route_number, name),
       stops(id, code, name, corridor_side),
       survey_groups(id, name, label),
       profiles!survey_observations_recorded_by_fkey(id, full_name, email)
       ${child ? `, ${child}` : ""}`
    )
    .eq("project_id", projectId)
    .order("observed_at", { ascending: true })
    .limit(limit);

  if (surveyType) query = query.eq("survey_type", surveyType);
  if (routeIds?.length) query = query.in("route_id", routeIds);
  if (directions?.length) query = query.in("direction", directions);
  if (periods?.length) query = query.in("period", periods);
  if (statuses?.length) query = query.in("status", statuses);
  if (dateFrom) query = query.gte("observed_date", dateFrom);
  if (dateTo) query = query.lte("observed_date", dateTo);

  const { data, error } = await query;
  if (error) {
    console.error("[traffix] getObservations", error.message);
    return [];
  }

  // Flatten into the shape the analysis modules expect.
  const childKeys = [
    "boarding_alighting_observations",
    "od_observations",
    "speed_delay_observations",
    "traffic_volume_observations",
  ];

  return (data ?? []).map((row) => {
    let payload = null;
    for (const key of childKeys) {
      if (row[key]) {
        payload = Array.isArray(row[key]) ? row[key][0] : row[key];
        break;
      }
    }

    return {
      ...row,
      observation_id: row.id,
      route_number: row.routes?.route_number ?? null,
      stop_code: row.stops?.code ?? null,
      stop_name: row.stops?.name ?? null,
      corridor_side: row.stops?.corridor_side ?? null,
      group_name: row.survey_groups?.name ?? null,
      recorded_by_name: row.profiles?.full_name ?? null,
      payload: payload ?? {},
    };
  });
}

/**
 * Observations enriched with the stop chainage for their route.
 *
 * Load profiles and demand-along-route charts need `cumulative_distance_m`,
 * which lives on `route_stops` rather than on the observation. Joining it here
 * keeps that detail out of the analysis modules.
 */
export async function getObservationsWithChainage(projectId, options = {}) {
  const [observations, routeStops] = await Promise.all([
    getObservations(projectId, options),
    getAllRouteStops(projectId),
  ]);

  const chainage = new Map();
  for (const rs of routeStops) {
    chainage.set(`${rs.route_id}|${rs.direction}|${rs.stop_id}`, rs.cumulative_distance_m);
    // Fallback key without direction, for bidirectional configurations.
    const loose = `${rs.route_id}|${rs.stop_id}`;
    if (!chainage.has(loose)) chainage.set(loose, rs.cumulative_distance_m);
  }

  return observations.map((o) => {
    const routeId = o.payload?.route_id ?? o.route_id;
    const stopId = o.payload?.stop_id ?? o.stop_id;
    const direction = o.payload?.direction ?? o.direction;
    const exact = chainage.get(`${routeId}|${direction}|${stopId}`);
    const loose = chainage.get(`${routeId}|${stopId}`);
    return {
      ...o,
      cumulative_distance_m: exact ?? loose ?? null,
    };
  });
}

async function getAllRouteStops(projectId) {
  const supabase = await createClient();
  if (!supabase) return [];
  const { data } = await supabase
    .from("route_stops")
    .select("route_id, stop_id, direction, stop_sequence, cumulative_distance_m")
    .eq("project_id", projectId);
  return data ?? [];
}

/** Counts by survey type and review status, for the data management overview. */
export async function getObservationSummary(projectId) {
  const supabase = await createClient();
  if (!supabase) return { total: 0, byType: {}, byStatus: {}, offlineCount: 0 };

  const { data, error } = await supabase
    .from("survey_observations")
    .select("survey_type, status, collected_offline")
    .eq("project_id", projectId);

  if (error) return { total: 0, byType: {}, byStatus: {}, offlineCount: 0 };

  const byType = {};
  const byStatus = {};
  let offlineCount = 0;

  for (const row of data ?? []) {
    byType[row.survey_type] = (byType[row.survey_type] ?? 0) + 1;
    byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
    if (row.collected_offline) offlineCount += 1;
  }

  return { total: (data ?? []).length, byType, byStatus, offlineCount };
}

/* -------------------------------------------------------------------------- */
/* Data quality                                                               */
/* -------------------------------------------------------------------------- */

export async function getValidationIssues(
  projectId,
  { status = "open", severity = null, limit = 500 } = {}
) {
  const supabase = await createClient();
  if (!supabase) return [];

  let query = supabase
    .from("survey_validation_issues")
    .select(
      `id, rule_code, severity, status, field_path, message, details, raised_at,
       resolved_at, resolution_note, observation_id,
       survey_observations(id, survey_type, observed_at, observed_date, status,
                           routes(route_number), stops(code, name),
                           profiles!survey_observations_recorded_by_fkey(full_name))`
    )
    .eq("project_id", projectId)
    .order("severity", { ascending: true })
    .order("raised_at", { ascending: false })
    .limit(limit);

  if (status) query = query.eq("status", status);
  if (severity) query = query.eq("severity", severity);

  const { data, error } = await query;
  if (error) {
    console.error("[traffix] getValidationIssues", error.message);
    return [];
  }
  return data ?? [];
}

export async function getIssueSummary(projectId) {
  const supabase = await createClient();
  if (!supabase) return { open: 0, errors: 0, warnings: 0, byRule: {} };

  const { data } = await supabase
    .from("survey_validation_issues")
    .select("rule_code, severity, status")
    .eq("project_id", projectId)
    .eq("status", "open");

  const byRule = {};
  let errors = 0;
  let warnings = 0;

  for (const row of data ?? []) {
    byRule[row.rule_code] = (byRule[row.rule_code] ?? 0) + 1;
    if (row.severity === "error") errors += 1;
    if (row.severity === "warning") warnings += 1;
  }

  return { open: (data ?? []).length, errors, warnings, byRule };
}

export async function getCorrections(projectId, { limit = 200 } = {}) {
  const supabase = await createClient();
  if (!supabase) return [];

  const { data } = await supabase
    .from("observation_corrections")
    .select(
      `id, field_path, previous_value, new_value, reason, corrected_at, observation_id,
       profiles(full_name, email)`
    )
    .eq("project_id", projectId)
    .order("corrected_at", { ascending: false })
    .limit(limit);

  return data ?? [];
}

/* -------------------------------------------------------------------------- */
/* Analysis and scenarios                                                     */
/* -------------------------------------------------------------------------- */

export async function getAnalysisRuns(projectId, { kind = null, limit = 50 } = {}) {
  const supabase = await createClient();
  if (!supabase) return [];

  let query = supabase
    .from("analysis_runs")
    .select(
      `id, kind, label, parameters, assumptions, method_ref, status, confidence,
       observation_count, excluded_count, limitations, started_at, completed_at,
       scenario_id, profiles(full_name)`
    )
    .eq("project_id", projectId)
    .order("started_at", { ascending: false })
    .limit(limit);

  if (kind) query = query.eq("kind", kind);

  const { data } = await query;
  return data ?? [];
}

export async function getScenarios(projectId) {
  const supabase = await createClient();
  if (!supabase) return [];

  const { data } = await supabase
    .from("scenarios")
    .select(
      `id, name, code, description, is_baseline, assumptions, status, created_at,
       scenario_routes(id, route_id, alignment_id, served_stop_ids, dropped_stop_ids,
                       headway_minutes, notes,
                       routes(id, route_number, name),
                       route_alignments(id, name, kind, length_m))`
    )
    .eq("project_id", projectId)
    .order("is_baseline", { ascending: false })
    .order("created_at");

  return data ?? [];
}

export async function getReports(projectId) {
  const supabase = await createClient();
  if (!supabase) return [];

  const { data } = await supabase
    .from("reports")
    .select(
      "id, title, subtitle, audience, template_key, sections, status, run_ids, file_path, file_format, generated_at, created_at, profiles!reports_created_by_fkey(full_name)"
    )
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });

  return data ?? [];
}

export async function getAuditLog(projectId, { limit = 50 } = {}) {
  const supabase = await createClient();
  if (!supabase) return [];

  const { data } = await supabase
    .from("audit_logs")
    .select("id, action, entity_type, entity_id, summary, detail, occurred_at, profiles(full_name)")
    .eq("project_id", projectId)
    .order("occurred_at", { ascending: false })
    .limit(limit);

  return data ?? [];
}

/* -------------------------------------------------------------------------- */
/* Progress                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Fieldwork progress per group: tasks, submissions and outstanding work.
 *
 * This is what the project manager watches during the survey week, and what
 * the assignment dashboard is built around.
 */
export async function getGroupProgress(projectId) {
  const [groups, tasks, observations] = await Promise.all([
    getSurveyGroups(projectId),
    getFieldworkTasks(projectId),
    getObservationSummary(projectId),
  ]);

  const tasksByGroup = new Map();
  for (const t of tasks) {
    if (!t.group_id) continue;
    if (!tasksByGroup.has(t.group_id)) tasksByGroup.set(t.group_id, []);
    tasksByGroup.get(t.group_id).push(t);
  }

  const groupProgress = groups.map((g) => {
    const groupTasks = tasksByGroup.get(g.id) ?? [];
    const submitted = groupTasks.reduce((acc, t) => acc + (t.submitted_count ?? 0), 0);
    const target = groupTasks.reduce((acc, t) => acc + (t.target_count ?? 0), 0);

    return {
      ...g,
      taskCount: groupTasks.length,
      tasksComplete: groupTasks.filter((t) => t.status === "complete").length,
      tasksInProgress: groupTasks.filter((t) => t.status === "in_progress").length,
      tasksNotStarted: groupTasks.filter((t) => t.status === "assigned").length,
      submittedCount: submitted,
      // Null rather than 0 when no target has been set: "no target" and
      // "target of zero" are different, and only one of them is a plan.
      targetCount: target > 0 ? target : null,
      completionShare: target > 0 ? Math.min(1, submitted / target) : null,
      staffingGap:
        g.plannedSize !== null ? g.plannedSize - g.memberCount - g.pendingInvitations : null,
    };
  });

  return { groups: groupProgress, observations, taskCount: tasks.length };
}
