"use server";

/**
 * Survey design and assignment Server Actions.
 */

import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server.js";
import { assertProjectCapability, getCurrentUser, recordAudit } from "@/lib/auth/guards.js";
import { instrumentFromTemplate, checkInstrumentCoverage } from "@/lib/survey/schema.js";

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
/* Instruments                                                                */
/* -------------------------------------------------------------------------- */

/** Create an instrument from one of the survey templates. */
export async function createInstrumentFromTemplateAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const surveyType = str(formData.get("surveyType"));

  if (!projectId || !surveyType) {
    return { error: "Choose a survey type." };
  }

  try {
    await assertProjectCapability(projectId, "survey.design");
  } catch (e) {
    return { error: e.message };
  }

  const user = await getCurrentUser();
  const built = instrumentFromTemplate(surveyType, {
    projectId,
    createdBy: user.id,
  });

  if (!built) return { error: `No template exists for "${surveyType}".` };

  const supabase = await createClient();

  const { data: instrument, error } = await supabase
    .from("survey_instruments")
    .insert(built.instrument)
    .select("id, title")
    .single();

  if (error) {
    return { error: `The instrument could not be created: ${error.message}` };
  }

  const questions = built.questions.map((q) => ({
    ...q,
    instrument_id: instrument.id,
  }));

  const { error: questionError } = await supabase
    .from("survey_questions")
    .insert(questions);

  if (questionError) {
    return {
      error: `The instrument was created but its questions could not be added: ${questionError.message}`,
    };
  }

  await recordAudit({
    projectId,
    action: "instrument.created",
    entityType: "survey_instrument",
    entityId: instrument.id,
    summary: `Created survey instrument "${instrument.title}"`,
  });

  revalidatePath(`/projects/${projectId}/surveys`);
  return {
    success: true,
    message: `Created "${instrument.title}" with ${questions.length} questions. Review it, then publish it so surveyors can use it.`,
    instrumentId: instrument.id,
  };
}

/**
 * Publish or unpublish an instrument.
 *
 * Publishing is checked against the analyses the survey type is meant to feed:
 * an instrument missing a required input is still allowed through, but the
 * manager is told exactly which analysis it will not support — at design time,
 * rather than after a week of fieldwork.
 */
export async function setInstrumentPublishedAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const instrumentId = str(formData.get("instrumentId"));
  const publish = formData.get("publish") === "true";

  if (!projectId || !instrumentId) return { error: "No instrument was specified." };

  try {
    await assertProjectCapability(projectId, "survey.design");
  } catch (e) {
    return { error: e.message };
  }

  const supabase = await createClient();

  const { data: instrument } = await supabase
    .from("survey_instruments")
    .select("id, title, survey_type, survey_questions(code, maps_to)")
    .eq("id", instrumentId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (!instrument) return { error: "That instrument no longer exists." };

  let warning = null;
  if (publish) {
    const coverage = checkInstrumentCoverage(
      instrument.survey_type,
      instrument.survey_questions ?? []
    );
    if (coverage.warnings.length > 0) {
      warning = coverage.warnings.map((w) => w.message).join(" ");
    }
  }

  const { error } = await supabase
    .from("survey_instruments")
    .update({ is_published: publish })
    .eq("id", instrumentId)
    .eq("project_id", projectId);

  if (error) return { error: `The instrument could not be updated: ${error.message}` };

  await recordAudit({
    projectId,
    action: publish ? "instrument.published" : "instrument.unpublished",
    entityType: "survey_instrument",
    entityId: instrumentId,
    summary: `${publish ? "Published" : "Unpublished"} "${instrument.title}"`,
    detail: { warning },
  });

  revalidatePath(`/projects/${projectId}/surveys`);
  return {
    success: true,
    message: publish
      ? `"${instrument.title}" is published and available to surveyors.`
      : `"${instrument.title}" is no longer available to surveyors.`,
    warning,
  };
}

