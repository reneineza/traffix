import "server-only";

/**
 * Server-side authorisation guards.
 *
 * These are the enforcement point for page and route access. They sit in front
 * of Row Level Security rather than replacing it: RLS is what stops a user
 * reading another project's rows, while these guards give a clean redirect or
 * a 403 instead of an empty result set, and let a page state plainly why
 * access was refused.
 *
 * Every data-backed page calls one of these before it queries anything.
 */

import { redirect } from "next/navigation";
import { createClient } from "../supabase/server.js";
import { isSupabaseConfigured } from "../supabase/config.js";
import { effectiveProjectRole, roleCan } from "./permissions.js";

/**
 * The signed-in user plus their profile, or null.
 *
 * Uses getUser(), which validates the token with the auth server. The session
 * cookie alone is not trusted for this.
 */
export async function getCurrentUser() {
  if (!isSupabaseConfigured()) return null;

  const supabase = await createClient();
  if (!supabase) return null;

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, email, full_name, phone, job_title, platform_role, avatar_url, external_ref")
    .eq("id", user.id)
    .maybeSingle();

  return {
    id: user.id,
    email: user.email,
    // The profile row is created by the on_auth_user_created trigger. Falling
    // back here covers the brief window before that trigger has fired, and the
    // case of a project seeded before its users signed in.
    fullName: profile?.full_name ?? user.email?.split("@")[0] ?? "User",
    platformRole: profile?.platform_role ?? "member",
    jobTitle: profile?.job_title ?? null,
    phone: profile?.phone ?? null,
    avatarUrl: profile?.avatar_url ?? null,
    externalRef: profile?.external_ref ?? null,
    profileExists: Boolean(profile),
  };
}

/**
 * Claim any invitations addressed to the signed-in user's e-mail address.
 *
 * Invitations are matched by e-mail, so somebody can be invited before they
 * have an account. Two things resolve them:
 *
 *   - a trigger on `profiles`, which fires at signup;
 *   - this function, called after sign-in.
 *
 * The trigger runs before any JWT exists, so it cannot satisfy the row-level
 * policies that let an invitee add themselves, and it is written to leave an
 * invitation pending rather than fail the signup. This call is what picks
 * those up — here the user has a session, so the acceptance policies apply.
 *
 * Deliberately non-throwing. A failure to claim must never block a sign-in:
 * the invitation stays pending and the next attempt retries it.
 *
 * @returns {Promise<number>} how many invitations were claimed
 */
export async function claimPendingInvitations() {
  try {
    const supabase = await createClient();
    if (!supabase) return 0;

    const { data, error } = await supabase.rpc("claim_my_invitations");
    if (error) {
      console.error("[traffix] could not claim invitations", error.message);
      return 0;
    }
    return typeof data === "number" ? data : 0;
  } catch (error) {
    console.error("[traffix] could not claim invitations", error);
    return 0;
  }
}

/**
 * Require an authenticated user, or redirect to sign-in.
 * `returnTo` brings the user back where they were after signing in.
 */
export async function requireUser(returnTo = null) {
  const user = await getCurrentUser();
  if (!user) {
    const target = returnTo ? `/login?next=${encodeURIComponent(returnTo)}` : "/login";
    redirect(target);
  }
  return user;
}

/**
 * The user's organisation memberships, most recently joined first.
 */
export async function getUserOrganisations() {
  const supabase = await createClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("organisation_members")
    .select("role, joined_at, organisations(id, name, slug, org_type, country, city, logo_url)")
    .order("joined_at", { ascending: false });

  if (error) return [];

  return (data ?? [])
    .filter((row) => row.organisations)
    .map((row) => ({
      ...row.organisations,
      orgRole: row.role,
      joinedAt: row.joined_at,
    }));
}

/**
 * Projects the user can reach, with their role on each.
 *
 * Two sources are merged: explicit project membership, and organisation
 * administration (which confers project manager capability over every project
 * in the organisation without an explicit membership row). RLS returns both,
 * and this resolves the effective role for display.
 */
