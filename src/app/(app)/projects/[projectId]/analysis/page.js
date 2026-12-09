import Link from "next/link";
import { LineChart as LineChartIcon } from "lucide-react";

import { requireProject } from "@/lib/auth/guards.js";
import { getRoutes, getObservationSummary } from "@/lib/data/queries.js";
import { runAnalysis } from "@/lib/data/analysis-runner.js";
import { METHODS } from "@/lib/engineering/index.js";
import { CONFIDENCE } from "@/lib/engineering/result.js";
import { humaniseEnum } from "@/lib/utils.js";
import {
  Alert,
  ConfidenceBadge,
  EmptyState,
  LimitationsPanel,
  LinkButton,
  PageHeader,
  Panel,
  PanelBody,
  PanelDescription,
  PanelHeader,
  PanelTitle,
  ProvenancePanel,
} from "@/components/ui/index.js";

import { AnalysisFilters } from "./analysis-filters.js";
import { BoardingAlightingView } from "./views/boarding-alighting-view.js";
import { PassengerLoadView } from "./views/passenger-load-view.js";
import { OdMatrixView } from "./views/od-matrix-view.js";
import { SpeedDelayView } from "./views/speed-delay-view.js";
import { TrafficVolumeView } from "./views/traffic-volume-view.js";
import { AccessibilityView } from "./views/accessibility-view.js";
import { RoutePerformanceView } from "./views/route-performance-view.js";

export const metadata = { title: "Engineering Analysis" };

/**
 * Engineering analysis.
 *
 * One analysis at a time, chosen by the `kind` query parameter, with its
 * filters in the URL so a particular view can be linked to or cited.
 *
 * Every analysis renders in the same frame: the figures, then the confidence
 * qualifier, then the limitations and assumptions, then the provenance. That
 * ordering is deliberate — the caveats are not a footnote to be collapsed, and
 * a reader who has seen the numbers has seen what they rest on.
 */