/** Add a question to an instrument. */
export async function addQuestionAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const instrumentId = str(formData.get("instrumentId"));
  const code = str(formData.get("code"));
  const label = str(formData.get("label"));
  const questionType = str(formData.get("questionType"));

  if (!projectId || !instrumentId) return { error: "No instrument was specified." };
  if (!code) return { fieldErrors: { code: "Give the question a short code." } };
  if (!label) return { fieldErrors: { label: "Enter the question text." } };
  if (!/^[a-z][a-z0-9_]*$/.test(code)) {
    return {
      fieldErrors: {
        code: "Use lower-case letters, numbers and underscores, starting with a letter.",
      },
    };
  }

  try {
    await assertProjectCapability(projectId, "survey.design");
  } catch (e) {
    return { error: e.message };
  }

  const supabase = await createClient();

  // Append after the current last question.
  const { data: existing } = await supabase
    .from("survey_questions")
    .select("display_order")
    .eq("instrument_id", instrumentId)
    .order("display_order", { ascending: false })
    .limit(1);

  const nextOrder = (existing?.[0]?.display_order ?? 0) + 10;

  const optionsRaw = str(formData.get("options"));
  const options = optionsRaw
    ? optionsRaw
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [value, ...rest] = line.split("|");
          return { value: value.trim(), label: (rest.join("|") || value).trim() };
        })
    : [];

  const validation = {};
  const min = num(formData.get("min"));
  const max = num(formData.get("max"));
  if (min !== null) validation.min = min;
  if (max !== null) validation.max = max;

  const { error } = await supabase.from("survey_questions").insert({
    instrument_id: instrumentId,
    code,
    label,
    help_text: str(formData.get("helpText")),
    question_type: questionType ?? "text",
    unit: str(formData.get("unit")),
    is_required: formData.get("isRequired") === "on",
    display_order: nextOrder,
    options,
    validation,
    maps_to: str(formData.get("mapsTo")),
  });

  if (error) {
    if (error.code === "23505") {
      return { fieldErrors: { code: `A question with the code "${code}" already exists.` } };
    }
    return { error: `The question could not be added: ${error.message}` };
  }

  revalidatePath(`/projects/${projectId}/surveys`);
  return { success: true, message: `Added "${label}".` };
}

/** Remove a question from an instrument. */
export async function deleteQuestionAction(formData) {
  const projectId = str(formData.get("projectId"));
  const questionId = str(formData.get("questionId"));
  if (!projectId || !questionId) return;

  await assertProjectCapability(projectId, "survey.design");
  const supabase = await createClient();

  await supabase.from("survey_questions").delete().eq("id", questionId);

  revalidatePath(`/projects/${projectId}/surveys`);
}

/* -------------------------------------------------------------------------- */
/* Assignments and tasks                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Assign a survey to a group and generate the fieldwork tasks.
 *
 * One task per group member, so progress is attributable to a person rather
 * than pooled across a team. A group with no members yet gets a single
 * unassigned task, which a manager can assign later.
 */