export async function getAccessibleProjects({ includeArchived = false } = {}) {
  const supabase = await createClient();
  if (!supabase) return [];

  const user = await getCurrentUser();
  if (!user) return [];

  const [membershipsResult, orgsResult] = await Promise.all([
    supabase.from("project_members").select("project_id, role").eq("user_id", user.id),
    supabase.from("organisation_members").select("org_id, role").eq("user_id", user.id),
  ]);

  const roleByProject = new Map(
    (membershipsResult.data ?? []).map((m) => [m.project_id, m.role])
  );
  const adminOrgs = new Set(
    (orgsResult.data ?? []).filter((o) => o.role === "org_admin").map((o) => o.org_id)
  );

  let query = supabase
    .from("projects")
    .select(
      "id, org_id, name, code, description, client_name, study_type, status, study_area_name, start_date, end_date, manager_id, metadata, template_key, archived_at, created_at, organisations(id, name, slug)"
    )
    .order("created_at", { ascending: false });

  if (!includeArchived) query = query.is("archived_at", null);

  const { data, error } = await query;
  if (error) return [];

  return (data ?? []).map((project) => {
    const isOrgAdmin = adminOrgs.has(project.org_id);
    const membershipRole = roleByProject.get(project.id) ?? null;
    return {
      ...project,
      orgRole: isOrgAdmin ? "org_admin" : "org_member",
      membershipRole,
      role: effectiveProjectRole({
        platformRole: user.platformRole,
        orgRole: isOrgAdmin ? "org_admin" : "org_member",
        projectRole: membershipRole,
      }),
    };
  });
}

/**
 * Load a project and resolve the caller's access context for it.
 *
 * Returns null when the project does not exist or is not visible to the
 * caller. RLS makes those two cases indistinguishable from the client, which
 * is the correct behaviour: a non-member should not be able to learn that a
 * project id is valid.
 */
export async function getProjectContext(projectId) {
  const supabase = await createClient();
  if (!supabase) return null;

  const user = await getCurrentUser();
  if (!user) return null;

  const { data: project, error } = await supabase
    .from("projects")
    .select(
      "id, org_id, name, code, description, client_name, objectives, study_type, status, study_area_name, start_date, end_date, manager_id, metadata, template_key, archived_at, created_at, organisations(id, name, slug, org_type)"
    )
    .eq("id", projectId)
    .maybeSingle();

  if (error || !project) return null;

  const [memberResult, orgResult] = await Promise.all([
    supabase
      .from("project_members")
      .select("role")
      .eq("project_id", projectId)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("organisation_members")
      .select("role")
      .eq("org_id", project.org_id)
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  const context = {
    platformRole: user.platformRole,
    orgRole: orgResult.data?.role ?? null,
    projectRole: memberResult.data?.role ?? null,
  };

  const role = effectiveProjectRole(context);
  if (!role) return null;

  return {
    project,
    user,
    role,
    context,
    /** Capability check bound to this project. */
    can: (capability) => roleCan(role, capability),
  };
}

/**
 * Require access to a project, optionally with a specific capability.
 *
 * Redirects rather than throwing, so a user who follows a stale link lands
 * somewhere sensible instead of on an error page.
 */
export async function requireProject(projectId, capability = null) {
  await requireUser(`/projects/${projectId}`);

  const ctx = await getProjectContext(projectId);
  if (!ctx) {
    // Covers both "does not exist" and "not permitted", deliberately.
    redirect("/projects?error=not-found");
  }

  if (capability && !ctx.can(capability)) {
    redirect(`/projects/${projectId}?error=forbidden&capability=${encodeURIComponent(capability)}`);
  }

  return ctx;
}

/**
 * Capability assertion for Route Handlers and Server Actions.
 * Throws instead of redirecting, because an API caller needs a status code.
 */
export async function assertProjectCapability(projectId, capability) {
  const ctx = await getProjectContext(projectId);
  if (!ctx) {
    const err = new Error("Project not found or access denied");
    err.status = 404;
    throw err;
  }
  if (!ctx.can(capability)) {
    const err = new Error(
      `Your role on this project does not permit this action (${capability})`
    );
    err.status = 403;
    throw err;
  }
  return ctx;
}

/** Require organisation administration rights. */
export async function requireOrgAdmin(orgId) {
  const user = await requireUser(`/organisation`);
  if (user.platformRole === "platform_admin") return { user, orgRole: "org_admin" };

  const supabase = await createClient();
  const { data } = await supabase
    .from("organisation_members")
    .select("role")
    .eq("org_id", orgId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (data?.role !== "org_admin") {
    redirect("/overview?error=forbidden");
  }

  return { user, orgRole: "org_admin" };
}

/**
 * Write an audit entry.
 *
 * Deliberately non-throwing: a failed audit write must not roll back the
 * action the user was performing. Audit gaps are logged to the server console
 * for investigation.
 */
export async function recordAudit({
  projectId = null,
  orgId = null,
  action,
  entityType,
  entityId = null,
  summary = null,
  detail = {},
}) {
  try {
    const supabase = await createClient();
    if (!supabase) return;
    const user = await getCurrentUser();
    if (!user) return;

    await supabase.from("audit_logs").insert({
      project_id: projectId,
      org_id: orgId,
      actor_id: user.id,
      action,
      entity_type: entityType,
      entity_id: entityId,
      summary,
      detail,
    });
  } catch (error) {
    console.error("[traffix] audit write failed", { action, entityType, error });
  }
}
