import { headers } from "next/headers";

import {
  getAccessibleProjects,
  getProjectContext,
  requireUser,
} from "@/lib/auth/guards.js";
import { isSupabaseConfigured } from "@/lib/supabase/config.js";
import { PATHNAME_HEADER } from "@/lib/supabase/middleware.js";
import { navigationFor } from "@/lib/auth/permissions.js";
import { AppShell } from "@/components/layout/app-shell.js";
import { SetupNotice } from "@/components/layout/setup-notice.js";

/**
 * Authenticated application layout.
 *
 * Resolves the user, their projects, the open project and the navigation their
 * role permits — all on the server, so the client shell receives only what it
 * is allowed to display. Hiding a navigation item is cosmetic; the guard on
 * each page and the RLS policy underneath are what actually enforce access.
 *
 * The open project is identified from the request path, forwarded as a header
 * by the proxy. A layout cannot read the params of the pages nested inside it,
 * so this is how the shell learns which project it is framing.
 */
export default async function AppLayout({ children }) {
  if (!isSupabaseConfigured()) {
    return <SetupNotice />;
  }

  const user = await requireUser();

  const headerList = await headers();
  const pathname = headerList.get(PATHNAME_HEADER) ?? "";
  const projectId = extractProjectId(pathname);

  const [projects, projectContext] = await Promise.all([
    getAccessibleProjects(),
    projectId ? getProjectContext(projectId) : Promise.resolve(null),
  ]);

  const activeProject = projectContext?.project ?? null;
  const role = projectContext?.role ?? null;

  const navigation = navigationFor(
    {
      platformRole: user.platformRole,
      orgRole: projectContext?.context?.orgRole ?? orgRoleFrom(projects),
      projectRole: projectContext?.context?.projectRole ?? null,
    },
    { hasProject: Boolean(activeProject) }
  );

  return (
    <AppShell
      user={user}
      navigation={navigation}
      projects={projects}
      activeProject={activeProject}
      role={role}
    >
      {children}
    </AppShell>
  );
}

/** Pull the project id out of /projects/<uuid>/... */
function extractProjectId(pathname) {
  const match = /^\/projects\/([0-9a-f-]{36})(?:\/|$)/i.exec(pathname);
  return match?.[1] ?? null;
}

/**
 * Whether the user administers any organisation.
 *
 * Used only to decide whether the Organisation navigation item appears when no
 * project is open. Organisation pages run their own `requireOrgAdmin` guard.
 */
function orgRoleFrom(projects) {
  return projects.some((p) => p.orgRole === "org_admin") ? "org_admin" : "org_member";
}
