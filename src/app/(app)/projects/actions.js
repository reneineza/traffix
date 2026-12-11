"use server";

/**
 * Project lifecycle Server Actions.
 */

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import * as z from "zod";

import { createClient } from "@/lib/supabase/server.js";
import {
  claimPendingInvitations,
  getCurrentUser,
  recordAudit,
  requireUser,
  assertProjectCapability,
} from "@/lib/auth/guards.js";
import { templateByKey } from "@/lib/data/templates.js";
import { instrumentFromTemplate } from "@/lib/survey/schema.js";

const createProjectSchema = z.object({
  name: z.string().trim().min(3, "Give the project a name of at least 3 characters").max(200),
  code: z
    .string()
    .trim()
    .max(40, "Keep the code short")
    .optional()
    .transform((v) => (v === "" ? null : v)),
  clientName: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v === "" ? null : v)),
  studyAreaName: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v === "" ? null : v)),
  description: z
    .string()
    .trim()
    .max(4000)
    .optional()
    .transform((v) => (v === "" ? null : v)),
  studyType: z.string().trim().min(1),
  templateKey: z.string().trim().optional(),
  orgId: z.string().uuid("Choose an organisation"),
  startDate: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v === "" ? null : v)),
  endDate: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v === "" ? null : v)),
});

