import Link from "next/link";
import { FolderKanban, Plus } from "lucide-react";

import { getAccessibleProjects } from "@/lib/auth/guards.js";
import { PROJECT_ROLES } from "@/lib/auth/permissions.js";
import { formatDate, humaniseEnum } from "@/lib/utils.js";
import { InvitationCheck } from "./invitation-check.js";
import {
  Alert,
  Badge,
  EmptyState,
  LinkButton,
  PageHeader,
  Panel,
  PanelBody,
  PanelHeader,
  PanelTitle,
  StatusBadge,
} from "@/components/ui/index.js";

export const metadata = { title: "Projects" };

export default async function ProjectsPage({ searchParams }) {
  const params = await searchParams;
  const projects = await getAccessibleProjects({ includeArchived: true });

  const live = projects.filter((p) => !p.archived_at);
  const archived = projects.filter((p) => p.archived_at);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Projects"
        description="Each project holds one transportation study: its transport network, survey instruments, field teams, observations, analyses and reports."
        actions={
          <LinkButton href="/projects/new" variant="primary">
            <Plus className="size-4" aria-hidden />
            New project
          </LinkButton>
        }
      />

      {params?.error === "not-found" ? (
        <Alert tone="warning" className="mb-5" title="Project not available">
          That project does not exist, or you do not have access to it. If you
          were expecting access, ask the project manager to add you.
        </Alert>
      ) : null}

      {live.length === 0 && archived.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="No projects yet"
          description="Create a project to begin. The corridor study template sets up the Kanogo–Nyabugogo study with its five survey groups and route assignments. If you were invited to an existing project, check for the invitation instead."
          action={
            <div className="flex flex-col items-center gap-3">
              <LinkButton href="/projects/new" variant="primary">
                <Plus className="size-4" aria-hidden />
                Create a project
              </LinkButton>
              <InvitationCheck />
            </div>
          }
        />
      ) : (
        <div className="space-y-4">
          {live.map((p) => (
            <ProjectCard key={p.id} project={p} />
          ))}

          {archived.length > 0 ? (
            <>
              <h2 className="mt-8 text-sm font-semibold text-ink-600">Archived</h2>
              {archived.map((p) => (
                <ProjectCard key={p.id} project={p} archived />
              ))}
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}

function ProjectCard({ project, archived = false }) {
  const academic = project.metadata?.academic;

  return (
    <Panel className={archived ? "opacity-75" : undefined}>
      <PanelHeader
        actions={
          <LinkButton href={`/projects/${project.id}`} variant="secondary" size="sm">
            Open
          </LinkButton>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <PanelTitle>
            <Link
              href={`/projects/${project.id}`}
              className="hover:text-engineering-700 hover:underline"
            >
              {project.name}
            </Link>
          </PanelTitle>
          <StatusBadge status={archived ? "archived" : project.status} />
          <Badge tone={project.role === "project_manager" ? "info" : "neutral"}>
            {PROJECT_ROLES[project.role]?.label ?? project.role}
          </Badge>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-data-xs text-ink-500">
          {project.code ? <span className="font-mono">{project.code}</span> : null}
          <span>{humaniseEnum(project.study_type)}</span>
          {project.organisations?.name ? <span>· {project.organisations.name}</span> : null}
          {project.client_name ? <span>· Client: {project.client_name}</span> : null}
        </div>
      </PanelHeader>

      <PanelBody className="space-y-3">
        {project.description ? (
          <p className="max-w-3xl text-data-sm leading-relaxed text-ink-600">
            {truncateWords(project.description, 45)}
          </p>
        ) : null}

        <dl className="flex flex-wrap gap-x-6 gap-y-2 text-data-xs">
          {project.study_area_name ? (
            <div>
              <dt className="text-ink-500">Study area</dt>
              <dd className="font-medium text-navy-900">{project.study_area_name}</dd>
            </div>
          ) : null}
          {project.start_date || project.end_date ? (
            <div>
              <dt className="text-ink-500">Period</dt>
              <dd className="font-medium text-navy-900">
                {formatDate(project.start_date)}
                {project.end_date ? ` – ${formatDate(project.end_date)}` : ""}
              </dd>
            </div>
          ) : null}
          {academic?.moduleCode ? (
            <div>
              <dt className="text-ink-500">Module</dt>
              <dd className="font-medium text-navy-900">
                {academic.moduleCode}
                {academic.programme ? ` · ${academic.programme}` : ""}
              </dd>
            </div>
          ) : null}
          {academic?.classSize ? (
            <div>
              <dt className="text-ink-500">Class</dt>
              <dd className="font-medium text-navy-900">
                {academic.classSize} students in {academic.groupCount} groups
              </dd>
            </div>
          ) : null}
        </dl>
      </PanelBody>
    </Panel>
  );
}

function truncateWords(text, maxWords) {
  const words = String(text).split(/\s+/);
  if (words.length <= maxWords) return text;
  return `${words.slice(0, maxWords).join(" ")}…`;
}
