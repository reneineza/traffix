import Link from "next/link";
import { Database, ShieldCheck } from "lucide-react";

import { requireProject } from "@/lib/auth/guards.js";
import {
  getCorrections,
  getIssueSummary,
  getObservationSummary,
  getObservations,
  getValidationIssues,
} from "@/lib/data/queries.js";
import { formatDateTime, humaniseEnum, pluralise } from "@/lib/utils.js";
import {
  Alert,
  EmptyState,
  PageHeader,
  Panel,
  PanelBody,
  PanelDescription,
  PanelFooter,
  PanelHeader,
  PanelTitle,
  StatTile,
  StatusBadge,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui/index.js";

import { ReviewTable } from "./review-table.js";
import { IssueList } from "./issue-list.js";
import { DataExportButtons } from "./data-export-buttons.js";

export const metadata = { title: "Data Management" };

/**
 * Data management.
 *
 * Where submitted observations are reviewed, validated, corrected or rejected.
 * The organising principle is that raw field data is never silently altered:
 * review changes status, correction is logged against the original value, and
 * both are visible here.
 */
export default async function DataManagementPage({ params, searchParams }) {
  const { projectId } = await params;
  const query = await searchParams;
  const ctx = await requireProject(projectId, "fieldwork.viewAll");

  const statusFilter =
    typeof query?.status === "string" ? query.status : null;
  const typeFilter = typeof query?.type === "string" ? query.type : null;

  const [summary, issueSummary, observations, issues, corrections] = await Promise.all([
    getObservationSummary(projectId),
    getIssueSummary(projectId),
    getObservations(projectId, {
      statuses: statusFilter ? [statusFilter] : null,
      surveyType: typeFilter,
      limit: 500,
    }),
    getValidationIssues(projectId, { status: "open" }),
    getCorrections(projectId, { limit: 50 }),
  ]);

  const canReview = ctx.can("data.review");

  if (summary.total === 0) {
    return (
      <div className="mx-auto max-w-6xl">
        <PageHeader
          title="Data Management"
          description="Review, validate and correct submitted field observations."
        />
        <EmptyState
          icon={Database}
          title="No observations submitted yet"
          description="Once surveyors begin submitting, their records appear here for review. Nothing enters the engineering analysis until it has been validated."
          action={
            <Link
              href={`/projects/${projectId}/fieldwork`}
              className="rounded-control bg-engineering-600 px-4 py-2 text-data-sm font-medium text-white"
            >
              View fieldwork tasks
            </Link>
          }
        />
      </div>
    );
  }

  const awaitingReview = summary.byStatus.raw ?? 0;
  const flagged = summary.byStatus.flagged ?? 0;
  const validated = summary.byStatus.validated ?? 0;
  const rejected = summary.byStatus.rejected ?? 0;
  const corrected = summary.byStatus.corrected ?? 0;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Data Management"
        description="Raw submissions are never altered in place. Review sets a record's status; a correction records the original value in an append-only log alongside the reason for the change."
        actions={
          <DataExportButtons
            projectId={projectId}
            projectName={ctx.project.name}
            observations={observations}
          />
        }
      />

      {/* Lifecycle counts */}
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatTile
          label="Awaiting review"
          value={awaitingReview}
          tone={awaitingReview > 0 ? "caution" : "default"}
          hint="Not yet used in analysis"
        />
        <StatTile
          label="Flagged"
          value={flagged}
          tone={flagged > 0 ? "caution" : "default"}
          hint="Open quality issue"
        />
        <StatTile label="Validated" value={validated} tone="positive" hint="Used in analysis" />
        <StatTile label="Corrected" value={corrected} hint="Original value retained" />
        <StatTile
          label="Rejected"
          value={rejected}
          tone={rejected > 0 ? "negative" : "default"}
          hint="Excluded from analysis"
        />
      </div>

      {/* Review backlog prompt */}
      {awaitingReview > 0 && canReview ? (
        <Alert tone="info" className="mb-5" title="Observations awaiting review">
          {pluralise(awaitingReview, "observation")} {awaitingReview === 1 ? "has" : "have"} not
          been reviewed. Analyses use validated records by default, so these do
          not yet contribute to any result.
        </Alert>
      ) : null}

      {/* Open issues */}
      {issueSummary.open > 0 ? (
        <Panel className="mb-5">
          <PanelHeader>
            <PanelTitle>Open data quality issues</PanelTitle>
            <PanelDescription>
              Raised automatically on submission, or manually during review.
              Error-level issues keep a record out of the analysis pool until
              they are resolved.
            </PanelDescription>
          </PanelHeader>
          <PanelBody className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <StatTile label="Open issues" value={issueSummary.open} />
              <StatTile
                label="Errors"
                value={issueSummary.errors}
                tone={issueSummary.errors > 0 ? "negative" : "default"}
              />
              <StatTile
                label="Warnings"
                value={issueSummary.warnings}
                tone={issueSummary.warnings > 0 ? "caution" : "default"}
              />
            </div>

            {/* Issue counts by rule, so a systematic problem is obvious. */}
            {Object.keys(issueSummary.byRule).length > 0 ? (
              <div>
                <h3 className="mb-2 text-data-xs font-semibold uppercase tracking-wide text-ink-600">
                  By rule
                </h3>
                <ul className="space-y-1">
                  {Object.entries(issueSummary.byRule)
                    .sort((a, b) => b[1] - a[1])
                    .map(([rule, count]) => (
                      <li
                        key={rule}
                        className="flex items-baseline justify-between gap-3 text-data-sm"
                      >
                        <span className="text-ink-700">{explainRule(rule)}</span>
                        <span className="tabular font-medium text-navy-900">{count}</span>
                      </li>
                    ))}
                </ul>
              </div>
            ) : null}
          </PanelBody>
        </Panel>
      ) : null}

      <IssueList
        projectId={projectId}
        issues={issues}
        canResolve={ctx.can("data.flag")}
        className="mb-5"
      />

      {/* Observations */}
      <ReviewTable
        projectId={projectId}
        observations={observations}
        canReview={canReview}
        canCorrect={ctx.can("data.correct")}
        statusFilter={statusFilter}
        typeFilter={typeFilter}
        summary={summary}
        className="mb-5"
      />

      {/* Correction log */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Correction log</PanelTitle>
          <PanelDescription>
            Append-only. Every change to a submitted value is recorded here with
            its original value and the reason given.
          </PanelDescription>
        </PanelHeader>

        {corrections.length === 0 ? (
          <PanelBody>
            <p className="flex items-center gap-2 text-data-sm text-ink-600">
              <ShieldCheck className="size-4 shrink-0 text-moss-500" aria-hidden />
              No corrections have been applied. Every value in this dataset is
              exactly as submitted from the field.
            </p>
          </PanelBody>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>When</TH>
                <TH>Field</TH>
                <TH numeric>Original</TH>
                <TH numeric>Corrected to</TH>
                <TH>Reason</TH>
                <TH>By</TH>
              </TR>
            </THead>
            <TBody>
              {corrections.map((c) => (
                <TR key={c.id}>
                  <TD className="whitespace-nowrap text-data-xs text-ink-500">
                    {formatDateTime(c.corrected_at)}
                  </TD>
                  <TD className="font-mono text-data-xs">{c.field_path}</TD>
                  <TD numeric className="text-clay-700 line-through">
                    {formatJson(c.previous_value)}
                  </TD>
                  <TD numeric className="font-medium text-moss-700">
                    {formatJson(c.new_value)}
                  </TD>
                  <TD className="max-w-xs text-data-xs leading-relaxed">{c.reason}</TD>
                  <TD className="text-data-xs">{c.profiles?.full_name ?? "—"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}

        <PanelFooter>
          <p className="text-data-xs text-ink-500">
            Corrections cannot be edited or deleted. The database grants no
            update or delete permission on this table.
          </p>
        </PanelFooter>
      </Panel>
    </div>
  );
}

function formatJson(value) {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** Plain-English description of an automatic rule code. */
function explainRule(code) {
  const map = {
    MISSING_REQUIRED: "A required field was left empty",
    MISSING_TIMESTAMP: "No observation time recorded",
    TIMESTAMP_IN_FUTURE: "Observation time is in the future",
    COORDS_OUT_OF_AREA: "Position falls outside the study area",
    STOP_NOT_ON_ROUTE: "Stop is not on the route in that direction",
    SEQUENCE_MISMATCH: "Stop sequence does not match the route configuration",
    LOAD_BELOW_BOARDINGS: "Observed load is below the boardings at that stop",
    ALIGHTINGS_EXCEED_LOAD: "More alighted than were on board",
    DEPARTURE_BEFORE_ARRIVAL: "Departure precedes arrival",
    COUNT_IMPLAUSIBLE: "Unusually high count at a single stop",
    SPEED_IMPLAUSIBLE_HIGH: "Implied speed is not physically plausible",
    SPEED_IMPLAUSIBLE_LOW: "Implied speed is very low",
    DELAY_EXCEEDS_TRAVEL_TIME: "Itemised delays exceed the travel time",
    DISTANCE_MISSING: "No measured distance recorded",
    OD_ORIGIN_UNCODED: "No origin recorded",
    OD_DESTINATION_UNCODED: "No destination recorded",
    OD_SAME_ORIGIN_DESTINATION: "Origin and destination are the same stop",
    MANUAL_REVIEW: "Raised manually during review",
  };
  return map[code] ?? code;
}
