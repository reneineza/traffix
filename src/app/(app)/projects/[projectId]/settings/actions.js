"use server";

/**
 * Project membership, groups and invitations.
 */

import { revalidatePath } from "next/cache";
import * as z from "zod";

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

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

/* -------------------------------------------------------------------------- */
/* Groups                                                                     */
/* -------------------------------------------------------------------------- */

export async function createGroupAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const name = str(formData.get("name"));

  if (!projectId) return { error: "No project was specified." };
  if (!name) return { fieldErrors: { name: "Give the group a short name, such as G1." } };

  try {
    await assertProjectCapability(projectId, "project.groups.manage");
  } catch (e) {
    return { error: e.message };
  }

  const supabase = await createClient();

  const { data, error } = await supabase
    .from("survey_groups")
    .insert({
      project_id: projectId,
      name,
      label: str(formData.get("label")),
      description: str(formData.get("description")),
      planned_size: num(formData.get("plannedSize")),
      colour: str(formData.get("colour")),
    })
    .select("id, name")
    .single();

  if (error) {
    if (error.code === "23505") {
      return { fieldErrors: { name: `A group called "${name}" already exists.` } };
    }
    return { error: `The group could not be created: ${error.message}` };
  }

  await recordAudit({
    projectId,
    action: "group.created",
    entityType: "survey_group",
    entityId: data.id,
    summary: `Created survey group ${data.name}`,
  });

  revalidatePath(`/projects/${projectId}/settings/groups`);
  return { success: true, message: `Created ${data.name}.` };
}

export async function updateGroupAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const groupId = str(formData.get("groupId"));

  if (!projectId || !groupId) return { error: "No group was specified." };

  try {
    await assertProjectCapability(projectId, "project.groups.manage");
  } catch (e) {
    return { error: e.message };
  }

  const supabase = await createClient();

  const { error } = await supabase
    .from("survey_groups")
    .update({
      label: str(formData.get("label")),
      description: str(formData.get("description")),
      planned_size: num(formData.get("plannedSize")),
      colour: str(formData.get("colour")),
    })
    .eq("id", groupId)
    .eq("project_id", projectId);

  if (error) return { error: `The group could not be updated: ${error.message}` };

  revalidatePath(`/projects/${projectId}/settings/groups`);
  return { success: true, message: "Group saved." };
}

/**
 * Move a member between groups.
 *
 * Membership changes do NOT alter route assignments: the brief for the
 * academic deployment is explicit that a student moving group must not
 * silently change which route is surveyed. Route assignment lives on the
 * survey assignment, which is edited separately and deliberately.
 */
export async function setGroupMembershipAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const userId = str(formData.get("userId"));
  const groupId = str(formData.get("groupId"));

  if (!projectId || !userId) return { error: "No member was specified." };

  try {
    await assertProjectCapability(projectId, "project.groups.manage");
  } catch (e) {
    return { error: e.message };
  }

  const supabase = await createClient();

  // Remove from every group on this project, then add to the chosen one.
  const { data: groups } = await supabase
    .from("survey_groups")
    .select("id")
    .eq("project_id", projectId);

  const groupIds = (groups ?? []).map((g) => g.id);

  if (groupIds.length > 0) {
    await supabase
      .from("group_members")
      .delete()
      .eq("user_id", userId)
      .in("group_id", groupIds);
  }

  if (groupId) {
    const { error } = await supabase.from("group_members").insert({
      group_id: groupId,
      user_id: userId,
    });
    if (error) {
      return { error: `The member could not be added to the group: ${error.message}` };
    }
  }

  await recordAudit({
    projectId,
    action: "group.membership_changed",
    entityType: "survey_group",
    entityId: groupId,
    summary: groupId ? "Moved a member into a group" : "Removed a member from their group",
    detail: { userId, groupId },
  });

  revalidatePath(`/projects/${projectId}/settings/groups`);
  revalidatePath(`/projects/${projectId}/settings/members`);

  return {
    success: true,
    message: groupId
      ? "Group membership updated. Route assignments are unchanged — edit them in Survey Management if they need to move too."
      : "Removed from their group.",
  };
}

/* -------------------------------------------------------------------------- */
/* Invitations                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Invite people to the project.
 *
 * Accepts several addresses at once, which is what a lecturer inviting a
 * cohort actually needs. The invitation is matched by e-mail address when the
 * person signs up, so no account has to exist beforehand.
 */