export async function createAssignmentAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const instrumentId = str(formData.get("instrumentId"));
  const groupId = str(formData.get("groupId"));
  const routeId = str(formData.get("routeId"));
  const direction = str(formData.get("direction"));
  const period = str(formData.get("period"));
  const targetCount = num(formData.get("targetCount"));
  const scheduledDate = str(formData.get("scheduledDate"));
  const instructions = str(formData.get("instructions"));

  if (!projectId || !instrumentId || !groupId) {
    return { error: "Choose a survey and a group." };
  }

  try {
    await assertProjectCapability(projectId, "survey.assign");
  } catch (e) {
    return { error: e.message };
  }

  const supabase = await createClient();
  const user = await getCurrentUser();

  const { data: assignment, error } = await supabase
    .from("survey_assignments")
    .insert({
      project_id: projectId,
      instrument_id: instrumentId,
      group_id: groupId,
      route_id: routeId,
      direction,
      period,
      target_count: targetCount,
      instructions,
      created_by: user.id,
    })
    .select("id")
    .single();

  if (error) {
    return { error: `The assignment could not be created: ${error.message}` };
  }

  // Context for the task titles.
  const [{ data: instrument }, { data: group }, { data: route }] = await Promise.all([
    supabase.from("survey_instruments").select("title").eq("id", instrumentId).maybeSingle(),
    supabase.from("survey_groups").select("name, label").eq("id", groupId).maybeSingle(),
    routeId
      ? supabase.from("routes").select("route_number, name").eq("id", routeId).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const { data: members } = await supabase
    .from("group_members")
    .select("user_id")
    .eq("group_id", groupId);

  const titleParts = [
    instrument?.title ?? "Survey",
    route ? `Route ${route.route_number}` : null,
    period ? period.replace(/_/g, " ") : null,
  ].filter(Boolean);
  const title = titleParts.join(" — ");

  const baseTask = {
    project_id: projectId,
    assignment_id: assignment.id,
    instrument_id: instrumentId,
    group_id: groupId,
    route_id: routeId,
    direction,
    period,
    title,
    instructions,
    scheduled_date: scheduledDate,
    // Divided across the team so each person's share is clear. Without
    // members, the whole target sits on the single unassigned task.
    target_count:
      targetCount && members?.length
        ? Math.ceil(targetCount / members.length)
        : targetCount,
    created_by: user.id,
  };

  const tasks =
    members?.length > 0
      ? members.map((m) => ({ ...baseTask, assignee_id: m.user_id }))
      : [baseTask];

  const { error: taskError } = await supabase.from("fieldwork_tasks").insert(tasks);

  if (taskError) {
    return {
      error: `The assignment was created but its tasks could not be generated: ${taskError.message}`,
    };
  }

  await recordAudit({
    projectId,
    action: "assignment.created",
    entityType: "survey_assignment",
    entityId: assignment.id,
    summary: `Assigned "${instrument?.title}" to ${group?.name ?? "a group"} (${tasks.length} task(s))`,
  });

  revalidatePath(`/projects/${projectId}/surveys`);
  revalidatePath(`/projects/${projectId}/fieldwork`);

  return {
    success: true,
    message:
      members?.length > 0
        ? `Assigned to ${group?.name}. ${tasks.length} task${tasks.length === 1 ? "" : "s"} created, one per member.`
        : `Assigned to ${group?.name}. One unassigned task created — the group has no members yet, so assign it once students have accepted their invitations.`,
  };
}

/** Mark a fieldwork task complete. */
export async function completeTaskAction(formData) {
  const projectId = str(formData.get("projectId"));
  const taskId = str(formData.get("taskId"));
  if (!projectId || !taskId) return;

  await assertProjectCapability(projectId, "survey.assign");
  const supabase = await createClient();

  await supabase
    .from("fieldwork_tasks")
    .update({ status: "complete", completed_at: new Date().toISOString() })
    .eq("id", taskId)
    .eq("project_id", projectId);

  await recordAudit({
    projectId,
    action: "task.completed",
    entityType: "fieldwork_task",
    entityId: taskId,
    summary: "Marked a fieldwork task complete",
  });

  revalidatePath(`/projects/${projectId}/fieldwork`);
}

/** Reassign a task to a different surveyor. */
export async function reassignTaskAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const taskId = str(formData.get("taskId"));
  const assigneeId = str(formData.get("assigneeId"));

  if (!projectId || !taskId) return { error: "No task was specified." };

  try {
    await assertProjectCapability(projectId, "survey.assign");
  } catch (e) {
    return { error: e.message };
  }

  const supabase = await createClient();

  const { error } = await supabase
    .from("fieldwork_tasks")
    .update({ assignee_id: assigneeId })
    .eq("id", taskId)
    .eq("project_id", projectId);

  if (error) return { error: `The task could not be reassigned: ${error.message}` };

  revalidatePath(`/projects/${projectId}/fieldwork`);
  return { success: true, message: "Task reassigned." };
}