function fieldErrors(error) {
  const out = {};
  for (const issue of error.issues ?? []) {
    const key = issue.path?.[0];
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
}

/**
 * Create a project, optionally instantiating a template.
 *
 * Template instantiation is a sequence of inserts rather than one transaction:
 * the Supabase REST client has no multi-statement transaction. Each step is
 * therefore written to be independently safe, and a partial failure leaves a
 * usable project with a reported gap rather than an unusable half-state. The
 * project itself is created first, so nothing is ever orphaned.
 */
export async function createProjectAction(_prevState, formData) {
  const user = await requireUser("/projects/new");

  const parsed = createProjectSchema.safeParse({
    name: formData.get("name"),
    code: formData.get("code"),
    clientName: formData.get("clientName"),
    studyAreaName: formData.get("studyAreaName"),
    description: formData.get("description"),
    studyType: formData.get("studyType"),
    templateKey: formData.get("templateKey"),
    orgId: formData.get("orgId"),
    startDate: formData.get("startDate"),
    endDate: formData.get("endDate"),
  });

  if (!parsed.success) {
    return { fieldErrors: fieldErrors(parsed.error) };
  }

  const input = parsed.data;

  if (input.startDate && input.endDate && input.endDate < input.startDate) {
    return { fieldErrors: { endDate: "The end date cannot be before the start date" } };
  }

  const supabase = await createClient();
  const template = input.templateKey ? templateByKey(input.templateKey) : null;

  // Template values seed the project; anything the user typed wins.
  const templateProject = template?.project ?? {};

  const { data: project, error } = await supabase
    .from("projects")
    .insert({
      org_id: input.orgId,
      name: input.name,
      code: input.code,
      description: input.description ?? templateProject.description ?? null,
      client_name: input.clientName ?? templateProject.client_name ?? null,
      objectives: templateProject.objectives ?? [],
      study_type: input.studyType,
      status: templateProject.status ?? "planning",
      study_area_name: input.studyAreaName ?? templateProject.study_area_name ?? null,
      start_date: input.startDate,
      end_date: input.endDate,
      manager_id: user.id,
      metadata: templateProject.metadata ?? {},
      template_key: template?.key ?? null,
      created_by: user.id,
    })
    .select("id, org_id, name")
    .single();

  if (error) {
    if (error.code === "23505" || error.message?.includes("duplicate")) {
      return {
        fieldErrors: {
          code: "That project code is already in use in this organisation",
        },
      };
    }
    return { error: `The project could not be created: ${error.message}` };
  }

  // The creator becomes project manager. The bootstrap RLS policy permits this
  // specific insert so a creator is never locked out of their own project.
  const { error: memberError } = await supabase.from("project_members").insert({
    project_id: project.id,
    user_id: user.id,
    role: "project_manager",
    added_by: user.id,
  });

  if (memberError) {
    console.error("[traffix] project manager membership failed", memberError.message);
  }

  await recordAudit({
    projectId: project.id,
    orgId: project.org_id,
    action: "project.created",
    entityType: "project",
    entityId: project.id,
    summary: `Created project "${project.name}"${template ? ` from the ${template.label} template` : ""}`,
    detail: { templateKey: template?.key ?? null },
  });

  // Instantiate the template's configuration.
  const warnings = [];
  if (template && template.key !== "blank") {
    const result = await instantiateTemplate(supabase, project.id, template, user.id);
    warnings.push(...result.warnings);
  }

  revalidatePath("/projects");
  revalidatePath("/overview");

  const query = warnings.length > 0 ? `?warnings=${encodeURIComponent(warnings.join("|"))}` : "";
  redirect(`/projects/${project.id}${query}`);
}

/**
 * Create a template's groups, routes, alignments, stops, instruments and
 * scenarios. Returns any step that could not complete, so the project
 * dashboard can tell the manager what still needs doing by hand.
 */
async function instantiateTemplate(supabase, projectId, template, userId) {
  const warnings = [];

  /* --- Routes and their groups ------------------------------------------ */
  // Built together because the brief pairs each group with one route.
  for (const groupSpec of template.groups ?? []) {
    let routeId = null;

    if (groupSpec.route) {
      const { data: route, error: routeError } = await supabase
        .from("routes")
        .insert({
          project_id: projectId,
          route_number: groupSpec.route.route_number,
          name: groupSpec.route.name,
          origin_name: groupSpec.route.origin_name,
          destination_name: groupSpec.route.destination_name,
          direction: groupSpec.route.direction ?? "bidirectional",
          operator_name: groupSpec.route.operator_name ?? null,
          source: "manual",
          source_note:
            "Route identity and place sequence created from the project template, as stated in the assignment brief. The alignment geometry and stop coordinates must be established during reconnaissance.",
          created_by: userId,
          metadata: {
            templateSequence: groupSpec.route.alignmentSequence ?? [],
          },
        })
        .select("id")
        .single();

      if (routeError) {
        warnings.push(`Route ${groupSpec.route.route_number} could not be created: ${routeError.message}`);
      } else {
        routeId = route.id;

        // Alignments, without geometry.
        for (const alignmentSpec of template.alignmentsPerRoute ?? []) {
          const { error: alignError } = await supabase.from("route_alignments").insert({
            route_id: routeId,
            project_id: projectId,
            name: alignmentSpec.name,
            kind: alignmentSpec.kind,
            direction: "outbound",
            description: alignmentSpec.description,
            is_active: alignmentSpec.is_active ?? false,
            source: "manual",
            created_by: userId,
          });
          if (alignError) {
            warnings.push(
              `Alignment "${alignmentSpec.name}" for route ${groupSpec.route.route_number} could not be created.`
            );
          }
        }

        // Stop records for each named place, without coordinates. The stops
        // table requires a location, so these are created at the project
        // centroid as a placeholder and flagged for positioning. A stop
        // carrying a placeholder position is excluded from accessibility
        // analysis until it is moved, which the metadata flag drives.
        await createPlaceholderStops(
          supabase,
          projectId,
          routeId,
          groupSpec.route,
          userId,
          warnings
        );
      }
    }

    const { data: group, error: groupError } = await supabase
      .from("survey_groups")
      .insert({
        project_id: projectId,
        name: groupSpec.name,
        label: groupSpec.label,
        planned_size: groupSpec.plannedSize ?? null,
        colour: groupSpec.colour ?? null,
      })
      .select("id")
      .single();

    if (groupError) {
      warnings.push(`Group ${groupSpec.name} could not be created: ${groupError.message}`);
      continue;
    }

    // The group/route pairing is recorded as a survey assignment once an
    // instrument exists, which happens below. Store the pairing for that step.
    groupSpec._createdGroupId = group.id;
    groupSpec._createdRouteId = routeId;
  }

  /* --- Survey instruments ------------------------------------------------ */
  const createdInstruments = {};
  for (const surveyType of template.instruments ?? []) {
    const built = instrumentFromTemplate(surveyType, {
      projectId,
      createdBy: userId,
    });
    if (!built) continue;

    const { data: instrument, error: instrumentError } = await supabase
      .from("survey_instruments")
      .insert(built.instrument)
      .select("id")
      .single();

    if (instrumentError) {
      warnings.push(`The ${surveyType} survey instrument could not be created.`);
      continue;
    }

    createdInstruments[surveyType] = instrument.id;

    const questions = built.questions.map((q) => ({ ...q, instrument_id: instrument.id }));
    const { error: questionError } = await supabase.from("survey_questions").insert(questions);
    if (questionError) {
      warnings.push(
        `The ${surveyType} instrument was created but its questions could not be added: ${questionError.message}`
      );
    }
  }

  /* --- Survey assignments: pair each group with its route --------------- */
  // Uses the boarding/alighting instrument, which is the core demand survey.
  const primaryInstrument =
    createdInstruments.boarding_alighting ?? Object.values(createdInstruments)[0];

  if (primaryInstrument) {
    for (const groupSpec of template.groups ?? []) {
      if (!groupSpec._createdGroupId || !groupSpec._createdRouteId) continue;

      const { error: assignError } = await supabase.from("survey_assignments").insert({
        project_id: projectId,
        instrument_id: primaryInstrument,
        group_id: groupSpec._createdGroupId,
        route_id: groupSpec._createdRouteId,
        instructions:
          "Carry out boarding and alighting counts along your assigned route. Record a run reference for each vehicle journey, and record the arriving load at the first stop of every run.",
        created_by: userId,
      });

      if (assignError) {
        warnings.push(
          `The survey assignment for group ${groupSpec.name} could not be created.`
        );
      }
    }
  }

  /* --- Scenarios --------------------------------------------------------- */
  for (const scenarioSpec of template.scenarios ?? []) {
    const { error: scenarioError } = await supabase.from("scenarios").insert({
      project_id: projectId,
      name: scenarioSpec.name,
      code: scenarioSpec.code,
      description: scenarioSpec.description,
      is_baseline: scenarioSpec.is_baseline ?? false,
      assumptions: scenarioSpec.assumptions ?? {},
      created_by: userId,
    });
    if (scenarioError) {
      warnings.push(`Scenario "${scenarioSpec.name}" could not be created.`);
    }
  }

  return { warnings };
}

/**
 * Create stop records for a route's named places.
 *
 * The stops table requires a point geometry, but the template has no surveyed
 * coordinates. Rather than invent plausible positions, each stop is created at
 * a shared placeholder position and marked `needsPositioning` in its metadata.
 * The map highlights these, and accessibility analysis excludes them, so an
 * unpositioned stop can never quietly contribute to a catchment figure.
 */
async function createPlaceholderStops(supabase, projectId, routeId, routeSpec, userId, warnings) {
  const sequence = routeSpec.alignmentSequence ?? [];
  if (sequence.length === 0) return;

  // Nyabugogo, the corridor's common terminus, as the placeholder position.
  const PLACEHOLDER_LON = 30.0586;
  const PLACEHOLDER_LAT = -1.9394;

  const rows = sequence.map((placeName, index) => ({
    project_id: projectId,
    // Deterministic code from the route and sequence, so re-running the
    // template does not create a second set of the same stops.
    code: `${routeSpec.route_number}-${String(index + 1).padStart(2, "0")}`,
    name: placeName,
    kind:
      index === 0 || index === sequence.length - 1 ? "terminal" : "bus_stop",
    location: `SRID=4326;POINT(${PLACEHOLDER_LON} ${PLACEHOLDER_LAT})`,
    created_by: userId,
    notes:
      "Created from the project template. The position is a placeholder: move this stop to its surveyed location during reconnaissance.",
    metadata: {
      needsPositioning: true,
      source: "project_template",
      templateRoute: routeSpec.route_number,
      templateSequence: index + 1,
    },
  }));

  const { data: stops, error } = await supabase
    .from("stops")
    .upsert(rows, { onConflict: "project_id,code", ignoreDuplicates: false })
    .select("id, code");

  if (error) {
    warnings.push(
      `Stops for route ${routeSpec.route_number} could not be created: ${error.message}`
    );
    return;
  }

  // Link them into the route's stop sequence, in both directions.
  const byCode = new Map((stops ?? []).map((s) => [s.code, s.id]));
  const links = [];

  sequence.forEach((_, index) => {
    const code = `${routeSpec.route_number}-${String(index + 1).padStart(2, "0")}`;
    const stopId = byCode.get(code);
    if (!stopId) return;

    links.push({
      route_id: routeId,
      project_id: projectId,
      stop_id: stopId,
      direction: "outbound",
      stop_sequence: index + 1,
    });
    // Inbound runs the sequence in reverse.
    links.push({
      route_id: routeId,
      project_id: projectId,
      stop_id: stopId,
      direction: "inbound",
      stop_sequence: sequence.length - index,
    });
  });

  if (links.length > 0) {
    const { error: linkError } = await supabase.from("route_stops").insert(links);
    if (linkError) {
      warnings.push(
        `The stop sequence for route ${routeSpec.route_number} could not be created: ${linkError.message}`
      );
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Project editing                                                            */
/* -------------------------------------------------------------------------- */

export async function updateProjectAction(_prevState, formData) {
  const projectId = formData.get("projectId");
  if (typeof projectId !== "string") return { error: "No project was specified" };

  try {
    await assertProjectCapability(projectId, "project.edit");
  } catch (e) {
    return { error: e.message };
  }

  const supabase = await createClient();

  const objectivesRaw = formData.get("objectives");
  const objectives =
    typeof objectivesRaw === "string" && objectivesRaw.trim() !== ""
      ? objectivesRaw.split("\n").map((s) => s.trim()).filter(Boolean)
      : [];

  const patch = {
    name: str(formData.get("name")),
    code: str(formData.get("code")),
    description: str(formData.get("description")),
    client_name: str(formData.get("clientName")),
    study_area_name: str(formData.get("studyAreaName")),
    status: str(formData.get("status")) ?? "planning",
    start_date: str(formData.get("startDate")),
    end_date: str(formData.get("endDate")),
    objectives,
  };

  if (!patch.name || patch.name.length < 3) {
    return { fieldErrors: { name: "Give the project a name of at least 3 characters" } };
  }

  const { error } = await supabase.from("projects").update(patch).eq("id", projectId);

  if (error) {
    return { error: `The project could not be updated: ${error.message}` };
  }

  await recordAudit({
    projectId,
    action: "project.updated",
    entityType: "project",
    entityId: projectId,
    summary: "Updated project details",
  });

  revalidatePath(`/projects/${projectId}`);
  return { success: true, message: "Project details saved." };
}

export async function archiveProjectAction(formData) {
  const projectId = formData.get("projectId");
  if (typeof projectId !== "string") return;

  await assertProjectCapability(projectId, "project.archive");

  const supabase = await createClient();
  await supabase
    .from("projects")
    .update({ archived_at: new Date().toISOString(), status: "archived" })
    .eq("id", projectId);

  await recordAudit({
    projectId,
    action: "project.archived",
    entityType: "project",
    entityId: projectId,
    summary: "Archived the project",
  });

  revalidatePath("/projects");
  redirect("/projects");
}

export async function restoreProjectAction(formData) {
  const projectId = formData.get("projectId");
  if (typeof projectId !== "string") return;

  await assertProjectCapability(projectId, "project.archive");

  const supabase = await createClient();
  await supabase
    .from("projects")
    .update({ archived_at: null, status: "active" })
    .eq("id", projectId);

  await recordAudit({
    projectId,
    action: "project.restored",
    entityType: "project",
    entityId: projectId,
    summary: "Restored the project from the archive",
  });

  revalidatePath("/projects");
  revalidatePath(`/projects/${projectId}`);
}

/* -------------------------------------------------------------------------- */
/* Organisation                                                               */
/* -------------------------------------------------------------------------- */

const orgSchema = z.object({
  name: z.string().trim().min(2, "Give the organisation a name").max(200),
  orgType: z.string().trim().optional(),
  country: z.string().trim().optional(),
  city: z.string().trim().optional(),
});

/**
 * Create an organisation and make the creator its administrator.
 *
 * Needed because a project must belong to an organisation, and a brand-new
 * user has none.
 */
export async function createOrganisationAction(_prevState, formData) {
  const user = await requireUser("/projects/new");

  const parsed = orgSchema.safeParse({
    name: formData.get("name"),
    orgType: formData.get("orgType"),
    country: formData.get("country"),
    city: formData.get("city"),
  });

  if (!parsed.success) {
    return { fieldErrors: fieldErrors(parsed.error) };
  }

  const supabase = await createClient();

  // Slug from the name, with a short random suffix so two organisations with
  // the same name can coexist.
  const base = parsed.data.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const slug = `${base || "org"}-${Math.random().toString(36).slice(2, 7)}`;

  const { data: org, error } = await supabase
    .from("organisations")
    .insert({
      name: parsed.data.name,
      slug,
      org_type: parsed.data.orgType || null,
      country: parsed.data.country || null,
      city: parsed.data.city || null,
      created_by: user.id,
    })
    .select("id, name")
    .single();

  if (error) {
    return { error: `The organisation could not be created: ${error.message}` };
  }

  const { error: memberError } = await supabase.from("organisation_members").insert({
    org_id: org.id,
    user_id: user.id,
    role: "org_admin",
  });

  if (memberError) {
    return {
      error:
        "The organisation was created but your administrator membership could not be added. Contact support before continuing.",
    };
  }

  await recordAudit({
    orgId: org.id,
    action: "organisation.created",
    entityType: "organisation",
    entityId: org.id,
    summary: `Created organisation "${org.name}"`,
  });

  revalidatePath("/projects/new");
  return { success: true, orgId: org.id, message: `Created ${org.name}.` };
}

function str(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * Check for invitations addressed to the signed-in user.
 *
 * Sign-in already does this, so it is only needed when somebody is invited
 * *after* they last signed in — they would otherwise sit on an empty project
 * list with no way to understand why, short of signing out and back in.
 */
export async function checkForInvitationsAction() {
  await requireUser("/projects");

  const claimed = await claimPendingInvitations();

  revalidatePath("/projects");
  revalidatePath("/overview");
  revalidatePath("/", "layout");

  return {
    success: true,
    claimed,
    message:
      claimed > 0
        ? `Found ${claimed} invitation${claimed === 1 ? "" : "s"}. The project${claimed === 1 ? " is" : "s are"} now listed below.`
        : "No pending invitations for your email address. Ask the project manager to confirm they invited the address you signed up with.",
  };
}
