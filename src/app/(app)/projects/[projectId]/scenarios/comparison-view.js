"use client";

import { ArrowDown, ArrowUp, Minus, Scale } from "lucide-react";

import { ScenarioComparisonChart } from "@/components/charts/index.js";
import { formatNumber } from "@/lib/engineering/units.js";
import { cn } from "@/lib/utils.js";
import {
  Alert,
  Badge,
  ConfidenceBadge,
  Panel,
  PanelBody,
  PanelDescription,
  PanelFooter,
  PanelHeader,
  PanelTitle,
} from "@/components/ui/index.js";

/**
 * Scenario comparison.
 *
 * The prominent elements are the trade-offs, not a ranking. `metricLeaders`
 * says which option is ahead on a single metric; it is labelled as exactly
 * that, so nothing on this page can be read as a recommendation.
 */
export function ComparisonView({ comparison }) {
  const { data } = comparison;
  const { rows, scenarios, tradeOffs, accessOperationsTension, metricLeaders, baseline } =
    data;

  const comparable = rows.filter((r) => r.availableCount > 0);

  return (
    <div className="space-y-5">
      {/* The headline trade-off */}
      {accessOperationsTension ? (
        <Panel className="border-amber-200">
          <PanelHeader className="border-amber-200 bg-amber-50">
            <div className="flex items-start gap-2">
              <Scale className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
              <div>
                <PanelTitle className="text-amber-900">
                  Access against operations
                </PanelTitle>
                <PanelDescription className="text-amber-800">
                  The central trade-off in this comparison.
                </PanelDescription>
              </div>
            </div>
          </PanelHeader>
          <PanelBody>
            <p className="text-data-sm leading-relaxed text-ink-700">
              {accessOperationsTension.statement}
            </p>
          </PanelBody>
        </Panel>
      ) : null}

      {/* Scenario summary */}
      <Panel>
        <PanelHeader actions={<ConfidenceBadge confidence={comparison.confidence} />}>
          <PanelTitle>Scenarios compared</PanelTitle>
          <PanelDescription>
            Deltas are measured against{" "}
            <span className="font-medium">{baseline.name}</span>.
          </PanelDescription>
        </PanelHeader>
        <PanelBody>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {scenarios.map((s) => (
              <div
                key={s.scenarioId}
                className={cn(
                  "rounded-panel border px-3.5 py-3",
                  s.isBaseline
                    ? "border-navy-200 bg-navy-50"
                    : "border-border-subtle bg-surface"
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-data-sm font-semibold text-navy-900">{s.name}</h3>
                  {s.isBaseline ? <Badge tone="navy">Baseline</Badge> : null}
                </div>
                {s.code ? (
                  <p className="font-mono text-data-xs text-ink-500">{s.code}</p>
                ) : null}
                {s.description ? (
                  <p className="mt-1.5 text-data-xs leading-relaxed text-ink-600">
                    {s.description}
                  </p>
                ) : null}
                <div className="mt-2">
                  <ConfidenceBadge confidence={s.confidence} />
                </div>
              </div>
            ))}
          </div>
        </PanelBody>
      </Panel>

      {/* Comparison table */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Metric comparison</PanelTitle>
          <PanelDescription>
            A metric where no single direction is an improvement is marked
            &ldquo;depends on context&rdquo; and no leader is named.
          </PanelDescription>
        </PanelHeader>

        <div className="scroll-thin overflow-x-auto">
          <table className="w-full border-collapse text-left text-data-sm">
            <thead className="border-b border-border-subtle bg-surface-sunken">
              <tr>
                <th className="px-3 py-2 text-data-xs font-semibold uppercase tracking-wide text-ink-600">
                  Metric
                </th>
                {scenarios.map((s) => (
                  <th
                    key={s.scenarioId}
                    className="numeric px-3 py-2 text-right text-data-xs font-semibold uppercase tracking-wide text-ink-600"
                  >
                    {s.name}
                    {s.isBaseline ? (
                      <span className="block font-normal normal-case text-ink-400">
                        baseline
                      </span>
                    ) : null}
                  </th>
                ))}
                <th className="px-3 py-2 text-data-xs font-semibold uppercase tracking-wide text-ink-600">
                  Leads
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {comparable.map((row) => (
                <tr key={row.key} className="hover:bg-surface-sunken/70">
                  <td className="px-3 py-2.5 align-top">
                    <span className="font-medium text-navy-900">{row.label}</span>
                    <p className="text-data-xs text-ink-500">
                      {row.unit}
                      {row.betterWhen === "context" ? (
                        <span className="ml-1 text-ink-400">· depends on context</span>
                      ) : (
                        <span className="ml-1 text-ink-400">
                          · {row.betterWhen === "higher" ? "higher" : "lower"} is better
                        </span>
                      )}
                    </p>
                    {row.note ? (
                      <p className="mt-0.5 max-w-xs text-data-xs leading-relaxed text-ink-500">
                        {row.note}
                      </p>
                    ) : null}
                  </td>

                  {row.values.map((v) => (
                    <td key={v.scenarioId} className="numeric px-3 py-2.5 text-right align-top">
                      {Number.isFinite(v.value) ? (
                        <>
                          <span className="tabular font-medium text-navy-900">
                            {formatValue(v.value, row.unit)}
                          </span>
                          {!v.isBaseline && v.delta !== null ? (
                            <span
                              className={cn(
                                "mt-0.5 flex items-center justify-end gap-0.5 text-data-xs",
                                v.isImprovement === true
                                  ? "text-moss-600"
                                  : v.isImprovement === false
                                    ? "text-clay-600"
                                    : "text-ink-500"
                              )}
                            >
                              {v.delta > 0 ? (
                                <ArrowUp className="size-3" aria-hidden />
                              ) : v.delta < 0 ? (
                                <ArrowDown className="size-3" aria-hidden />
                              ) : (
                                <Minus className="size-3" aria-hidden />
                              )}
                              {formatValue(Math.abs(v.delta), row.unit)}
                              {v.deltaShare !== null ? (
                                <span className="text-ink-400">
                                  ({Math.abs(v.deltaShare * 100).toFixed(0)}%)
                                </span>
                              ) : null}
                            </span>
                          ) : null}
                        </>
                      ) : (
                        <span className="text-ink-400" title="Not available for this scenario">
                          —
                        </span>
                      )}
                    </td>
                  ))}

                  <td className="px-3 py-2.5 align-top text-data-xs">
                    {row.leader ? (
                      <span className="font-medium text-navy-900">{row.leader.name}</span>
                    ) : (
                      <span className="text-ink-400">no clear difference</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <PanelFooter>
          <p className="text-data-xs leading-relaxed text-ink-500">
            &ldquo;Leads&rdquo; identifies the better performer on that single
            metric. It is not a recommendation, and metrics are not weighted
            against one another.
          </p>
        </PanelFooter>
      </Panel>

      {/* Charts for the metrics that distinguish the options */}
      {comparable.filter((r) => r.leader).length > 0 ? (
        <div className="grid gap-5 lg:grid-cols-2">
          {comparable
            .filter((r) => r.leader)
            .slice(0, 4)
            .map((row) => (
              <Panel key={row.key}>
                <PanelHeader>
                  <PanelTitle>{row.label}</PanelTitle>
                  <PanelDescription>{row.unit}</PanelDescription>
                </PanelHeader>
                <PanelBody>
                  <ScenarioComparisonChart row={row} />
                </PanelBody>
              </Panel>
            ))}
        </div>
      ) : null}

      {/* Metric leaders */}
      {metricLeaders.length > 0 ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Where each scenario is ahead</PanelTitle>
            <PanelDescription>
              A count of metrics, not a weighted score. A scenario leading on
              more metrics is not thereby the better option.
            </PanelDescription>
          </PanelHeader>
          <PanelBody className="space-y-3">
            {metricLeaders.map((leader) => (
              <div key={leader.scenarioId ?? leader.name}>
                <h3 className="text-data-sm font-semibold text-navy-900">
                  {leader.name}
                </h3>
                <ul className="mt-1 flex flex-wrap gap-1.5">
                  {leader.metrics.map((m) => (
                    <li key={m.key}>
                      <Badge tone="info">{m.label}</Badge>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </PanelBody>
        </Panel>
      ) : null}

      {/* Trade-offs in words */}
      {tradeOffs.length > 0 ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Trade-offs</PanelTitle>
          </PanelHeader>
          <PanelBody className="space-y-3">
            {tradeOffs.map((t, i) => (
              <p
                key={i}
                className="rounded-control border border-border-subtle bg-surface-sunken px-3.5 py-3 text-data-sm leading-relaxed text-ink-700"
              >
                {t.statement}
              </p>
            ))}
          </PanelBody>
        </Panel>
      ) : null}

      {/* The explicit non-recommendation */}
      <Alert tone="neutral" title="Traffix does not nominate a preferred scenario">
        {data.recommendationNote}
      </Alert>
    </div>
  );
}

function formatValue(value, unit) {
  if (!Number.isFinite(value)) return "—";
  if (unit === "ratio") return formatNumber(value, { dp: 3 });
  if (unit === "s") return `${formatNumber(value / 60, { dp: 1 })} min`;
  if (unit === "m" || unit === "m²") return formatNumber(value, { dp: 0 });
  if (unit === "km/h") return formatNumber(value, { dp: 1 });
  if (Number.isInteger(value)) return formatNumber(value);
  return formatNumber(value, { dp: 1 });
}
