"use server";

/**
 * Transport network Server Actions.
 */

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";

import { createClient } from "@/lib/supabase/server.js";
import { assertProjectCapability, recordAudit } from "@/lib/auth/guards.js";

function fieldErrors(error) {
  const out = {};
  for (const issue of error.issues ?? []) {
    const key = issue.path?.[0];
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
}

function str(v) {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
}

function num(v) {
  const s = str(v);
  if (s === null) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/* -------------------------------------------------------------------------- */
/* Routes                                                                     */
/* -------------------------------------------------------------------------- */

const routeSchema = z.object({
  routeNumber: z.string().trim().min(1, "Enter the route number").max(20),
  name: z.string().trim().min(2, "Enter a route name").max(200),
  originName: z.string().trim().max(200).nullable(),
  destinationName: z.string().trim().max(200).nullable(),
  direction: z.enum(["outbound", "inbound", "bidirectional", "loop"]),
  operatorName: z.string().trim().max(200).nullable(),
  // Nullable throughout: Traffix does not fill in an operational parameter
  // that has not been observed or supplied by the operator.
  vehicleCapacity: z.number().int().positive().nullable(),
  headwayMinutes: z.number().positive().nullable(),
  description: z.string().trim().max(2000).nullable(),
});

export async function createRouteAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  if (!projectId) return { error: "No project was specified" };

  try {
    await assertProjectCapability(projectId, "network.edit");
  } catch (e) {
    return { error: e.message };
  }

  const parsed = routeSchema.safeParse({
    routeNumber: formData.get("routeNumber"),
    name: formData.get("name"),
    originName: str(formData.get("originName")),
    destinationName: str(formData.get("destinationName")),
    direction: str(formData.get("direction")) ?? "bidirectional",
    operatorName: str(formData.get("operatorName")),
    vehicleCapacity: num(formData.get("vehicleCapacity")),
    headwayMinutes: num(formData.get("headwayMinutes")),
    description: str(formData.get("description")),
  });

  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };

  const supabase = await createClient();
  const input = parsed.data;

  const { data: route, error } = await supabase
    .from("routes")
    .insert({
      project_id: projectId,
      route_number: input.routeNumber,
      name: input.name,
      origin_name: input.originName,
      destination_name: input.destinationName,
      direction: input.direction,
      operator_name: input.operatorName,
      vehicle_capacity: input.vehicleCapacity,
      headway_minutes: input.headwayMinutes,
      description: input.description,
      source: "manual",
    })
    .select("id, route_number")
    .single();

  if (error) {
    if (error.code === "23505" || error.message?.includes("duplicate")) {
      return {
        fieldErrors: {
          routeNumber: `Route ${input.routeNumber} already exists in this direction`,
        },
      };
    }
    return { error: `The route could not be created: ${error.message}` };
  }

  // Every route gets a baseline alignment to hold its geometry. Created
  // without a path: the engineer draws or imports the real one.
  await supabase.from("route_alignments").insert({
    route_id: route.id,
    project_id: projectId,
    name: "Baseline alignment",
    kind: "baseline",
    direction: input.direction === "inbound" ? "inbound" : "outbound",
    is_active: true,
    description:
      "Created with the route. Draw or import the geometry to establish the route length and stop chainage.",
    source: "manual",
  });

  await recordAudit({
    projectId,
    action: "route.created",
    entityType: "route",
    entityId: route.id,
    summary: `Created route ${route.route_number}`,
  });

  revalidatePath(`/projects/${projectId}/network`);
  redirect(`/projects/${projectId}/network/routes/${route.id}`);
}

export async function updateRouteAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const routeId = str(formData.get("routeId"));
  if (!projectId || !routeId) return { error: "No route was specified" };

  try {
    await assertProjectCapability(projectId, "network.edit");
  } catch (e) {
    return { error: e.message };
  }

  const supabase = await createClient();

  const { error } = await supabase
    .from("routes")
    .update({
      name: str(formData.get("name")),
      origin_name: str(formData.get("originName")),
      destination_name: str(formData.get("destinationName")),
      operator_name: str(formData.get("operatorName")),
      vehicle_capacity: num(formData.get("vehicleCapacity")),
      headway_minutes: num(formData.get("headwayMinutes")),
      description: str(formData.get("description")),
    })
    .eq("id", routeId)
    .eq("project_id", projectId);

  if (error) return { error: `The route could not be updated: ${error.message}` };

  await recordAudit({
    projectId,
    action: "route.updated",
    entityType: "route",
    entityId: routeId,
    summary: "Updated route details",
  });

  revalidatePath(`/projects/${projectId}/network/routes/${routeId}`);
  return { success: true, message: "Route saved." };
}

