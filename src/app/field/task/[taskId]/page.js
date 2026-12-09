import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Info } from "lucide-react";

import { getCurrentUser, getAccessibleProjects } from "@/lib/auth/guards.js";
import {
  getFieldworkTask,
  getInstrument,
  getRouteStops,
  getZones,
} from "@/lib/data/queries.js";
import { DEFAULT_VEHICLE_CLASSES } from "@/lib/survey/schema.js";
import { humaniseEnum } from "@/lib/utils.js";
import { Alert, StatusBadge } from "@/components/ui/index.js";
import { SurveyForm } from "@/components/field/survey-form.js";
import { TaskCacheSync } from "@/components/field/task-cache-sync.js";

export async function generateMetadata({ params }) {
  const { taskId } = await params;
  return { title: `Task ${String(taskId).slice(0, 8)}` };
}

/**
 * Field data entry for one task.
 *
 * Loads the task, its instrument and the reference data the form needs, then
 * caches all of it so the screen keeps working if the connection drops
 * mid-shift.
 */
export default async function FieldTaskPage({ params }) {
  const { taskId } = await params;

  await getCurrentUser();
  const projects = await getAccessibleProjects();

  // The task id alone does not say which project it belongs to, so each
  // accessible project is checked. RLS returns nothing for a task the caller
  // may not see, so this cannot leak another project's work.
  let task = null;
  let projectId = null;

  for (const project of projects) {
    const found = await getFieldworkTask(project.id, taskId);
    if (found) {
      task = found;
      projectId = project.id;
      break;
    }
  }

  if (!task) notFound();

  const instrument = await getInstrument(projectId, task.instrument_id);
  if (!instrument) notFound();

  const [routeStops, zones] = await Promise.all([
    task.route_id
      ? getRouteStops(projectId, task.route_id, { direction: task.direction })
      : Promise.resolve([]),
    getZones(projectId),
  ]);

  const taskWithProject = { ...task, project_id: projectId };

  return (
    <div>
      <TaskCacheSync
        tasks={[taskWithProject]}
        reference={{
          kind: `instrument-${instrument.id}`,
          projectId,
          data: { instrument, routeStops, zones },
        }}
      />

      {/* Task header */}
      <div className="border-b border-border-subtle bg-surface px-4 py-4">
        <Link
          href="/field"
          className="mb-2 inline-flex items-center gap-1 text-data-xs font-medium text-engineering-600"
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          All tasks
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-base font-semibold text-navy-900">{task.title}</h1>
          <StatusBadge status={task.status} />
        </div>

        <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 text-data-xs">
          <Detail label="Survey">{instrument.title}</Detail>
          {task.routes ? (
            <Detail label="Route">
              {task.routes.route_number} — {task.routes.name}
            </Detail>
          ) : null}
          {task.direction ? (
            <Detail label="Direction">{humaniseEnum(task.direction)}</Detail>
          ) : null}
          {task.period ? (
            <Detail label="Period">{humaniseEnum(task.period)}</Detail>
          ) : null}
          {task.stops ? (
            <Detail label="Stop">
              {task.stops.name} ({task.stops.code})
            </Detail>
          ) : null}
          {task.target_count ? (
            <Detail label="Target">
              {task.submitted_count} of {task.target_count} submitted
            </Detail>
          ) : (
            <Detail label="Submitted">{task.submitted_count}</Detail>
          )}
        </dl>
      </div>

      {/* Instructions */}
      {task.instructions || instrument.instructions ? (
        <details className="border-b border-border-subtle bg-engineering-50/40 px-4 py-3" open>
          <summary className="flex cursor-pointer items-center gap-2 text-data-sm font-medium text-engineering-900">
            <Info className="size-4 shrink-0" aria-hidden />
            How to carry out this survey
          </summary>
          <div className="mt-2 space-y-2 text-data-sm leading-relaxed text-engineering-900">
            {(task.instructions ?? instrument.instructions ?? "")
              .split("\n")
              .filter(Boolean)
              .map((line, i) => (
                <p key={i} className="flex gap-2">
                  <span
                    aria-hidden
                    className="mt-1.5 inline-block size-1.5 shrink-0 rounded-full bg-engineering-400"
                  />
                  <span>{line}</span>
                </p>
              ))}
          </div>
        </details>
      ) : null}

      {/* Unpublished instrument guard */}
      {!instrument.is_published ? (
        <div className="px-4 pt-4">
          <Alert tone="warning" title="This survey is not published">
            Your project manager has not published this instrument yet, so the
            questions may still change. Check before collecting a full shift of
            data against it.
          </Alert>
        </div>
      ) : null}

      {/* The form */}
      <SurveyForm
        task={taskWithProject}
        instrument={instrument}
        questions={instrument.survey_questions ?? []}
        stops={routeStops}
        zones={zones}
        vehicleClasses={DEFAULT_VEHICLE_CLASSES}
      />
    </div>
  );
}

function Detail({ label, children }) {
  return (
    <div className="min-w-0">
      <dt className="text-ink-500">{label}</dt>
      <dd className="truncate font-medium text-navy-900">{children}</dd>
    </div>
  );
}
