import { requireProject } from "@/lib/auth/guards.js";
import { getObservationSummary } from "@/lib/data/queries.js";
import {
  DEFAULT_SECTION_KEYS,
  REPORT_SECTIONS,
  buildReport,
} from "@/lib/data/report-builder.js";
import { PageHeader, Alert } from "@/components/ui/index.js";
import { ReportWorkspace } from "./report-workspace.js";

export const metadata = { title: "Reports" };

/**
 * Report builder.
 *
 * Sections are generated from live project data. Sections requiring
 * engineering judgement — the executive summary, conclusions and
 * recommendations — are produced as a brief with a checklist, never as
 * fabricated prose.
 */
export default async function ReportsPage({ params, searchParams }) {
  const { projectId } = await params;
  const query = await searchParams;
  const ctx = await requireProject(projectId, "report.view");

  const selectedKeys =
    typeof query?.sections === "string"
      ? query.sections.split(",").filter(Boolean)
      : DEFAULT_SECTION_KEYS;

  const summary = await getObservationSummary(projectId);

  const { sections, warnings } = await buildReport(
    projectId,
    ctx.project,
    selectedKeys,
    {}
  );

  const deliverable = ctx.project.metadata?.deliverable;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Reports"
        description="Build a technical report from the project data. Every figure comes from the analysis engine and carries its confidence level, limitations and assumptions into the generated document."
      />

      {summary.total === 0 ? (
        <Alert tone="warning" className="mb-5" title="No observations yet">
          A report can be generated, but its analysis sections will report that
          no data are available. Nothing is simulated to fill the gap.
        </Alert>
      ) : (summary.byStatus.validated ?? 0) === 0 ? (
        <Alert tone="warning" className="mb-5" title="No validated observations">
          {summary.total} observation{summary.total === 1 ? " has" : "s have"} been
          submitted but none has been validated. Analyses use validated records
          by default, so the analysis sections will be empty until the data
          review is done.
        </Alert>
      ) : null}

      {warnings.length > 0 ? (
        <Alert tone="info" className="mb-5" title="Notes on this report">
          <ul className="mt-1 list-inside list-disc space-y-0.5">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {deliverable ? (
        <Alert tone="neutral" className="mb-5" title={`Required deliverable: ${deliverable.title}`}>
          <p>For {deliverable.audience}. The brief requires:</p>
          <ol className="mt-1.5 list-inside list-decimal space-y-0.5">
            {deliverable.requiredSections?.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </Alert>
      ) : null}

      <ReportWorkspace
        projectId={projectId}
        project={ctx.project}
        sections={sections}
        allSections={REPORT_SECTIONS}
        selectedKeys={selectedKeys}
        canCreate={ctx.can("report.create")}
      />
    </div>
  );
}