/* -------------------------------------------------------------------------- */
/* Alignments                                                                 */
/* -------------------------------------------------------------------------- */

export async function createAlignmentAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const routeId = str(formData.get("routeId"));
  if (!projectId || !routeId) return { error: "No route was specified" };

  try {
    await assertProjectCapability(projectId, "network.edit");
  } catch (e) {
    return { error: e.message };
  }

  const name = str(formData.get("name"));
  if (!name) return { fieldErrors: { name: "Give the alignment a name" } };

  const supabase = await createClient();

  const { data, error } = await supabase
    .from("route_alignments")
    .insert({
      route_id: routeId,
      project_id: projectId,
      name,
      kind: str(formData.get("kind")) ?? "alternative",
      direction: str(formData.get("direction")) ?? "outbound",
      description: str(formData.get("description")),
      is_active: false,
      source: "manual",
    })
    .select("id")
    .single();

  if (error) return { error: `The alignment could not be created: ${error.message}` };

  await recordAudit({
    projectId,
    action: "alignment.created",
    entityType: "route_alignment",
    entityId: data.id,
    summary: `Created alignment "${name}"`,
  });

  revalidatePath(`/projects/${projectId}/network/routes/${routeId}`);
  return { success: true, message: `Created "${name}". Import or draw its geometry next.` };
}

/**
 * Import a GeoJSON LineString as an alignment path.
 *
 * Delegates to `import_alignment_geojson`, which validates the geometry,
 * stores it, and recomputes the chainage of every stop on the alignment in one
 * transaction. Doing the work in the database keeps the geometry handling in
 * PostGIS rather than reimplementing line merging in JavaScript.
 */
export async function importAlignmentGeoJsonAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const alignmentId = str(formData.get("alignmentId"));
  const routeId = str(formData.get("routeId"));

  if (!projectId || !alignmentId) {
    return { error: "No alignment was specified" };
  }

  try {
    await assertProjectCapability(projectId, "network.import");
  } catch (e) {
    return { error: e.message };
  }

  // Accept either a pasted document or an uploaded file.
  let raw = str(formData.get("geojson"));
  const file = formData.get("geojsonFile");

  if (!raw && file && typeof file === "object" && "text" in file && file.size > 0) {
    if (file.size > 8 * 1024 * 1024) {
      return {
        error:
          "That file is larger than 8 MB. Simplify the geometry before importing — an alignment rarely needs more than a few thousand vertices.",
      };
    }
    raw = await file.text();
  }

  if (!raw) {
    return {
      fieldErrors: {
        geojson: "Paste a GeoJSON document or choose a file to upload",
      },
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      fieldErrors: {
        geojson:
          "That is not valid JSON. Check the file is a GeoJSON document and has not been truncated.",
      },
    };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("import_alignment_geojson", {
    p_alignment_id: alignmentId,
    p_geojson: parsed,
  });

  if (error) {
    // The database function raises readable messages for the common cases:
    // no LineString found, or a path made of disconnected segments.
    return { error: error.message };
  }

  await recordAudit({
    projectId,
    action: "alignment.geometry_imported",
    entityType: "route_alignment",
    entityId: alignmentId,
    summary: `Imported alignment geometry (${data?.vertexCount ?? "?"} vertices, ${data?.lengthM ?? "?"} m)`,
    detail: data ?? {},
  });

  revalidatePath(`/projects/${projectId}/network`);
  if (routeId) revalidatePath(`/projects/${projectId}/network/routes/${routeId}`);

  return {
    success: true,
    message: `Imported ${data?.vertexCount ?? 0} vertices. Alignment length ${
      data?.lengthM ? `${(Number(data.lengthM) / 1000).toFixed(2)} km` : "unknown"
    }. ${data?.stopsRechained ?? 0} stop${data?.stopsRechained === 1 ? "" : "s"} rechained.`,
    result: data,
  };
}

