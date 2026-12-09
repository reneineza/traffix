"use server";

/**
 * Data review Server Actions.
 *
 * The product rule these enforce: a raw submission is never silently altered.
 *
 *   - Validating or rejecting changes the observation's STATUS. The submitted
 *     values are untouched.
 *   - Correcting a value goes through `apply_observation_correction`, which
 *     writes the original into the append-only correction log before writing
 *     the new value, and requires a stated reason.
 *   - Nothing here deletes an observation except the explicit delete action,
 *     which is reserved for genuine mistakes such as a test submission.
 */

import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server.js";
import { assertProjectCapability, getCurrentUser, recordAudit } from "@/lib/auth/guards.js";

function str(v) {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
}

/* -------------------------------------------------------------------------- */
/* Review                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Set the review status of one or more observations.
 *
 * Only the status, the reviewer and the review note are written. The measured
 * values are not part of this operation at all.
 */
export async function setObservationStatusAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const status = str(formData.get("status"));
  const note = str(formData.get("reviewNote"));

  const ids = formData
    .getAll("observationId")
    .map((v) => (typeof v === "string" ? v : null))
    .filter(Boolean);

  if (!projectId || ids.length === 0) {
    return { error: "No observations were selected." };
  }

  const allowed = ["validated", "rejected", "flagged", "raw"];
  if (!allowed.includes(status)) {
    return { error: "That is not a valid review status." };
  }

  if (status === "rejected" && !note) {
    // A rejection removes data from every analysis. The reason has to be on
    // the record, not in somebody's memory.
    return {
      fieldErrors: {
        reviewNote: "Give a reason for rejecting these observations.",
      },
    };
  }

  try {
    await assertProjectCapability(projectId, "data.review");
  } catch (e) {
    return { error: e.message };
  }

  const supabase = await createClient();
  const user = await getCurrentUser();

  const { error } = await supabase
    .from("survey_observations")
    .update({
      status,
      reviewed_by: user.id,
      reviewed_at: new Date().toISOString(),
      review_note: note,
    })
    .in("id", ids)
    .eq("project_id", projectId);

  if (error) {
    return { error: `The review could not be saved: ${error.message}` };
  }

  // Validating an observation resolves the automatic issues raised against it:
  // a reviewer who accepts the record has considered them.
  if (status === "validated") {
    await supabase
      .from("survey_validation_issues")
      .update({
        status: "resolved",
        resolved_by: user.id,
        resolved_at: new Date().toISOString(),
        resolution_note: note ?? "Resolved by validating the observation.",
      })
      .in("observation_id", ids)
      .eq("status", "open")
      .is("raised_by", null);
  }

  await recordAudit({
    projectId,
    action: `observation.${status}`,
    entityType: "survey_observation",
    entityId: ids.length === 1 ? ids[0] : null,
    summary: `Marked ${ids.length} observation(s) as ${status}`,
    detail: { count: ids.length, note, observationIds: ids.slice(0, 50) },
  });

  revalidatePath(`/projects/${projectId}/data`);
  revalidatePath(`/projects/${projectId}/analysis`);

  return {
    success: true,
    message: `${ids.length} observation${ids.length === 1 ? "" : "s"} marked as ${status}.`,
  };
}

/**
 * Apply a correction to a submitted value.
 *
 * Delegates to the database function, which captures the previous value in the
 * append-only correction log before writing the new one, re-runs the quality
 * checks, and refuses without a reason.
 */
export async function correctObservationAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const observationId = str(formData.get("observationId"));
  const fieldPath = str(formData.get("fieldPath"));
  const rawValue = formData.get("newValue");
  const reason = str(formData.get("reason"));

  if (!projectId || !observationId || !fieldPath) {
    return { error: "The correction is missing its target." };
  }

  if (!reason) {
    return {
      fieldErrors: {
        reason:
          "Every correction needs a reason. It is written to the audit trail alongside the original value.",
      },
    };
  }

  try {
    await assertProjectCapability(projectId, "data.correct");
  } catch (e) {
    return { error: e.message };
  }

  // Numeric columns are corrected as numbers; answers keep their raw type.
  let newValue;
  const asString = typeof rawValue === "string" ? rawValue.trim() : "";
  if (fieldPath.startsWith("answers.")) {
    newValue = asString;
  } else {
    const n = Number(asString);
    if (!Number.isFinite(n)) {
      return { fieldErrors: { newValue: "Enter a number." } };
    }
    newValue = n;
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("apply_observation_correction", {
    p_observation_id: observationId,
    p_field_path: fieldPath,
    p_new_value: newValue,
    p_reason: reason,
  });

  if (error) {
    return { error: error.message };
  }

  await recordAudit({
    projectId,
    action: "observation.corrected",
    entityType: "survey_observation",
    entityId: observationId,
    summary: `Corrected ${fieldPath}`,
    detail: data ?? {},
  });

  revalidatePath(`/projects/${projectId}/data`);
  revalidatePath(`/projects/${projectId}/analysis`);

  return {
    success: true,
    message: `Corrected ${fieldPath}. The original value (${JSON.stringify(data?.previousValue ?? null)}) is preserved in the correction log.`,
  };
}