export async function inviteMembersAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const role = str(formData.get("role")) ?? "surveyor";
  const groupId = str(formData.get("groupId"));
  const raw = str(formData.get("emails"));

  if (!projectId) return { error: "No project was specified." };
  if (!raw) {
    return { fieldErrors: { emails: "Enter at least one email address." } };
  }

  try {
    await assertProjectCapability(projectId, "project.members.manage");
  } catch (e) {
    return { error: e.message };
  }

  // Split on commas, semicolons, whitespace and newlines.
  const candidates = [
    ...new Set(
      raw
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    ),
  ];

  const valid = [];
  const invalid = [];

  for (const candidate of candidates) {
    const parsed = emailSchema.safeParse(candidate);
    if (parsed.success) valid.push(parsed.data);
    else invalid.push(candidate);
  }

  if (valid.length === 0) {
    return {
      fieldErrors: {
        emails: `No valid email addresses found${invalid.length > 0 ? `: ${invalid.slice(0, 3).join(", ")}` : ""}.`,
      },
    };
  }

  const supabase = await createClient();
  const user = await getCurrentUser();

  const { data: project } = await supabase
    .from("projects")
    .select("org_id, name")
    .eq("id", projectId)
    .maybeSingle();

  if (!project) return { error: "That project no longer exists." };

  // Anyone who already has an account is added straight away; the rest get a
  // pending invitation resolved on sign-up.
  const { data: existingProfiles } = await supabase
    .from("profiles")
    .select("id, email")
    .in("email", valid);

  const profileByEmail = new Map(
    (existingProfiles ?? []).map((p) => [p.email.toLowerCase(), p])
  );

  let addedDirectly = 0;
  let invited = 0;
  const failures = [];

  for (const email of valid) {
    const profile = profileByEmail.get(email);

    if (profile) {
      const { error } = await supabase.from("project_members").upsert(
        {
          project_id: projectId,
          user_id: profile.id,
          role,
          added_by: user.id,
        },
        { onConflict: "project_id,user_id" }
      );

      if (error) {
        failures.push(`${email}: ${error.message}`);
        continue;
      }

      if (groupId) {
        await supabase
          .from("group_members")
          .upsert(
            { group_id: groupId, user_id: profile.id },
            { onConflict: "group_id,user_id" }
          );
      }

      addedDirectly += 1;
    } else {
      const { error } = await supabase.from("project_invitations").upsert(
        {
          project_id: projectId,
          org_id: project.org_id,
          email,
          role,
          group_id: groupId,
          invited_by: user.id,
        },
        { onConflict: "project_id,email" }
      );

      if (error) {
        failures.push(`${email}: ${error.message}`);
        continue;
      }
      invited += 1;
    }
  }

  await recordAudit({
    projectId,
    orgId: project.org_id,
    action: "members.invited",
    entityType: "project",
    entityId: projectId,
    summary: `Invited ${valid.length} person(s) as ${role}`,
    detail: { addedDirectly, invited, failures: failures.slice(0, 10) },
  });

  revalidatePath(`/projects/${projectId}/settings/members`);
  revalidatePath(`/projects/${projectId}/settings/groups`);

  const parts = [];
  if (addedDirectly > 0) {
    parts.push(
      `${addedDirectly} existing account${addedDirectly === 1 ? "" : "s"} added to the project`
    );
  }
  if (invited > 0) {
    parts.push(
      `${invited} invitation${invited === 1 ? "" : "s"} created — they will join when they sign up with the same email address`
    );
  }
  if (invalid.length > 0) {
    parts.push(`${invalid.length} entr${invalid.length === 1 ? "y was" : "ies were"} not a valid email address and ${invalid.length === 1 ? "was" : "were"} skipped`);
  }
  if (failures.length > 0) {
    parts.push(`${failures.length} failed`);
  }

  return {
    success: true,
    message: `${parts.join(". ")}.`,
    // Pending invitations are resolved on sign-up by matching the address;
    // no transactional email is sent, so the manager is told to share the link.
    note:
      invited > 0
        ? "Traffix does not send invitation emails. Ask the people you invited to create an account with that exact email address, and they will be added automatically."
        : null,
    failures,
  };
}

export async function cancelInvitationAction(formData) {
  const projectId = str(formData.get("projectId"));
  const invitationId = str(formData.get("invitationId"));
  if (!projectId || !invitationId) return;

  await assertProjectCapability(projectId, "project.members.manage");
  const supabase = await createClient();

  await supabase
    .from("project_invitations")
    .delete()
    .eq("id", invitationId)
    .eq("project_id", projectId);

  revalidatePath(`/projects/${projectId}/settings/members`);
}