/** Mark one alignment as the active representation for its direction. */
export async function setActiveAlignmentAction(formData) {
  const projectId = str(formData.get("projectId"));
  const alignmentId = str(formData.get("alignmentId"));
  const routeId = str(formData.get("routeId"));
  const direction = str(formData.get("direction")) ?? "outbound";

  if (!projectId || !alignmentId || !routeId) return;

  await assertProjectCapability(projectId, "network.edit");
  const supabase = await createClient();

  // A unique partial index allows only one active alignment per direction, so
  // the current one is cleared first.
  await supabase
    .from("route_alignments")
    .update({ is_active: false })
    .eq("route_id", routeId)
    .eq("direction", direction);

  await supabase
    .from("route_alignments")
    .update({ is_active: true })
    .eq("id", alignmentId);

  await recordAudit({
    projectId,
    action: "alignment.activated",
    entityType: "route_alignment",
    entityId: alignmentId,
    summary: "Set the active alignment",
  });

  revalidatePath(`/projects/${projectId}/network/routes/${routeId}`);
}

/** Recompute stop chainage after stops have been moved. */
export async function recomputeChainageAction(formData) {
  const projectId = str(formData.get("projectId"));
  const alignmentId = str(formData.get("alignmentId"));
  const routeId = str(formData.get("routeId"));

  if (!projectId || !alignmentId) return;

  await assertProjectCapability(projectId, "network.edit");
  const supabase = await createClient();

  await supabase.rpc("recompute_route_stop_chainage", {
    p_alignment_id: alignmentId,
  });

  revalidatePath(`/projects/${projectId}/network/routes/${routeId}`);
}

/* -------------------------------------------------------------------------- */
/* Stops                                                                      */
/* -------------------------------------------------------------------------- */

const stopSchema = z.object({
  code: z.string().trim().min(1, "Enter a stop code").max(40),
  name: z.string().trim().min(1, "Enter a stop name").max(200),
  kind: z.enum([
    "bus_stop",
    "terminal",
    "interchange",
    "survey_point",
    "intersection",
    "landmark",
  ]),
  lon: z
    .number({ error: "Enter a longitude" })
    .min(-180, "Longitude must be between -180 and 180")
    .max(180, "Longitude must be between -180 and 180"),
  lat: z
    .number({ error: "Enter a latitude" })
    .min(-90, "Latitude must be between -90 and 90")
    .max(90, "Latitude must be between -90 and 90"),
  roadName: z.string().trim().max(200).nullable(),
  corridorSide: z.string().trim().max(60).nullable(),
});

export async function createStopAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  if (!projectId) return { error: "No project was specified" };

  try {
    await assertProjectCapability(projectId, "network.edit");
  } catch (e) {
    return { error: e.message };
  }

  const parsed = stopSchema.safeParse({
    code: formData.get("code"),
    name: formData.get("name"),
    kind: str(formData.get("kind")) ?? "bus_stop",
    lon: num(formData.get("lon")),
    lat: num(formData.get("lat")),
    roadName: str(formData.get("roadName")),
    corridorSide: str(formData.get("corridorSide")),
  });

  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };

  const supabase = await createClient();
  const input = parsed.data;

  const { data, error } = await supabase
    .from("stops")
    .insert({
      project_id: projectId,
      code: input.code,
      name: input.name,
      kind: input.kind,
      location: `SRID=4326;POINT(${input.lon} ${input.lat})`,
      road_name: input.roadName,
      corridor_side: input.corridorSide,
      has_shelter: triState(formData.get("hasShelter")),
      has_seating: triState(formData.get("hasSeating")),
      has_signage: triState(formData.get("hasSignage")),
      is_accessible: triState(formData.get("isAccessible")),
      notes: str(formData.get("notes")),
      metadata: {},
    })
    .select("id, code")
    .single();

  if (error) {
    if (error.code === "23505" || error.message?.includes("duplicate")) {
      return { fieldErrors: { code: `Stop code "${input.code}" is already in use` } };
    }
    return { error: `The stop could not be created: ${error.message}` };
  }

  await recordAudit({
    projectId,
    action: "stop.created",
    entityType: "stop",
    entityId: data.id,
    summary: `Created stop ${data.code}`,
  });

  revalidatePath(`/projects/${projectId}/network/stops`);
  return { success: true, message: `Created stop ${data.code}.` };
}

