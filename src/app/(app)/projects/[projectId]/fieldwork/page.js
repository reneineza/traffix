import Link from "next/link";
import { ClipboardList, Smartphone } from "lucide-react";

import { requireProject, getCurrentUser } from "@/lib/auth/guards.js";
import { getFieldworkTasks, getGroupProgress } from "@/lib/data/queries.js";
import { formatDate, formatRelative, humaniseEnum, pluralise } from "@/lib/utils.js";
import {
  Alert,
  Badge,
  EmptyState,
  LinkButton,
  PageHeader,
  Panel,
  PanelBody,
  PanelDescription,
  PanelHeader,
  PanelTitle,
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

export const metadata = { title: "Fieldwork" };

/**
 * Fieldwork monitoring.
 *
 * A manager sees every task and the progress of each team. A surveyor sees
 * only their own and their group's work, which is what RLS returns for them
 * anyway — the capability check here simply changes what the page offers to
 * render.
 */
export default async function FieldworkPage({ params }) {
  const { projectId } = await params;
  const ctx = await requireProject(projectId, "fieldwork.viewOwn");
  const user = await getCurrentUser();

  const seesAll = ctx.can("fieldwork.viewAll");

  const [tasks, progress] = await Promise.all([
    getFieldworkTasks(projectId),
    seesAll ? getGroupProgress(projectId) : Promise.resolve(null),
  ]);

  const myTasks = tasks.filter((t) => t.assignee_id === user.id);
  const otherTasks = tasks.filter((t) => t.assignee_id !== user.id);

  const active = tasks.filter(
    (t) => t.status !== "complete" && t.status !== "cancelled"
  );
  const totalSubmitted = tasks.reduce((acc, t) => acc + (t.submitted_count ?? 0), 0);
  const withTargets = tasks.filter((t) => t.target_count);
  const totalTarget = withTargets.reduce((acc, t) => acc + t.target_count, 0);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Fieldwork"
        description={
          seesAll
            ? "Survey tasks across every team, and what each has submitted so far."
            : "Your assigned survey tasks."
        }
        actions={
          <LinkButton href="/field" variant="primary">
            <Smartphone className="size-4" aria-hidden />
            Open field mode
          </LinkButton>
        }
      />

      {tasks.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No fieldwork tasks yet"
          description={
            seesAll
              ? "Tasks are generated when a survey is assigned to a group. Set up your instruments and assign them in Survey Management."
              : "You have not been assigned any survey tasks on this project yet."
          }
          action={
            ctx.can("survey.assign") ? (
              <LinkButton href={`/projects/${projectId}/surveys`} variant="primary">
                Assign a survey
              </LinkButton>
            ) : null
          }
        />
      ) : (
        <div className="space-y-5">
          {/* Summary */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Tasks" value={tasks.length} hint={`${active.length} outstanding`} />
            <StatTile
              label="Observations submitted"
              value={totalSubmitted}
              hint={
                totalTarget > 0
                  ? `Against a target of ${totalTarget}`
                  : "No targets set"
              }
            />
            <StatTile
              label="Tasks complete"
              value={tasks.filter((t) => t.status === "complete").length}
              tone="positive"
            />
            <StatTile
              label="Not started"
              value={tasks.filter((t) => t.status === "assigned").length}
              tone={
                tasks.filter((t) => t.status === "assigned").length > 0
                  ? "caution"
                  : "default"
              }
            />
          </div>

          {/* Group progress */}
          {seesAll && progress?.groups?.length > 0 ? (
            <Panel>
              <PanelHeader>
                <PanelTitle>Progress by team</PanelTitle>
                <PanelDescription>
                  Where a team has no target set, progress is shown as unmeasured
                  rather than complete.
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
                  {progress.groups.map((g) => (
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
                          <span className="font-medium">{g.name}</span>
                        </div>
                      </TD>
                      <TD className="text-data-xs">
                        {g.routes.length > 0
                          ? g.routes.map((r) => r.route_number).join(", ")
                          : "—"}
                      </TD>
                      <TD numeric>{g.memberCount}</TD>
                      <TD numeric>
                        {g.tasksComplete}/{g.taskCount}
                      </TD>
                      <TD numeric className="font-medium">
                        {g.submittedCount}
                      </TD>
                      <TD>
                        {g.completionShare === null ? (
                          <span className="text-data-xs text-ink-500">
                            {g.taskCount === 0 ? "No tasks" : "No target"}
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
            </Panel>
          ) : null}

          {/* My tasks */}
          {myTasks.length > 0 ? (
            <TaskTable
              title="Your tasks"
              description="Open field mode on a phone to record observations, including offline."
              tasks={myTasks}
              projectId={projectId}
              showAssignee={false}
            />
          ) : null}

          {/* Everyone else */}
          {seesAll && otherTasks.length > 0 ? (
            <TaskTable
              title="All project tasks"
              description={`${pluralise(otherTasks.length, "task")} assigned to other members of the project.`}
              tasks={otherTasks}
              projectId={projectId}
              showAssignee
            />
          ) : null}
        </div>
      )}
    </div>
  );
}

function TaskTable({ title, description, tasks, projectId, showAssignee }) {
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>{title}</PanelTitle>
        {description ? <PanelDescription>{description}</PanelDescription> : null}
      </PanelHeader>
      <Table>
        <THead>
          <TR>
            <TH>Task</TH>
            {showAssignee ? <TH>Assigned to</TH> : null}
            <TH>Route</TH>
            <TH>Period</TH>
            <TH>Scheduled</TH>
            <TH numeric>Submitted</TH>
            <TH>Status</TH>
          </TR>
        </THead>
        <TBody>
          {tasks.map((t) => (
            <TR key={t.id}>
              <TD>
                <Link
                  href={`/field/task/${t.id}`}
                  className="font-medium text-engineering-700 hover:underline"
                >
                  {t.title}
                </Link>
                <p className="text-data-xs text-ink-500">
                  {t.survey_instruments?.title}
                  {t.survey_instruments && !t.survey_instruments.is_published ? (
                    <Badge tone="warning" className="ml-1.5">
                      draft
                    </Badge>
                  ) : null}
                </p>
              </TD>

              {showAssignee ? (
                <TD className="text-data-xs">
                  {t.profiles?.full_name ?? (
                    <span className="text-amber-700">Unassigned</span>
                  )}
                  {t.survey_groups?.name ? (
                    <p className="text-ink-500">{t.survey_groups.name}</p>
                  ) : null}
                </TD>
              ) : null}

              <TD className="text-data-xs">
                {t.routes ? (
                  <>
                    <span className="font-medium">{t.routes.route_number}</span>
                    {t.direction ? (
                      <p className="text-ink-500">{humaniseEnum(t.direction)}</p>
                    ) : null}
                  </>
                ) : (
                  "—"
                )}
              </TD>

              <TD className="text-data-xs">
                {t.period ? humaniseEnum(t.period) : "—"}
              </TD>

              <TD className="whitespace-nowrap text-data-xs">
                {t.scheduled_date ? formatDate(t.scheduled_date) : "—"}
              </TD>

              <TD numeric>
                <span className="font-medium">{t.submitted_count}</span>
                {t.target_count ? (
                  <span className="text-ink-500"> / {t.target_count}</span>
                ) : null}
                {t.started_at ? (
                  <p className="text-data-xs text-ink-500">
                    last {formatRelative(t.updated_at ?? t.started_at)}
                  </p>
                ) : null}
              </TD>

              <TD>
                <StatusBadge status={t.status} />
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </Panel>
  );
}
