"use server";

/**
 * Scenario Server Actions.
 */

import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server.js";
import { assertProjectCapability, getCurrentUser, recordAudit } from "@/lib/auth/guards.js";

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

export async function createScenarioAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const name = str(formData.get("name"));

  if (!projectId) return { error: "No project was specified." };
  if (!name) return { fieldErrors: { name: "Give the scenario a name." } };

  try {
    await assertProjectCapability(projectId, "scenario.edit");
  } catch (e) {
    return { error: e.message };
  }

  const supabase = await createClient();
  const user = await getCurrentUser();
  const isBaseline = formData.get("isBaseline") === "on";

  // Only one baseline per project; a new one displaces the old.
  if (isBaseline) {
    await supabase
      .from("scenarios")
      .update({ is_baseline: false })
      .eq("project_id", projectId)
      .eq("is_baseline", true);
  }

  const { data, error } = await supabase
    .from("scenarios")
    .insert({
      project_id: projectId,
      name,
      code: str(formData.get("code")),
      description: str(formData.get("description")),
      is_baseline: isBaseline,
      assumptions: {},
      created_by: user.id,
    })
    .select("id, name")
    .single();

  if (error) {
    if (error.code === "23505") {
      return { fieldErrors: { name: "A scenario with that name already exists." } };
    }
    return { error: `The scenario could not be created: ${error.message}` };
  }

  await recordAudit({
    projectId,
    action: "scenario.created",
    entityType: "scenario",
    entityId: data.id,
    summary: `Created scenario "${data.name}"`,
  });

  revalidatePath(`/projects/${projectId}/scenarios`);
  return { success: true, message: `Created "${data.name}".`, scenarioId: data.id };
}

/**
 * Record an assumption on a scenario.
 *
 * Both a value and a source are required. An assumption without a source
 * cannot be judged by a reader, and the comparison engine labels any result
 * depending on it as estimated — so an unsourced one would weaken the result
 * while telling nobody why.
 */
export async function setScenarioAssumptionAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const scenarioId = str(formData.get("scenarioId"));
  const key = str(formData.get("key"));
  const value = str(formData.get("value"));
  const unit = str(formData.get("unit"));
  const source = str(formData.get("source"));

  if (!projectId || !scenarioId) return { error: "No scenario was specified." };
  if (!key) return { fieldErrors: { key: "Name the assumption." } };
  if (!value) return { fieldErrors: { value: "Give the assumed value." } };
  if (!source) {
    return {
      fieldErrors: {
        source:
          "Record where this value comes from. An assumption without a source cannot be assessed by anyone reading the comparison.",
      },
    };
  }

  try {
    await assertProjectCapability(projectId, "scenario.edit");
  } catch (e) {
    return { error: e.message };
  }

  const supabase = await createClient();

  const { data: scenario } = await supabase
    .from("scenarios")
    .select("assumptions, name")
    .eq("id", scenarioId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (!scenario) return { error: "That scenario no longer exists." };

  const numeric = Number(value);
  const assumptions = {
    ...(scenario.assumptions ?? {}),
    [key]: {
      value: Number.isFinite(numeric) ? numeric : value,
      unit: unit ?? null,
      source,
    },
  };

  const { error } = await supabase
    .from("scenarios")
    .update({ assumptions })
    .eq("id", scenarioId)
    .eq("project_id", projectId);

  if (error) return { error: `The assumption could not be saved: ${error.message}` };

  await recordAudit({
    projectId,
    action: "scenario.assumption_set",
    entityType: "scenario",
    entityId: scenarioId,
    summary: `Set assumption "${key}" on ${scenario.name}`,
    detail: { key, value, unit, source },
  });

  revalidatePath(`/projects/${projectId}/scenarios`);
  return { success: true, message: `Recorded "${key}".` };
}

export async function removeScenarioAssumptionAction(formData) {
  const projectId = str(formData.get("projectId"));
  const scenarioId = str(formData.get("scenarioId"));
  const key = str(formData.get("key"));

  if (!projectId || !scenarioId || !key) return;

  await assertProjectCapability(projectId, "scenario.edit");
  const supabase = await createClient();

  const { data: scenario } = await supabase
    .from("scenarios")
    .select("assumptions")
    .eq("id", scenarioId)
    .maybeSingle();

  const assumptions = { ...(scenario?.assumptions ?? {}) };
  delete assumptions[key];

  await supabase.from("scenarios").update({ assumptions }).eq("id", scenarioId);

  revalidatePath(`/projects/${projectId}/scenarios`);
}

/**
 * Set which route and alignment a scenario uses, and which stops it serves.
 *
 * `dropped_stop_ids` is recorded explicitly rather than inferred, because the
 * walking-penalty analysis needs to know which access points are lost — that
 * is the whole cost side of a rerouting proposal.
 */
export async function setScenarioRouteAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const scenarioId = str(formData.get("scenarioId"));
  const routeId = str(formData.get("routeId"));
  const alignmentId = str(formData.get("alignmentId"));

  if (!projectId || !scenarioId || !routeId) {
    return { error: "Choose a route and an alignment." };
  }

  try {
    await assertProjectCapability(projectId, "scenario.edit");
  } catch (e) {
    return { error: e.message };
  }

  const servedRaw = formData.getAll("servedStopId").filter((v) => typeof v === "string");
  const supabase = await createClient();

  // Stops on the route that this scenario does not serve are the dropped ones.
  const { data: routeStops } = await supabase
    .from("route_stops")
    .select("stop_id")
    .eq("route_id", routeId)
    .eq("project_id", projectId);

  const allStopIds = [...new Set((routeStops ?? []).map((rs) => rs.stop_id))];
  const served = servedRaw.length > 0 ? servedRaw : allStopIds;
  const dropped = allStopIds.filter((id) => !served.includes(id));

  const { error } = await supabase
    .from("scenario_routes")
    .upsert(
      {
        scenario_id: scenarioId,
        project_id: projectId,
        route_id: routeId,
        alignment_id: alignmentId,
        served_stop_ids: served,
        dropped_stop_ids: dropped,
        headway_minutes: num(formData.get("headwayMinutes")),
        notes: str(formData.get("notes")),
      },
      { onConflict: "scenario_id,route_id" }
    );

  if (error) {
    return { error: `The scenario route could not be saved: ${error.message}` };
  }

  await recordAudit({
    projectId,
    action: "scenario.route_set",
    entityType: "scenario",
    entityId: scenarioId,
    summary: `Configured a route for the scenario (${served.length} stops served, ${dropped.length} dropped)`,
  });

  revalidatePath(`/projects/${projectId}/scenarios`);
  return {
    success: true,
    message:
      dropped.length > 0
        ? `Saved. ${dropped.length} stop${dropped.length === 1 ? "" : "s"} are not served in this scenario — their walking penalty will be quantified in the comparison.`
        : "Saved. This scenario serves every stop on the route.",
  };
}

export async function deleteScenarioAction(formData) {
  const projectId = str(formData.get("projectId"));
  const scenarioId = str(formData.get("scenarioId"));
  if (!projectId || !scenarioId) return;

  await assertProjectCapability(projectId, "scenario.edit");
  const supabase = await createClient();

  await supabase
    .from("scenarios")
    .delete()
    .eq("id", scenarioId)
    .eq("project_id", projectId);

  await recordAudit({
    projectId,
    action: "scenario.deleted",
    entityType: "scenario",
    entityId: scenarioId,
    summary: "Deleted a scenario",
  });

  revalidatePath(`/projects/${projectId}/scenarios`);
}
