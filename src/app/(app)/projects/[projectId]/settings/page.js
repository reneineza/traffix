import Link from "next/link";
import { Users, UsersRound } from "lucide-react";

import { requireProject } from "@/lib/auth/guards.js";
import { PageHeader, Panel, PanelBody, PanelDescription, PanelHeader, PanelTitle } from "@/components/ui/index.js";
import { ProjectSettingsForm } from "./project-settings-form.js";
import { SurveyPeriodsForm } from "./survey-periods-form.js";

export const metadata = { title: "Project settings" };

export default async function ProjectSettingsPage({ params }) {
  const { projectId } = await params;
  const ctx = await requireProject(projectId, "project.edit");

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Project settings"
        description="Project details, study objectives and the survey period definitions the analysis depends on."
      />

      <div className="space-y-5">
        {/* Links to the sub-sections */}
        <div className="grid gap-px overflow-hidden rounded-panel border border-border-subtle bg-border-subtle sm:grid-cols-2">
          <Link
            href={`/projects/${projectId}/settings/members`}
            className="group bg-surface p-4 transition-colors hover:bg-surface-sunken"
          >
            <Users className="size-4.5 text-engineering-600" aria-hidden />
            <h2 className="mt-2.5 text-data-sm font-semibold text-navy-900 group-hover:text-engineering-700">
              Members and invitations
            </h2>
            <p className="mt-1 text-data-xs leading-relaxed text-ink-500">
              Invite people, set their project role, and manage access.
            </p>
          </Link>

          <Link
            href={`/projects/${projectId}/settings/groups`}
            className="group bg-surface p-4 transition-colors hover:bg-surface-sunken"
          >
            <UsersRound className="size-4.5 text-engineering-600" aria-hidden />
            <h2 className="mt-2.5 text-data-sm font-semibold text-navy-900 group-hover:text-engineering-700">
              Survey groups
            </h2>
            <p className="mt-1 text-data-xs leading-relaxed text-ink-500">
              Field teams, their planned size and their membership.
            </p>
          </Link>
        </div>

        <SurveyPeriodsForm
          projectId={projectId}
          periods={ctx.project.metadata?.observation?.periods ?? {}}
          configured={ctx.project.metadata?.observation?.periodTimesConfigured === true}
          note={ctx.project.metadata?.observation?.periodTimesNote}
        />

        <ProjectSettingsForm projectId={projectId} project={ctx.project} />
      </div>
    </div>
  );
}