/**
 * Move a stop to its surveyed position.
 *
 * Clearing `needsPositioning` is the point of this action: until it is
 * cleared, the stop is excluded from accessibility analysis, so this is what
 * brings a template-created stop into the analysis.
 */
export async function positionStopAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const stopId = str(formData.get("stopId"));
  if (!projectId || !stopId) return { error: "No stop was specified" };

  try {
    await assertProjectCapability(projectId, "network.edit");
  } catch (e) {
    return { error: e.message };
  }

  const lon = num(formData.get("lon"));
  const lat = num(formData.get("lat"));

  if (lon === null || lat === null) {
    return { error: "Enter both a longitude and a latitude" };
  }
  if (lon < -180 || lon > 180 || lat < -90 || lat > 90) {
    return { error: "Those coordinates are outside the valid range" };
  }

  const supabase = await createClient();

  const { data: existing } = await supabase
    .from("stops")
    .select("metadata, code")
    .eq("id", stopId)
    .eq("project_id", projectId)
    .maybeSingle();

  const metadata = { ...(existing?.metadata ?? {}) };
  delete metadata.needsPositioning;
  metadata.positionedAt = new Date().toISOString();

  const { error } = await supabase
    .from("stops")
    .update({
      location: `SRID=4326;POINT(${lon} ${lat})`,
      metadata,
      road_name: str(formData.get("roadName")) ?? undefined,
      corridor_side: str(formData.get("corridorSide")) ?? undefined,
    })
    .eq("id", stopId)
    .eq("project_id", projectId);

  if (error) return { error: `The stop could not be moved: ${error.message}` };

  await recordAudit({
    projectId,
    action: "stop.positioned",
    entityType: "stop",
    entityId: stopId,
    summary: `Positioned stop ${existing?.code ?? stopId}`,
    detail: { lon, lat },
  });

  revalidatePath(`/projects/${projectId}/network/stops`);
  revalidatePath(`/projects/${projectId}/network`);

  return {
    success: true,
    message: `Stop ${existing?.code ?? ""} positioned. Recompute the route chainage to update the load profile.`,
  };
}

export async function updateStopAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const stopId = str(formData.get("stopId"));
  if (!projectId || !stopId) return { error: "No stop was specified" };

  try {
    await assertProjectCapability(projectId, "network.edit");
  } catch (e) {
    return { error: e.message };
  }

  const supabase = await createClient();

  const patch = {
    name: str(formData.get("name")),
    kind: str(formData.get("kind")) ?? "bus_stop",
    road_name: str(formData.get("roadName")),
    corridor_side: str(formData.get("corridorSide")),
    has_shelter: triState(formData.get("hasShelter")),
    has_seating: triState(formData.get("hasSeating")),
    has_signage: triState(formData.get("hasSignage")),
    is_accessible: triState(formData.get("isAccessible")),
    notes: str(formData.get("notes")),
  };

  const lon = num(formData.get("lon"));
  const lat = num(formData.get("lat"));
  if (lon !== null && lat !== null) {
    patch.location = `SRID=4326;POINT(${lon} ${lat})`;
  }

  const { error } = await supabase
    .from("stops")
    .update(patch)
    .eq("id", stopId)
    .eq("project_id", projectId);

  if (error) return { error: `The stop could not be updated: ${error.message}` };

  revalidatePath(`/projects/${projectId}/network/stops`);
  return { success: true, message: "Stop saved." };
}

/* -------------------------------------------------------------------------- */
/* Route stop sequence                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Replace a route's stop sequence for one direction.
 *
 * Takes the full ordered list and rewrites it, rather than patching
 * individual positions: a reorder touches every row after the moved stop, and
 * the unique constraint on (route, direction, alignment, sequence) makes an
 * in-place shuffle collide partway through.
 */