/* -------------------------------------------------------------------------- */
/* Members                                                                    */
/* -------------------------------------------------------------------------- */

export async function setMemberRoleAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  const userId = str(formData.get("userId"));
  const role = str(formData.get("role"));

  if (!projectId || !userId || !role) return { error: "No member was specified." };

  try {
    await assertProjectCapability(projectId, "project.members.manage");
  } catch (e) {
    return { error: e.message };
  }

  const supabase = await createClient();
  const user = await getCurrentUser();

  // Guard against removing the last project manager, which would leave the
  // project unmanageable by anyone except an organisation admin.
  if (userId === user.id && role !== "project_manager") {
    const { count } = await supabase
      .from("project_members")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId)
      .eq("role", "project_manager");

    if ((count ?? 0) <= 1) {
      return {
        error:
          "You are the only project manager. Promote somebody else before changing your own role, or the project would be left without a manager.",
      };
    }
  }

  const { error } = await supabase
    .from("project_members")
    .update({ role })
    .eq("project_id", projectId)
    .eq("user_id", userId);

  if (error) return { error: `The role could not be changed: ${error.message}` };

  await recordAudit({
    projectId,
    action: "member.role_changed",
    entityType: "project_member",
    entityId: null,
    summary: `Changed a member's role to ${role}`,
    detail: { userId, role },
  });

  revalidatePath(`/projects/${projectId}/settings/members`);
  return { success: true, message: "Role updated." };
}

export async function removeMemberAction(formData) {
  const projectId = str(formData.get("projectId"));
  const userId = str(formData.get("userId"));
  if (!projectId || !userId) return;

  await assertProjectCapability(projectId, "project.members.manage");
  const supabase = await createClient();

  // Group membership goes with it, but submitted observations do not: the data
  // they collected remain attributed to them and stay in the analysis.
  const { data: groups } = await supabase
    .from("survey_groups")
    .select("id")
    .eq("project_id", projectId);

  if (groups?.length) {
    await supabase
      .from("group_members")
      .delete()
      .eq("user_id", userId)
      .in("group_id", groups.map((g) => g.id));
  }

  await supabase
    .from("project_members")
    .delete()
    .eq("project_id", projectId)
    .eq("user_id", userId);

  await recordAudit({
    projectId,
    action: "member.removed",
    entityType: "project_member",
    summary: "Removed a member from the project",
    detail: { userId },
  });

  revalidatePath(`/projects/${projectId}/settings/members`);
}

/* -------------------------------------------------------------------------- */
/* Survey periods                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Record the clock times each survey period covers.
 *
 * Traffix holds no defaults for these. An observation is attributed to a
 * period by the task it was collected under, and without the times recorded
 * here a report cannot state what "AM peak" meant for this study.
 */
export async function setSurveyPeriodsAction(_prevState, formData) {
  const projectId = str(formData.get("projectId"));
  if (!projectId) return { error: "No project was specified." };

  try {
    await assertProjectCapability(projectId, "project.edit");
  } catch (e) {
    return { error: e.message };
  }

  const periods = {};
  for (const key of ["am_peak", "midday", "pm_peak", "off_peak", "evening"]) {
    const from = str(formData.get(`${key}_from`));
    const to = str(formData.get(`${key}_to`));
    if (from && to) periods[key] = { from, to };
  }

  if (Object.keys(periods).length === 0) {
    return { error: "Set a start and end time for at least one period." };
  }

  const supabase = await createClient();

  const { data: project } = await supabase
    .from("projects")
    .select("metadata")
    .eq("id", projectId)
    .maybeSingle();

  const metadata = {
    ...(project?.metadata ?? {}),
    observation: {
      ...(project?.metadata?.observation ?? {}),
      periods,
      periodTimesConfigured: true,
      periodTimesSetAt: new Date().toISOString(),
    },
  };

  const { error } = await supabase
    .from("projects")
    .update({ metadata })
    .eq("id", projectId);

  if (error) return { error: `The periods could not be saved: ${error.message}` };

  await recordAudit({
    projectId,
    action: "project.periods_configured",
    entityType: "project",
    entityId: projectId,
    summary: "Set the clock times for the survey periods",
    detail: { periods },
  });

  revalidatePath(`/projects/${projectId}`);
  revalidatePath(`/projects/${projectId}/settings`);

  return {
    success: true,
    message: `Recorded ${Object.keys(periods).length} survey period(s).`,
  };
}
