import Link from "next/link";
import {
  AlertTriangle,
  ClipboardList,
  Database,
  FileText,
  LineChart,
  MapPin,
  Route as RouteIcon,
  Users,
} from "lucide-react";

import { requireProject } from "@/lib/auth/guards.js";
import { createClient } from "@/lib/supabase/server.js";
import { getGroupProgress, getIssueSummary } from "@/lib/data/queries.js";
import { formatDate, humaniseEnum, pluralise } from "@/lib/utils.js";
import {
  Alert,
  Badge,
  LinkButton,
  PageHeader,
  Panel,
  PanelBody,
  PanelFooter,
  PanelHeader,
  PanelTitle,
  PanelDescription,
  Progress,
  StatTile,
  StatusBadge,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui/index.js";

export async function generateMetadata({ params }) {
  const { projectId } = await params;
  const ctx = await requireProject(projectId);
  return { title: ctx.project.name };
}

/**
 * Project dashboard.
 *
 * For the academic deployment this is the page the lecturer watches during the
 * survey week: the five groups, their route assignments, membership, fieldwork
 * progress, submissions, data quality issues and analysis progress, in one
 * place.
 *
 * A surveyor reaching this page sees the project header and their own tasks;
 * the class-wide progress table is behind the capability check, matching what
 * RLS would return anyway.
 */
export default async function ProjectDashboardPage({ params, searchParams }) {
  const { projectId } = await params;
  const query = await searchParams;
  const ctx = await requireProject(projectId);
  const { project, role, can } = ctx;

  const supabase = await createClient();

  // One round trip for the counts rather than a dozen separate queries.
  const { data: counts } = await supabase.rpc("project_dashboard_counts", {
    p_project_id: projectId,
  });

  const [progress, issues] = await Promise.all([
    getGroupProgress(projectId),
    can("fieldwork.viewAll") ? getIssueSummary(projectId) : Promise.resolve(null),
  ]);

  const academic = project.metadata?.academic;
  const observation = project.metadata?.observation;
  const warnings =
    typeof query?.warnings === "string" ? query.warnings.split("|").filter(Boolean) : [];

  const c = counts ?? {};
  const stopsNeedingPosition = await countStopsNeedingPosition(supabase, projectId);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={project.name}
        description={project.description}
        actions={
          can("project.edit") ? (
            <LinkButton href={`/projects/${projectId}/settings`} variant="secondary">
              Project settings
            </LinkButton>
          ) : null
        }
      />

      {/* Template instantiation warnings */}
      {warnings.length > 0 ? (
        <Alert tone="warning" className="mb-5" title="Some template steps did not complete">
          <ul className="mt-1 list-inside list-disc space-y-0.5">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
          <p className="mt-2">
            Create the missing items by hand from the relevant section.
          </p>
        </Alert>
      ) : null}

      {/* Project meta */}
      <Panel className="mb-5">
        <PanelBody>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
            <Meta label="Status">
              <StatusBadge status={project.status} />
            </Meta>
            <Meta label="Study type">{humaniseEnum(project.study_type)}</Meta>
            <Meta label="Client">{project.client_name ?? "—"}</Meta>
            <Meta label="Study area">{project.study_area_name ?? "—"}</Meta>
            <Meta label="Period">
              {project.start_date || project.end_date
                ? `${formatDate(project.start_date)}${project.end_date ? ` – ${formatDate(project.end_date)}` : ""}`
                : "Not set"}
            </Meta>
            {academic?.moduleCode ? (
              <>
                <Meta label="Module">
                  {academic.moduleCode}
                  {academic.moduleName ? (
                    <span className="block text-data-xs font-normal text-ink-500">
                      {academic.moduleName}
                    </span>
                  ) : null}
                </Meta>
                <Meta label="Programme">
                  {academic.programme}
                  {academic.academicYear ? ` · ${academic.academicYear}` : ""}
                  {academic.semester ? ` · Semester ${academic.semester}` : ""}
                </Meta>
                <Meta label="Class">
                  {academic.classSize
                    ? `${academic.classSize} students in ${academic.groupCount} groups`
                    : "—"}
                </Meta>
              </>
            ) : null}
            <Meta label="Your role">
              <Badge tone={role === "project_manager" ? "info" : "neutral"}>
                {humaniseEnum(role)}
              </Badge>
            </Meta>
          </dl>

          {project.objectives?.length > 0 ? (
            <div className="mt-5 border-t border-border-subtle pt-4">
              <h3 className="mb-2 text-data-xs font-semibold uppercase tracking-wide text-ink-600">
                Study objectives
              </h3>
              <ol className="space-y-1.5">
                {project.objectives.map((o, i) => (
                  <li key={i} className="flex gap-2.5 text-data-sm leading-relaxed text-ink-700">
                    <span className="tabular shrink-0 font-medium text-ink-400">{i + 1}.</span>
                    <span>{o}</span>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </PanelBody>
      </Panel>

      {/* Setup gaps that will block the analysis later. Surfaced here rather
          than discovered after a week of fieldwork. */}
      <SetupGaps
        projectId={projectId}
        counts={c}
        stopsNeedingPosition={stopsNeedingPosition}
        observation={observation}
        can={can}
      />

      {/* Key figures */}
      <section className="mb-6">
        <h2 className="mb-3 text-sm font-semibold text-navy-900">At a glance</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatTile
            label="Routes"
            value={c.routes ?? 0}
            hint={`${pluralise(c.alignments ?? 0, "alignment")} configured`}
          />
          <StatTile
            label="Stops"
            value={c.stops ?? 0}
            hint={
              stopsNeedingPosition > 0
                ? `${stopsNeedingPosition} still need positioning`
                : "All positioned"
            }
            tone={stopsNeedingPosition > 0 ? "caution" : "default"}
          />
          <StatTile
            label="Observations"
            value={c.observations ?? 0}
            hint={
              (c.observations ?? 0) > 0
                ? `${c.observationsValidated ?? 0} validated · ${c.observationsRaw ?? 0} awaiting review`
                : "No field data submitted yet"
            }
          />
          <StatTile
            label="Fieldwork tasks"
            value={c.tasks ?? 0}
            hint={
              (c.tasks ?? 0) > 0
                ? `${c.tasksComplete ?? 0} complete`
                : "No tasks assigned yet"
            }
          />
        </div>
      </section>

      {/* Group progress — the class monitoring table */}
      {can("fieldwork.viewAll") ? (
        <GroupProgressPanel projectId={projectId} progress={progress} can={can} />
      ) : (
        <Panel className="mb-6">
          <PanelHeader>
            <PanelTitle>Your fieldwork</PanelTitle>
            <PanelDescription>
              You are assigned to this project as a field surveyor, so you see
              your own tasks and submissions.
            </PanelDescription>
          </PanelHeader>
          <PanelFooter>
            <LinkButton href={`/projects/${projectId}/fieldwork`} variant="primary" size="sm">
              Open my tasks
            </LinkButton>
            <LinkButton href="/field" variant="secondary" size="sm">
              Field collection mode
            </LinkButton>
          </PanelFooter>
        </Panel>
      )}

      {/* Data quality */}
      {can("fieldwork.viewAll") && issues ? (
        <Panel className="mb-6">
          <PanelHeader
            actions={
              <LinkButton href={`/projects/${projectId}/data`} variant="secondary" size="sm">
                Open data management
              </LinkButton>
            }
          >
            <PanelTitle>Data quality</PanelTitle>
            <PanelDescription>
              Automatic checks run on every submission. Raw values are never
              altered; issues are raised for review.
            </PanelDescription>
          </PanelHeader>
          <PanelBody>
            {issues.open === 0 ? (
              <p className="text-data-sm text-ink-600">
                {(c.observations ?? 0) === 0
                  ? "No observations have been submitted yet, so there is nothing to check."
                  : "No open data quality issues."}
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-3">
                <StatTile
                  label="Open issues"
                  value={issues.open}
                  tone={issues.errors > 0 ? "negative" : "caution"}
                />
                <StatTile
                  label="Errors"
                  value={issues.errors}
                  hint="Block use in analysis"
                  tone={issues.errors > 0 ? "negative" : "default"}
                />
                <StatTile
                  label="Warnings"
                  value={issues.warnings}
                  hint="Need confirmation"
                  tone="caution"
                />
              </div>
            )}
          </PanelBody>
        </Panel>
      ) : null}

      {/* Section links */}
      <section>
        <h2 className="mb-3 text-sm font-semibold text-navy-900">Project sections</h2>
        <div className="grid gap-px overflow-hidden rounded-panel border border-border-subtle bg-border-subtle sm:grid-cols-2 lg:grid-cols-3">
          {sections(projectId, c).map((s) =>
            can(s.capability) ? (
              <Link
                key={s.href}
                href={s.href}
                className="group bg-surface p-4 transition-colors hover:bg-surface-sunken"
              >
                <div className="flex items-start justify-between gap-2">
                  <s.icon className="size-4.5 text-engineering-600" aria-hidden />
                  {s.count !== null ? (
                    <span className="tabular text-data-sm font-semibold text-navy-900">
                      {s.count}
                    </span>
                  ) : null}
                </div>
                <h3 className="mt-2.5 text-data-sm font-semibold text-navy-900 group-hover:text-engineering-700">
                  {s.label}
                </h3>
                <p className="mt-1 text-data-xs leading-relaxed text-ink-500">
                  {s.description}
                </p>
              </Link>
            ) : null
          )}
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function Meta({ label, children }) {
  return (
    <div>
      <dt className="text-data-xs uppercase tracking-wide text-ink-500">{label}</dt>
      <dd className="mt-0.5 text-data-sm font-medium text-navy-900">{children}</dd>
    </div>
  );
}

/**
 * Configuration that must be completed before the analyses can produce
 * defensible results.
 *
 * Shown prominently because each of these silently degrades an analysis if it
 * is still outstanding when fieldwork begins — and by then the data have
 * already been collected.
 */
function SetupGaps({ projectId, counts, stopsNeedingPosition, observation, can }) {
  if (!can("network.view")) return null;

  const gaps = [];

  if ((counts.routes ?? 0) === 0) {
    gaps.push({
      text: "No routes have been created. Add routes before designing surveys, so tasks can be assigned to them.",
      href: `/projects/${projectId}/network`,
      action: "Add routes",
    });
  }

  if (stopsNeedingPosition > 0) {
    gaps.push({
      text: `${stopsNeedingPosition} stop${stopsNeedingPosition === 1 ? "" : "s"} still hold a placeholder position from the project template. Until they are moved to their surveyed location, they are excluded from accessibility analysis and have no chainage, so no load profile can be built along the route.`,
      href: `/projects/${projectId}/network/stops`,
      action: "Position stops",
    });
  }

  if ((counts.alignments ?? 0) > 0 && (counts.routes ?? 0) > 0) {
    // Checked separately below via geometry presence.
  }

  if ((counts.publishedInstruments ?? 0) === 0 && (counts.instruments ?? 0) > 0) {
    gaps.push({
      text: `${counts.instruments} survey instrument${counts.instruments === 1 ? " is" : "s are"} configured but not published. Surveyors cannot open an unpublished instrument.`,
      href: `/projects/${projectId}/surveys`,
      action: "Review instruments",
    });
  }

  if ((counts.instruments ?? 0) === 0) {
    gaps.push({
      text: "No survey instruments have been created. Create them from a template in Survey Management.",
      href: `/projects/${projectId}/surveys`,
      action: "Create instruments",
    });
  }

  if (observation && observation.periodTimesConfigured === false) {
    gaps.push({
      text:
        observation.periodTimesNote ??
        "The clock times for each survey period have not been set, so observations cannot be attributed to a period reliably.",
      href: `/projects/${projectId}/settings`,
      action: "Set survey periods",
    });
  }

  if (gaps.length === 0) return null;

  return (
    <Panel className="mb-5 border-amber-200">
      <PanelHeader className="border-amber-200 bg-amber-50">
        <div className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
          <div>
            <PanelTitle className="text-amber-900">
              Configuration to complete before fieldwork
            </PanelTitle>
            <PanelDescription className="text-amber-800">
              Each of these limits what the analysis can report later. Resolving
              them now is far cheaper than after the data are collected.
            </PanelDescription>
          </div>
        </div>
      </PanelHeader>
      <PanelBody className="space-y-2.5">
        {gaps.map((gap, i) => (
          <div
            key={i}
            className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-2.5 last:border-0 last:pb-0"
          >
            <p className="min-w-0 flex-1 text-data-sm leading-relaxed text-ink-700">
              {gap.text}
            </p>
            <LinkButton href={gap.href} variant="secondary" size="sm">
              {gap.action}
            </LinkButton>
          </div>
        ))}
      </PanelBody>
    </Panel>
  );
}

function GroupProgressPanel({ projectId, progress, can }) {
  const { groups } = progress;

  if (groups.length === 0) {
    return (
      <Panel className="mb-6">
        <PanelHeader
          actions={
            can("project.groups.manage") ? (
              <LinkButton href={`/projects/${projectId}/settings/groups`} variant="secondary" size="sm">
                Create groups
              </LinkButton>
            ) : null
          }
        >
          <PanelTitle>Survey groups</PanelTitle>
          <PanelDescription>
            No survey groups have been created. Groups are the field teams that
            fieldwork tasks are assigned to.
          </PanelDescription>
        </PanelHeader>
      </Panel>
    );
  }

  return (
    <Panel className="mb-6">
      <PanelHeader
        actions={
          can("project.groups.manage") ? (
            <LinkButton href={`/projects/${projectId}/settings/groups`} variant="secondary" size="sm">
              Manage groups
            </LinkButton>
          ) : null
        }
      >
        <PanelTitle>Survey groups and fieldwork progress</PanelTitle>
        <PanelDescription>
          Membership, route assignment and submissions for each field team.
        </PanelDescription>
      </PanelHeader>

      <Table>
        <THead>
          <TR>
            <TH>Group</TH>
            <TH>Route</TH>
            <TH numeric>Members</TH>
            <TH numeric>Tasks</TH>
            <TH numeric>Submitted</TH>
            <TH>Progress</TH>
          </TR>
        </THead>
        <TBody>
          {groups.map((g) => (
            <TR key={g.id}>
              <TD>
                <div className="flex items-center gap-2">
                  {g.colour ? (
                    <span
                      aria-hidden
                      className="inline-block size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: g.colour }}
                    />
                  ) : null}
                  <span className="font-medium text-navy-900">{g.name}</span>
                </div>
                {g.label ? (
                  <p className="mt-0.5 text-data-xs text-ink-500">{g.label}</p>
                ) : null}
              </TD>

              <TD>
                {g.routes.length === 0 ? (
                  <span className="text-ink-400">Not assigned</span>
                ) : (
                  g.routes.map((r) => (
                    <div key={r.id}>
                      <span className="font-medium">{r.route_number}</span>
                      <span className="ml-1.5 text-data-xs text-ink-500">{r.name}</span>
                    </div>
                  ))
                )}
              </TD>

              <TD numeric>
                <span className="font-medium">{g.memberCount}</span>
                {g.plannedSize !== null ? (
                  <span className="text-ink-500"> / {g.plannedSize}</span>
                ) : null}
                {g.pendingInvitations > 0 ? (
                  <p className="text-data-xs text-amber-700">
                    +{g.pendingInvitations} invited
                  </p>
                ) : null}
                {g.staffingGap !== null && g.staffingGap > 0 ? (
                  <p className="text-data-xs text-ink-500">
                    {g.staffingGap} to invite
                  </p>
                ) : null}
              </TD>

              <TD numeric>
                {g.taskCount === 0 ? (
                  <span className="text-ink-400">—</span>
                ) : (
                  <>
                    <span className="font-medium">{g.taskCount}</span>
                    <p className="text-data-xs text-ink-500">
                      {g.tasksComplete} done
                    </p>
                  </>
                )}
              </TD>

              <TD numeric>
                <span className="font-medium">{g.submittedCount}</span>
                {g.targetCount !== null ? (
                  <span className="text-ink-500"> / {g.targetCount}</span>
                ) : null}
              </TD>

              <TD>
                {g.completionShare === null ? (
                  <span className="text-data-xs text-ink-500">
                    {g.taskCount === 0 ? "No tasks" : "No target set"}
                  </span>
                ) : (
                  <Progress
                    value={g.completionShare * 100}
                    tone={g.completionShare >= 1 ? "success" : "info"}
                    className="min-w-24"
                  />
                )}
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>

      <PanelFooter>
        <p className="text-data-xs text-ink-500">
          A target of zero and no target are different: where no target has been
          set, progress is shown as unmeasured rather than complete.
        </p>
      </PanelFooter>
    </Panel>
  );
}

function sections(projectId, counts) {
  const base = `/projects/${projectId}`;
  return [
    {
      href: `${base}/network`,
      label: "Transport Network",
      description: "Routes, alignments, stops, zones and road segments.",
      icon: RouteIcon,
      capability: "network.view",
      count: counts.routes ?? 0,
    },
    {
      href: `${base}/surveys`,
      label: "Survey Management",
      description: "Survey instruments, questions, assignments and tasks.",
      icon: FileText,
      capability: "survey.view",
      count: counts.instruments ?? 0,
    },
    {
      href: `${base}/fieldwork`,
      label: "Fieldwork",
      description: "Assigned tasks, submissions and progress.",
      icon: ClipboardList,
      capability: "fieldwork.viewOwn",
      count: counts.tasks ?? 0,
    },
    {
      href: `${base}/gis`,
      label: "GIS Workspace",
      description: "The network and analysis layers on an interactive map.",
      icon: MapPin,
      capability: "network.view",
      count: null,
    },
    {
      href: `${base}/data`,
      label: "Data Management",
      description: "Review, validate and correct submitted observations.",
      icon: Database,
      capability: "fieldwork.viewAll",
      count: counts.observations ?? 0,
    },
    {
      href: `${base}/analysis`,
      label: "Engineering Analysis",
      description: "Demand, load profiles, OD, speed-delay and route performance.",
      icon: LineChart,
      capability: "analysis.view",
      count: counts.analysisRuns ?? 0,
    },
    {
      href: `${base}/scenarios`,
      label: "Scenario Evaluation",
      description: "Compare a baseline against alternative configurations.",
      icon: RouteIcon,
      capability: "scenario.view",
      count: counts.scenarios ?? 0,
    },
    {
      href: `${base}/reports`,
      label: "Reports",
      description: "Build and generate technical reports and exports.",
      icon: FileText,
      capability: "report.view",
      count: counts.reports ?? 0,
    },
    {
      href: `${base}/settings/members`,
      label: "Members and groups",
      description: "Project membership, roles and survey teams.",
      icon: Users,
      capability: "project.members.manage",
      count: counts.members ?? 0,
    },
  ];
}

/**
 * Stops still carrying the template's placeholder position.
 *
 * These are counted separately because they are the single most common reason
 * an accessibility or load-profile analysis cannot run, and the dashboard
 * should say so before fieldwork rather than after.
 */
async function countStopsNeedingPosition(supabase, projectId) {
  if (!supabase) return 0;
  const { count } = await supabase
    .from("stops")
    .select("id", { count: "exact", head: true })
    .eq("project_id", projectId)
    .contains("metadata", { needsPositioning: true });
  return count ?? 0;
}
