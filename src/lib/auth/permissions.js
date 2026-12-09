/**
 * Permission model.
 *
 * IMPORTANT: this module is NOT the enforcement point.
 *
 * Authorisation is enforced by Row Level Security in the database (migration
 * 0006) and by the server-side guards in `src/lib/auth/guards.js`. What lives
 * here is a mirror of those rules, used to decide what the interface should
 * offer: which navigation items appear, whether a button is shown, whether a
 * form is read-only.
 *
 * Hiding a control is a courtesy to the user, not a security boundary. Every
 * capability asserted here has a corresponding RLS policy, and the table below
 * documents that pairing so the two cannot drift apart unnoticed.
 */

/* -------------------------------------------------------------------------- */
/* Roles                                                                      */
/* -------------------------------------------------------------------------- */

export const PROJECT_ROLES = {
  project_manager: {
    label: "Project Manager",
    rank: 50,
    description:
      "Full control of the project: configuration, teams, survey design, data review and reporting.",
  },
  engineer: {
    label: "Transportation Engineer",
    rank: 40,
    description:
      "Engineering tools, the transport network, survey design, analysis and reporting. Cannot manage project membership.",
  },
  analyst: {
    label: "Data Analyst",
    rank: 30,
    description:
      "Datasets, analysis and reporting. Cannot change the transport network or survey design.",
  },
  surveyor: {
    label: "Field Surveyor",
    rank: 20,
    description:
      "Assigned fieldwork tasks and their own submitted observations only.",
  },
  viewer: {
    label: "Viewer",
    rank: 10,
    description: "Read-only access to project information and reports.",
  },
};

export const ORG_ROLES = {
  org_admin: {
    label: "Organisation Administrator",
    description:
      "Manages the organisation, its members and all of its projects. Holds project manager capability on every project in the organisation.",
  },
  org_member: {
    label: "Organisation Member",
    description:
      "Belongs to the organisation. Project access is granted separately, per project.",
  },
};

export const PLATFORM_ROLES = {
  platform_admin: {
    label: "Platform Administrator",
    description: "Manages the Traffix platform and all organisations on it.",
  },
  member: { label: "Member", description: "A standard platform account." },
};

/* -------------------------------------------------------------------------- */
/* Capabilities                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Every capability, the project roles that hold it, and the database policy
 * that actually enforces it.
 *
 * `enforcedBy` is documentation with a purpose: when a capability is added
 * here it must name the SQL function that backs it, which makes an
 * unenforced client-only permission obvious in review.
 */