export async function setRouteStopsAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const routeId = str(formData.get("routeId"));
  const direction = str(formData.get("direction")) ?? "outbound";
  const alignmentId = str(formData.get("alignmentId"));

  if (!projectId || !routeId) return { error: "No route was specified" };

  try {
    await assertProjectCapability(projectId, "network.edit");
  } catch (e) {
    return { error: e.message };
  }

  const raw = str(formData.get("stopIds"));
  const stopIds = raw ? raw.split(",").map((s) => s.trim()).filter(Boolean) : [];

  const supabase = await createClient();

  // Clear the existing sequence for this direction and alignment.
  let del = supabase
    .from("route_stops")
    .delete()
    .eq("route_id", routeId)
    .eq("direction", direction);
  del = alignmentId ? del.eq("alignment_id", alignmentId) : del.is("alignment_id", null);

  const { error: deleteError } = await del;
  if (deleteError) {
    return { error: `The existing stop sequence could not be cleared: ${deleteError.message}` };
  }

  if (stopIds.length === 0) {
    revalidatePath(`/projects/${projectId}/network/routes/${routeId}`);
    return { success: true, message: "Stop sequence cleared." };
  }

  const rows = stopIds.map((stopId, index) => ({
    route_id: routeId,
    project_id: projectId,
    stop_id: stopId,
    alignment_id: alignmentId,
    direction,
    stop_sequence: index + 1,
  }));

  const { error } = await supabase.from("route_stops").insert(rows);
  if (error) {
    return { error: `The stop sequence could not be saved: ${error.message}` };
  }

  // Chainage depends on the sequence, so recompute it if geometry exists.
  if (alignmentId) {
    await supabase.rpc("recompute_route_stop_chainage", { p_alignment_id: alignmentId });
  }

  await recordAudit({
    projectId,
    action: "route.stops_reordered",
    entityType: "route",
    entityId: routeId,
    summary: `Set ${stopIds.length} stops for the ${direction} direction`,
  });

  revalidatePath(`/projects/${projectId}/network/routes/${routeId}`);
  return {
    success: true,
    message: `Saved ${stopIds.length} stop${stopIds.length === 1 ? "" : "s"} in order.`,
  };
}

/* -------------------------------------------------------------------------- */
/* Zones                                                                      */
/* -------------------------------------------------------------------------- */

export async function createZoneAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  if (!projectId) return { error: "No project was specified" };

  try {
    await assertProjectCapability(projectId, "network.edit");
  } catch (e) {
    return { error: e.message };
  }

  const code = str(formData.get("code"));
  const name = str(formData.get("name"));
  if (!code) return { fieldErrors: { code: "Enter a zone code" } };
  if (!name) return { fieldErrors: { name: "Enter a zone name" } };

  const population = num(formData.get("population"));
  const populationSource = str(formData.get("populationSource"));

  // A population figure without a citation is rejected rather than stored:
  // accessibility analysis refuses to report coverage from an unsourced
  // figure, so accepting one here would only create a silent dead end.
  if (population !== null && !populationSource) {
    return {
      fieldErrors: {
        populationSource:
          "A population figure needs its source recorded. Accessibility analysis will not report coverage from an uncited figure.",
      },
    };
  }

  const supabase = await createClient();
  const lon = num(formData.get("lon"));
  const lat = num(formData.get("lat"));

  const { data, error } = await supabase
    .from("zones")
    .insert({
      project_id: projectId,
      code,
      name,
      zone_level: str(formData.get("zoneLevel")),
      population,
      population_source: populationSource,
      population_year: num(formData.get("populationYear")),
      centroid:
        lon !== null && lat !== null ? `SRID=4326;POINT(${lon} ${lat})` : null,
    })
    .select("id, code")
    .single();

  if (error) {
    if (error.code === "23505") {
      return { fieldErrors: { code: `Zone code "${code}" is already in use` } };
    }
    return { error: `The zone could not be created: ${error.message}` };
  }

  await recordAudit({
    projectId,
    action: "zone.created",
    entityType: "zone",
    entityId: data.id,
    summary: `Created zone ${data.code}`,
  });

  revalidatePath(`/projects/${projectId}/network`);
  return { success: true, message: `Created zone ${data.code}.` };
}

/**
 * Tri-state checkbox value.
 *
 * "not surveyed" must stay distinct from "absent": an unchecked box on a stop
 * that was never visited is not evidence that the stop has no shelter.
 */
function triState(value) {
  if (value === "true" || value === "on") return true;
  if (value === "false") return false;
  return null;
}