export default async function AnalysisPage({ params, searchParams }) {
  const { projectId } = await params;
  const query = await searchParams;
  const ctx = await requireProject(projectId, "analysis.view");

  const kind = typeof query?.kind === "string" ? query.kind : "boarding_alighting";
  const method = METHODS[kind];

  const [routes, summary] = await Promise.all([
    getRoutes(projectId),
    getObservationSummary(projectId),
  ]);

  // Filters from the URL.
  const routeIds = toArray(query?.route);
  const directions = toArray(query?.direction);
  const periods = toArray(query?.period);
  const provisional = query?.provisional === "1";
  const radiusM = numParam(query?.radius, 400);
  const circuityFactor = numParam(query?.circuity, null);
  const referenceSpeedKph = numParam(query?.refSpeed, null);
  const odBasis = typeof query?.basis === "string" ? query.basis : "stop";
  const applyWeights = query?.weighted === "1";

  if (!method) {
    return (
      <div className="mx-auto max-w-6xl">
        <PageHeader title="Engineering Analysis" />
        <Alert tone="warning" title="Unknown analysis">
          No analysis named &ldquo;{kind}&rdquo; is implemented.{" "}
          <Link href={`/projects/${projectId}/analysis`} className="underline">
            Return to passenger demand
          </Link>
          .
        </Alert>
      </div>
    );
  }

  // No field data at all: say so once, clearly, rather than rendering seven
  // empty analyses.
  if (summary.total === 0) {
    return (
      <div className="mx-auto max-w-6xl">
        <PageHeader
          title="Engineering Analysis"
          description="Passenger demand, load profiles, origin-destination matrices, journey time and delay, traffic volumes, accessibility and route performance."
        />
        <EmptyState
          icon={LineChartIcon}
          title="No observations have been submitted yet"
          description="Every analysis is computed from field observations. Once surveyors begin submitting, the analyses become available here. Nothing is simulated or filled in while data are missing."
          action={
            <LinkButton href={`/projects/${projectId}/surveys`} variant="primary">
              Set up surveys and tasks
            </LinkButton>
          }
        />
      </div>
    );
  }

  const result = await runAnalysis(projectId, kind, {
    routeIds: routeIds.length ? routeIds : null,
    directions: directions.length ? directions : null,
    periods: periods.length ? periods : null,
    provisional,
    radiusM,
    circuityFactor,
    circuitySource:
      typeof query?.circuitySource === "string" ? query.circuitySource : null,
    referenceSpeedKph,
    referenceSpeedSource:
      typeof query?.refSpeedSource === "string" ? query.refSpeedSource : null,
    odBasis,
    applyWeights,
  });

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Engineering Analysis"
        description={method.summary}
        actions={
          ctx.can("analysis.run") ? (
            <LinkButton
              href={`/projects/${projectId}/analysis/runs`}
              variant="secondary"
            >
              Saved runs
            </LinkButton>
          ) : null
        }
      />

      {/* Analysis selector */}
      <nav className="mb-5 flex flex-wrap gap-1.5" aria-label="Analysis type">
        {Object.values(METHODS).map((m) => {
          const active = m.kind === kind;
          return (
            <Link
              key={m.kind}
              href={`/projects/${projectId}/analysis?kind=${m.kind}`}
              aria-current={active ? "page" : undefined}
              className={
                active
                  ? "rounded-control bg-engineering-600 px-2.5 py-1.5 text-data-sm font-medium text-white"
                  : "rounded-control border border-border-strong bg-surface px-2.5 py-1.5 text-data-sm font-medium text-ink-700 hover:bg-ink-50"
              }
            >
              {m.label}
            </Link>
          );
        })}
      </nav>

      {/* Filters */}
      <AnalysisFilters
        projectId={projectId}
        kind={kind}
        routes={routes}
        current={{
          routeIds,
          directions,
          periods,
          provisional,
          radiusM,
          circuityFactor,
          referenceSpeedKph,
          odBasis,
          applyWeights,
        }}
        className="mb-5"
      />

      {/* Method and confidence */}
      <Panel className="mb-5">
        <PanelHeader
          actions={<ConfidenceBadge confidence={result.confidence} />}
        >
          <PanelTitle>{method.label}</PanelTitle>
          <PanelDescription>
            Method{" "}
            <code className="font-mono text-data-xs text-ink-600">
              {result.methodRef}
            </code>
            . Documented in {method.documentedIn.split("#")[0]}.
          </PanelDescription>
        </PanelHeader>
      </Panel>

      {/* Insufficient data: explain what is needed, do not render empty charts */}
      {result.confidence === CONFIDENCE.INSUFFICIENT ? (
        <Panel>
          <PanelBody>
            <EmptyState
              icon={LineChartIcon}
              title="Not enough data for this analysis"
              description={result.limitations[0]}
              action={
                <div className="text-left">
                  <p className="mb-1.5 text-data-xs font-semibold uppercase tracking-wide text-ink-600">
                    This analysis needs
                  </p>
                  <ul className="space-y-1">
                    {method.requires.map((r) => (
                      <li key={r} className="flex gap-2 text-data-sm text-ink-700">
                        <span
                          aria-hidden
                          className="mt-1.5 inline-block size-1.5 shrink-0 rounded-full bg-ink-400"
                        />
                        {r}
                      </li>
                    ))}
                  </ul>
                </div>
              }
            />

            {/* What is actually in the project, so the gap is obvious. */}
            <div className="mt-6 border-t border-border-subtle pt-4">
              <h3 className="mb-2 text-data-xs font-semibold uppercase tracking-wide text-ink-600">
                Observations in this project
              </h3>
              <ul className="space-y-1">
                {Object.entries(summary.byType).map(([type, count]) => (
                  <li
                    key={type}
                    className="flex justify-between gap-3 text-data-sm text-ink-700"
                  >
                    <span>{humaniseEnum(type)}</span>
                    <span className="tabular font-medium">{count}</span>
                  </li>
                ))}
              </ul>
              {!provisional && (summary.byStatus.raw ?? 0) > 0 ? (
                <Alert tone="info" className="mt-4">
                  {summary.byStatus.raw} observation
                  {summary.byStatus.raw === 1 ? " is" : "s are"} still awaiting
                  review, and analyses use validated records by default. Turn on
                  &ldquo;include unreviewed&rdquo; in the filters above to see a
                  provisional result.
                </Alert>
              ) : null}
            </div>
          </PanelBody>
        </Panel>
      ) : (
        <>
          {/* The analysis itself */}
          <div className="mb-5">
            {kind === "boarding_alighting" ? (
              <BoardingAlightingView result={result} />
            ) : null}
            {kind === "passenger_load" ? <PassengerLoadView result={result} /> : null}
            {kind === "od_matrix" ? <OdMatrixView result={result} /> : null}
            {kind === "speed_delay" ? <SpeedDelayView result={result} /> : null}
            {kind === "traffic_volume" ? <TrafficVolumeView result={result} /> : null}
            {kind === "accessibility" ? <AccessibilityView result={result} /> : null}
            {kind === "route_performance" ? (
              <RoutePerformanceView result={result} />
            ) : null}
          </div>

          {/* Caveats travel with the figures, not behind a disclosure */}
          <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
            <LimitationsPanel result={result} />
            <ProvenancePanel result={result} />
          </div>
        </>
      )}
    </div>
  );
}

function toArray(value) {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function numParam(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const n = Number(Array.isArray(value) ? value[0] : value);
  return Number.isFinite(n) ? n : fallback;
}
