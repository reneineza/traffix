import Link from "next/link";
import { FolderKanban, Plus } from "lucide-react";

import { getAccessibleProjects, getCurrentUser } from "@/lib/auth/guards.js";
import { PROJECT_ROLES } from "@/lib/auth/permissions.js";
import { formatDate, humaniseEnum, pluralise } from "@/lib/utils.js";
import {
  Badge,
  EmptyState,
  LinkButton,
  PageHeader,
  Panel,
  PanelBody,
  PanelHeader,
  PanelTitle,
  StatusBadge,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui/index.js";

export const metadata = { title: "Overview" };

/**
 * Overview dashboard.
 *
 * Deliberately restrained: it lists the projects the user can reach and their
 * role on each, and nothing else. A cross-project metrics summary would mix
 * figures from unrelated studies with different methodologies and survey
 * periods, which is exactly the kind of number that looks informative and
 * means nothing. Project-level figures live on the project dashboard, where
 * their context travels with them.
 */
export default async function OverviewPage() {
  const user = await getCurrentUser();
  const projects = await getAccessibleProjects();

  const active = projects.filter(
    (p) => !["completed", "archived"].includes(p.status)
  );
  const closed = projects.filter((p) =>
    ["completed", "archived"].includes(p.status)
  );

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={`Welcome, ${firstName(user?.fullName)}`}
        description="Your transportation engineering projects. Open a project to reach its transport network, survey design, fieldwork, data management, analysis and reports."
        actions={
          <LinkButton href="/projects/new" variant="primary">
            <Plus className="size-4" aria-hidden />
            New project
          </LinkButton>
        }
      />

      {projects.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="No projects yet"
          description="A project holds one transportation study: its routes and stops, survey instruments, field teams, observations, analyses and reports. Create one to begin, or start from the corridor study template."
          action={
            <LinkButton href="/projects/new" variant="primary">
              <Plus className="size-4" aria-hidden />
              Create a project
            </LinkButton>
          }
        />
      ) : (
        <div className="space-y-6">
          <Panel>
            <PanelHeader>
              <PanelTitle>Active projects</PanelTitle>
            </PanelHeader>
            {active.length === 0 ? (
              <PanelBody>
                <p className="text-data-sm text-ink-500">
                  No active projects. {pluralise(closed.length, "project")} been
                  completed or archived.
                </p>
              </PanelBody>
            ) : (
              <ProjectTable projects={active} />
            )}
          </Panel>

          {closed.length > 0 ? (
            <Panel>
              <PanelHeader>
                <PanelTitle>Completed and archived</PanelTitle>
              </PanelHeader>
              <ProjectTable projects={closed} />
            </Panel>
          ) : null}
        </div>
      )}
    </div>
  );
}

function ProjectTable({ projects }) {
  return (
    <Table>
      <THead>
        <TR>
          <TH>Project</TH>
          <TH>Study type</TH>
          <TH>Your role</TH>
          <TH>Status</TH>
          <TH>Period</TH>
        </TR>
      </THead>
      <TBody>
        {projects.map((p) => (
          <TR key={p.id}>
            <TD>
              <Link
                href={`/projects/${p.id}`}
                className="font-medium text-engineering-700 hover:underline"
              >
                {p.name}
              </Link>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                {p.code ? (
                  <span className="font-mono text-data-xs text-ink-500">{p.code}</span>
                ) : null}
                {p.organisations?.name ? (
                  <span className="text-data-xs text-ink-500">
                    · {p.organisations.name}
                  </span>
                ) : null}
              </div>
              {p.client_name ? (
                <p className="mt-0.5 text-data-xs text-ink-500">
                  Client: {p.client_name}
                </p>
              ) : null}
            </TD>
            <TD>{humaniseEnum(p.study_type)}</TD>
            <TD>
              <Badge tone={p.role === "project_manager" ? "info" : "neutral"}>
                {PROJECT_ROLES[p.role]?.label ?? p.role}
              </Badge>
            </TD>
            <TD>
              <StatusBadge status={p.status} />
            </TD>
            <TD className="whitespace-nowrap text-data-xs text-ink-500">
              {p.start_date || p.end_date ? (
                <>
                  {formatDate(p.start_date)}
                  {p.end_date ? ` – ${formatDate(p.end_date)}` : ""}
                </>
              ) : (
                "—"
              )}
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

function firstName(fullName) {
  if (!fullName) return "there";
  return String(fullName).trim().split(/\s+/)[0];
}
