import Link from "next/link";
import { ChevronRight, ClipboardList, MapPin } from "lucide-react";

import { getCurrentUser, getAccessibleProjects } from "@/lib/auth/guards.js";
import { getFieldworkTasks } from "@/lib/data/queries.js";
import { formatDate, humaniseEnum } from "@/lib/utils.js";
import { EmptyState, Progress, StatusBadge } from "@/components/ui/index.js";
import { TaskCacheSync } from "@/components/field/task-cache-sync.js";

export const metadata = { title: "My fieldwork" };

/**
 * Field task list.
 *
 * Shows the tasks assigned to the signed-in surveyor across every project they
 * belong to. RLS already restricts a surveyor to their own and their group's
 * tasks, so the query asks for everything and receives only what they may see.
 */
export default async function FieldHomePage() {
  const user = await getCurrentUser();
  const projects = await getAccessibleProjects();

  const taskLists = await Promise.all(
    projects.map(async (p) => ({
      project: p,
      tasks: await getFieldworkTasks(p.id, { assigneeId: user.id }),
    }))
  );

  // Also pick up tasks addressed to the surveyor's group rather than to them
  // personally — the common case when a lecturer assigns work to a whole team.
  const groupTaskLists = await Promise.all(
    projects.map(async (p) => ({
      project: p,
      tasks: (await getFieldworkTasks(p.id)).filter(
        (t) => t.assignee_id !== user.id
      ),
    }))
  );

  const withWork = taskLists.filter((l) => l.tasks.length > 0);
  const groupWork = groupTaskLists.filter((l) => l.tasks.length > 0);

  const allTasks = withWork.flatMap((l) => l.tasks);
  const active = allTasks.filter((t) => t.status !== "complete" && t.status !== "cancelled");

  return (
    <div className="pb-8">
      {/* Cache the task list for offline use. */}
      <TaskCacheSync
        tasks={[...withWork, ...groupWork].flatMap((l) =>
          l.tasks.map((t) => ({ ...t, project_id: l.project.id }))
        )}
      />

      <div className="px-4 pt-5">
        <h1 className="text-lg font-semibold text-navy-900">
          {firstName(user?.fullName)}&rsquo;s fieldwork
        </h1>
        <p className="mt-1 text-data-sm leading-relaxed text-ink-600">
          {active.length === 0
            ? "You have no outstanding tasks."
            : `${active.length} task${active.length === 1 ? "" : "s"} to complete.`}
        </p>
      </div>

      {withWork.length === 0 && groupWork.length === 0 ? (
        <div className="px-4 pt-6">
          <EmptyState
            icon={ClipboardList}
            title="No fieldwork assigned yet"
            description="When your project manager assigns you a survey task, it appears here. Open this screen once while you have a connection and it will stay available offline."
          />
        </div>
      ) : (
        <div className="mt-5 space-y-6">
          {withWork.map(({ project, tasks }) => (
            <TaskGroup
              key={project.id}
              title={project.name}
              subtitle={project.code}
              tasks={tasks}
            />
          ))}

          {groupWork.map(({ project, tasks }) => (
            <TaskGroup
              key={`group-${project.id}`}
              title={`${project.name} — team tasks`}
              subtitle="Assigned to your group rather than to you personally"
              tasks={tasks}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function TaskGroup({ title, subtitle, tasks }) {
  return (
    <section>
      <div className="px-4 pb-2">
        <h2 className="text-data-sm font-semibold text-navy-900">{title}</h2>
        {subtitle ? (
          <p className="text-data-xs text-ink-500">{subtitle}</p>
        ) : null}
      </div>

      <ul className="divide-y divide-border-subtle border-y border-border-subtle bg-surface">
        {tasks.map((task) => (
          <li key={task.id}>
            <Link
              href={`/field/task/${task.id}`}
              className="flex items-center gap-3 px-4 py-4 active:bg-surface-sunken"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-navy-900">
                    {task.title}
                  </span>
                  <StatusBadge status={task.status} />
                </div>

                <p className="mt-1 text-data-xs text-ink-600">
                  {task.survey_instruments?.title ??
                    humaniseEnum(task.survey_instruments?.survey_type)}
                </p>

                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-data-xs text-ink-500">
                  {task.routes ? (
                    <span className="flex items-center gap-1">
                      <MapPin className="size-3" aria-hidden />
                      Route {task.routes.route_number}
                    </span>
                  ) : null}
                  {task.direction ? <span>{humaniseEnum(task.direction)}</span> : null}
                  {task.period ? <span>{humaniseEnum(task.period)}</span> : null}
                  {task.scheduled_date ? (
                    <span>{formatDate(task.scheduled_date)}</span>
                  ) : null}
                </div>

                {task.target_count ? (
                  <Progress
                    value={task.submitted_count}
                    max={task.target_count}
                    className="mt-2 max-w-48"
                    label={`${task.submitted_count} of ${task.target_count} submitted`}
                    tone={
                      task.submitted_count >= task.target_count ? "success" : "info"
                    }
                  />
                ) : task.submitted_count > 0 ? (
                  <p className="mt-1.5 text-data-xs font-medium text-moss-600">
                    {task.submitted_count} submitted
                  </p>
                ) : null}
              </div>

              <ChevronRight className="size-5 shrink-0 text-ink-400" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function firstName(fullName) {
  if (!fullName) return "Your";
  return `${String(fullName).trim().split(/\s+/)[0]}`;
}