export const CAPABILITIES = {
  // --- Project configuration ---
  "project.edit": {
    label: "Edit project details",
    roles: ["project_manager"],
    enforcedBy: "can_manage_project() — projects_update policy",
  },
  "project.archive": {
    label: "Archive the project",
    roles: ["project_manager"],
    enforcedBy: "can_manage_project() — projects_update policy",
  },
  "project.members.manage": {
    label: "Invite and manage project members",
    roles: ["project_manager"],
    enforcedBy: "can_manage_project() — project_members_write policy",
  },
  "project.groups.manage": {
    label: "Create and manage survey groups",
    roles: ["project_manager"],
    enforcedBy: "can_manage_project() — survey_groups_* policies",
  },

  // --- Transport network ---
  "network.view": {
    label: "View the transport network",
    roles: ["project_manager", "engineer", "analyst", "surveyor", "viewer"],
    enforcedBy: "has_project_access() — routes_select, stops_select policies",
  },
  "network.edit": {
    label: "Create and edit routes, stops and alignments",
    roles: ["project_manager", "engineer"],
    enforcedBy: "can_edit_network() — routes_insert/update/delete policies",
  },
  "network.import": {
    label: "Import GeoJSON into the network",
    roles: ["project_manager", "engineer"],
    enforcedBy: "can_edit_network() — route_alignments_insert policy",
  },

  // --- Survey design ---
  "survey.view": {
    label: "View survey instruments",
    roles: ["project_manager", "engineer", "analyst", "surveyor", "viewer"],
    enforcedBy: "has_project_access() — survey_instruments_select policy",
  },
  "survey.design": {
    label: "Create and edit survey instruments",
    roles: ["project_manager", "engineer"],
    enforcedBy: "can_edit_network() — survey_instruments_* policies",
  },
  "survey.assign": {
    label: "Assign surveys and create fieldwork tasks",
    roles: ["project_manager"],
    enforcedBy: "can_manage_project() — survey_assignments_*, tasks_write policies",
  },

  // --- Field data collection ---
  "fieldwork.collect": {
    label: "Record and submit observations",
    roles: ["project_manager", "engineer", "surveyor"],
    enforcedBy: "can_collect_data() — obs_insert policy (recorded_by pinned to caller)",
  },
  "fieldwork.viewOwn": {
    label: "View own submitted observations",
    roles: ["project_manager", "engineer", "analyst", "surveyor", "viewer"],
    enforcedBy: "obs_select policy (recorded_by = auth.uid())",
  },
  "fieldwork.viewAll": {
    label: "View all observations in the project",
    roles: ["project_manager", "engineer", "analyst", "viewer"],
    enforcedBy: "sees_all_project_data() — obs_select policy",
  },

  // --- Data management ---
  "data.review": {
    label: "Validate, reject and flag observations",
    roles: ["project_manager"],
    enforcedBy: "can_manage_project() — obs_update_review policy",
  },
  "data.correct": {
    label: "Apply corrections to submitted observations",
    roles: ["project_manager"],
    enforcedBy: "apply_observation_correction() — raises 42501 for other roles",
  },
  "data.flag": {
    label: "Raise a data quality issue",
    roles: ["project_manager", "engineer", "surveyor"],
    enforcedBy: "can_collect_data() — survey_validation_issues_insert policy",
  },
  "data.export": {
    label: "Export datasets",
    roles: ["project_manager", "engineer", "analyst", "viewer"],
    enforcedBy: "Read capability only; export reads through the select policies",
  },
  "data.delete": {
    label: "Delete an observation",
    roles: ["project_manager"],
    enforcedBy: "can_manage_project() — obs_delete policy",
  },

  // --- Analysis ---
  "analysis.view": {
    label: "View analysis results",
    roles: ["project_manager", "engineer", "analyst", "viewer"],
    enforcedBy: "has_project_access() — analysis_runs_select policy",
  },
  "analysis.run": {
    label: "Run engineering analyses",
    roles: ["project_manager", "engineer", "analyst"],
    enforcedBy: "can_run_analysis() — analysis_runs_insert policy",
  },

  // --- Scenarios ---
  "scenario.view": {
    label: "View scenarios",
    roles: ["project_manager", "engineer", "analyst", "viewer"],
    enforcedBy: "has_project_access() — scenarios_select policy",
  },
  "scenario.edit": {
    label: "Create and edit scenarios",
    roles: ["project_manager", "engineer", "analyst"],
    enforcedBy: "can_run_analysis() — scenarios_insert/update policies",
  },

  // --- Reports ---
  "report.view": {
    label: "View reports",
    roles: ["project_manager", "engineer", "analyst", "viewer"],
    enforcedBy: "has_project_access() — reports_select policy",
  },
  "report.create": {
    label: "Create and generate reports",
    roles: ["project_manager", "engineer", "analyst"],
    enforcedBy: "can_run_analysis() — reports_insert/update policies",
  },

  // --- Audit ---
  "audit.view": {
    label: "View the project audit trail",
    roles: ["project_manager", "engineer", "analyst", "viewer"],
    enforcedBy: "has_project_access() — audit_select policy",
  },
};

/* -------------------------------------------------------------------------- */
/* Checks                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Does this role hold this capability?
 *
 * @param {string|null} role  a project_role value
 * @param {string} capability a key of CAPABILITIES
 */
export function roleCan(role, capability) {
  if (!role) return false;
  const cap = CAPABILITIES[capability];
  if (!cap) {
    // An unknown capability denies rather than permits. A typo must not open
    // access.
    return false;
  }
  return cap.roles.includes(role);
}

/**
 * Resolve the effective project role for a user.
 *
 * Mirrors `public.project_role_of()`: a platform administrator and an
 * organisation administrator both resolve to project_manager, so they inherit
 * full project capability without needing an explicit membership row.
 *
 * @param {object} context
 * @param {string} [context.platformRole]
 * @param {string} [context.orgRole]
 * @param {string} [context.projectRole]
 */
export function effectiveProjectRole({ platformRole, orgRole, projectRole } = {}) {
  if (platformRole === "platform_admin") return "project_manager";
  if (orgRole === "org_admin") return "project_manager";
  return projectRole ?? null;
}