/** Resolve or dismiss a data quality issue. */
export async function resolveIssueAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const issueId = str(formData.get("issueId"));
  const resolution = str(formData.get("resolution")) ?? "resolved";
  const note = str(formData.get("resolutionNote"));

  if (!projectId || !issueId) return { error: "No issue was specified." };

  if (resolution === "dismissed" && !note) {
    return {
      fieldErrors: {
        resolutionNote:
          "Give a reason for dismissing this issue, so a later reader knows it was considered rather than overlooked.",
      },
    };
  }

  try {
    await assertProjectCapability(projectId, "data.flag");
  } catch (e) {
    return { error: e.message };
  }

  const supabase = await createClient();
  const user = await getCurrentUser();

  const { error } = await supabase
    .from("survey_validation_issues")
    .update({
      status: resolution,
      resolved_by: user.id,
      resolved_at: new Date().toISOString(),
      resolution_note: note,
    })
    .eq("id", issueId)
    .eq("project_id", projectId);

  if (error) return { error: `The issue could not be updated: ${error.message}` };

  await recordAudit({
    projectId,
    action: `issue.${resolution}`,
    entityType: "survey_validation_issue",
    entityId: issueId,
    summary: `Issue ${resolution}`,
    detail: { note },
  });

  revalidatePath(`/projects/${projectId}/data`);
  return { success: true, message: `Issue ${resolution}.` };
}

/** Raise an issue manually against an observation. */
export async function raiseIssueAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const observationId = str(formData.get("observationId"));
  const message = str(formData.get("message"));
  const severity = str(formData.get("severity")) ?? "warning";

  if (!projectId || !observationId || !message) {
    return { error: "An issue needs an observation and a description." };
  }

  try {
    await assertProjectCapability(projectId, "data.flag");
  } catch (e) {
    return { error: e.message };
  }

  const supabase = await createClient();
  const user = await getCurrentUser();

  const { error } = await supabase.from("survey_validation_issues").insert({
    observation_id: observationId,
    project_id: projectId,
    rule_code: "MANUAL_REVIEW",
    severity,
    status: "open",
    message,
    raised_by: user.id,
  });

  if (error) return { error: `The issue could not be raised: ${error.message}` };

  // An error-level issue takes the observation out of the analysis pool until
  // it is resolved, which is the point of raising one.
  if (severity === "error") {
    await supabase
      .from("survey_observations")
      .update({ status: "flagged" })
      .eq("id", observationId)
      .in("status", ["raw", "validated", "corrected"]);
  }

  await recordAudit({
    projectId,
    action: "issue.raised",
    entityType: "survey_observation",
    entityId: observationId,
    summary: `Raised a ${severity} issue`,
    detail: { message },
  });

  revalidatePath(`/projects/${projectId}/data`);
  return { success: true, message: "Issue raised." };
}

/**
 * Re-run the automatic quality checks over a project's observations.
 *
 * Useful after the network has been corrected — a stop moved onto the right
 * route, say — because checks such as STOP_NOT_ON_ROUTE depend on
 * configuration that may have been wrong when the data arrived.
 */
export async function recheckObservationsAction(formData) {
  const projectId = str(formData.get("projectId"));
  if (!projectId) return;

  await assertProjectCapability(projectId, "data.review");
  const supabase = await createClient();

  const { data: observations } = await supabase
    .from("survey_observations")
    .select("id")
    .eq("project_id", projectId)
    .in("status", ["raw", "flagged", "corrected"])
    .limit(1000);

  for (const obs of observations ?? []) {
    await supabase.rpc("run_observation_checks", { p_observation_id: obs.id });
  }

  await recordAudit({
    projectId,
    action: "data.rechecked",
    entityType: "project",
    entityId: projectId,
    summary: `Re-ran quality checks over ${observations?.length ?? 0} observations`,
  });

  revalidatePath(`/projects/${projectId}/data`);
}

/**
 * Delete an observation outright.
 *
 * Reserved for records that should never have existed — a test submission
 * during training, a duplicate created by a device fault. Rejecting is the
 * normal path for data that were collected but should not be used, because it
 * keeps the record and the reason.
 */
export async function deleteObservationAction(formData) {
  const projectId = str(formData.get("projectId"));
  const observationId = str(formData.get("observationId"));
  const reason = str(formData.get("reason"));

  if (!projectId || !observationId) return;

  await assertProjectCapability(projectId, "data.delete");
  const supabase = await createClient();

  // Recorded before the row disappears, so the audit trail retains what was
  // removed even though the observation itself is gone.
  const { data: observation } = await supabase
    .from("survey_observations")
    .select("id, survey_type, observed_at, recorded_by, client_uuid")
    .eq("id", observationId)
    .eq("project_id", projectId)
    .maybeSingle();

  await recordAudit({
    projectId,
    action: "observation.deleted",
    entityType: "survey_observation",
    entityId: observationId,
    summary: `Deleted an observation. Reason: ${reason ?? "not stated"}`,
    detail: { observation, reason },
  });

  await supabase
    .from("survey_observations")
    .delete()
    .eq("id", observationId)
    .eq("project_id", projectId);

  revalidatePath(`/projects/${projectId}/data`);
}