/** Capability check against a full access context. */
export function can(context, capability) {
  return roleCan(effectiveProjectRole(context), capability);
}

/** Every capability a role holds, for a permissions matrix view. */
export function capabilitiesFor(role) {
  if (!role) return [];
  return Object.entries(CAPABILITIES)
    .filter(([, cap]) => cap.roles.includes(role))
    .map(([key, cap]) => ({ key, ...cap }));
}

/**
 * True when the role only ever sees its own fieldwork, rather than the whole
 * project dataset. Mirrors the inverse of `sees_all_project_data()`.
 */
export function isRestrictedToOwnTasks(role) {
  return role === "surveyor";
}

/** Order roles by seniority, for display. */
export function sortRoles(roles) {
  return [...roles].sort(
    (a, b) => (PROJECT_ROLES[b]?.rank ?? 0) - (PROJECT_ROLES[a]?.rank ?? 0)
  );
}

/* -------------------------------------------------------------------------- */
/* Navigation                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * The main navigation, with the capability each item requires.
 *
 * Navigation adapts to permissions, but note that hiding an item is cosmetic:
 * a user who types the URL directly still meets the server guard and the RLS
 * policy.
 */
export const NAVIGATION = [
  {
    key: "overview",
    label: "Overview",
    href: "/overview",
    icon: "LayoutDashboard",
    capability: null, // any authenticated user
  },
  {
    key: "projects",
    label: "Projects",
    href: "/projects",
    icon: "FolderKanban",
    capability: null,
  },
  {
    key: "fieldwork",
    label: "Fieldwork",
    href: "/fieldwork",
    icon: "ClipboardList",
    capability: "fieldwork.viewOwn",
  },
  {
    key: "surveys",
    label: "Survey Management",
    href: "/surveys",
    icon: "FileText",
    capability: "survey.view",
  },
  {
    key: "network",
    label: "Transport Network",
    href: "/network",
    icon: "Route",
    capability: "network.view",
  },
  {
    key: "gis",
    label: "GIS Workspace",
    href: "/gis",
    icon: "Map",
    capability: "network.view",
  },
  {
    key: "data",
    label: "Data Management",
    href: "/data",
    icon: "Database",
    capability: "fieldwork.viewAll",
  },
  {
    key: "analysis",
    label: "Engineering Analysis",
    href: "/analysis",
    icon: "LineChart",
    capability: "analysis.view",
  },
  {
    key: "scenarios",
    label: "Scenario Evaluation",
    href: "/scenarios",
    icon: "GitCompareArrows",
    capability: "scenario.view",
  },
  {
    key: "reports",
    label: "Reports",
    href: "/reports",
    icon: "FileBarChart",
    capability: "report.view",
  },
  {
    key: "organisation",
    label: "Organisation",
    href: "/organisation",
    icon: "Building2",
    capability: null,
    orgAdminOnly: true,
  },
];

/**
 * Filter the navigation for a given access context.
 *
 * Project-scoped items are hidden when no project is selected, because they
 * have nothing to address without one.
 */
export function navigationFor(context, { hasProject = true } = {}) {
  const role = effectiveProjectRole(context);
  const isOrgAdmin =
    context?.orgRole === "org_admin" || context?.platformRole === "platform_admin";

  const projectScoped = new Set([
    "fieldwork",
    "surveys",
    "network",
    "gis",
    "data",
    "analysis",
    "scenarios",
    "reports",
  ]);

  return NAVIGATION.filter((item) => {
    if (item.orgAdminOnly && !isOrgAdmin) return false;
    if (projectScoped.has(item.key) && !hasProject) return false;
    if (!item.capability) return true;
    return roleCan(role, item.capability);
  });
}

/**
 * Human-readable explanation of why an action is unavailable. Used in place of
 * a silently disabled button, which leaves the user guessing.
 */
export function denialReason(context, capability) {
  const role = effectiveProjectRole(context);
  if (!role) {
    return "You are not a member of this project.";
  }
  const cap = CAPABILITIES[capability];
  if (!cap) return "This action is not available.";
  if (cap.roles.includes(role)) return null;

  const allowed = sortRoles(cap.roles)
    .map((r) => PROJECT_ROLES[r]?.label ?? r)
    .join(", ");
  return `Your role on this project is ${PROJECT_ROLES[role]?.label ?? role}. "${cap.label}" is available to: ${allowed}.`;
}
