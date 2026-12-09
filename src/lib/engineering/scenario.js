/**
 * Scenario evaluation engine.
 *
 * PURPOSE
 * -------
 * Compares a baseline network configuration against one or more alternatives
 * across several dimensions at once, and presents the trade-offs. For the
 * Kanogo–Nyabugogo study the question is whether routing services via the
 * upper road (DBL) rather than the lower road is operationally viable while
 * preserving passenger access.
 *
 * WHY THERE IS NO "BEST SCENARIO" OUTPUT
 * --------------------------------------
 * This module deliberately does not rank scenarios or declare a winner.
 * Rerouting decisions involve genuine trade-offs between parties: a faster
 * journey for through passengers may mean a longer walk for people near the
 * stops that are dropped. Those are not commensurable on one axis, and the
 * weighting between them is a policy judgement belonging to the engineer and
 * the client, not to the software.
 *
 * What the engine does instead:
 *   - computes each metric for every scenario;
 *   - reports the delta against the baseline, with its direction of benefit;
 *   - identifies which scenario leads on each individual metric;
 *   - states explicitly where scenarios conflict (one leads on access, another
 *     on journey time), so the trade-off is visible rather than hidden;
 *   - lists the assumptions each scenario rests on.
 *
 * `metricLeaders` says which option is ahead on a single metric. That is a
 * statement about one metric, not a recommendation.
 *
 * INPUTS   scenarios, each with its own analysis results
 * OUTPUTS  comparison table, deltas, trade-off findings
 * UNITS    as per the contributing metric
 */

import { isFiniteNumber, round } from "./units.js";
import {
  CONFIDENCE,
  insufficientResult,
  makeResult,
  weakestConfidence,
} from "./result.js";

export const METHOD_REF = "scenario_comparison@1.0.0";

/**
 * The comparison metric set.
 *
 * `betterWhen` records which direction represents an improvement, so the UI
 * can colour a delta correctly without hardcoding the polarity per metric.
 * `higher` means more is better; `lower` means less is better; `context` means
 * the direction of benefit depends on who is being considered and the engine
 * will not assign one.
 */
export const COMPARISON_METRICS = [
  {
    key: "routeLengthM",
    label: "Route length",
    unit: "m",
    betterWhen: "context",
    note: "A shorter route is cheaper to operate but may serve fewer passengers.",
  },
  {
    key: "stopsServed",
    label: "Stops served",
    unit: "stops",
    betterWhen: "higher",
  },
  {
    key: "stopsDropped",
    label: "Stops no longer served",
    unit: "stops",
    betterWhen: "lower",
  },
  {
    key: "boardingsServed",
    label: "Observed boardings at served stops",
    unit: "passengers",
    betterWhen: "higher",
    note: "Demand observed at the stops this scenario retains. Does not model how passengers would change behaviour.",
  },
  {
    key: "boardingsLost",
    label: "Observed boardings at dropped stops",
    unit: "passengers",
    betterWhen: "lower",
  },
  {
    key: "demandCoverageShare",
    label: "Share of observed demand retained",
    unit: "ratio",
    betterWhen: "higher",
  },
  {
    key: "meanJourneyTimeS",
    label: "Mean journey time",
    unit: "s",
    betterWhen: "lower",
  },
  {
    key: "commercialSpeedKph",
    label: "Commercial speed",
    unit: "km/h",
    betterWhen: "higher",
  },
  {
    key: "observedDelayS",
    label: "Observed delay",
    unit: "s",
    betterWhen: "lower",
  },
  {
    key: "passengerWeightedWalkM",
    label: "Additional walking distance, passenger-weighted",
    unit: "m",
    betterWhen: "lower",
    note: "Straight-line distance. Actual walking distances are longer.",
  },
  {
    key: "maxAdditionalWalkM",
    label: "Worst-case additional walking distance",
    unit: "m",
    betterWhen: "lower",
    note: "Straight-line distance for the most affected stop.",
  },
  {
    key: "transferPenaltyMin",
    label: "Transfer penalty",
    unit: "min",
    betterWhen: "lower",
    note: "Only reported where a transfer penalty has been supplied as a stated assumption.",
  },
  {
    key: "stopCatchmentAreaM2",
    label: "Combined stop catchment area",
    unit: "m²",
    betterWhen: "higher",
    note: "Straight-line catchments; overlapping areas are counted more than once.",
  },
];

/**
 * Build the metric set for one scenario from its contributing analyses.
 *
 * @param {object} scenario
 * @param {object} scenario.record         the scenarios table row
 * @param {object} [scenario.routeResult]  analyseRoutePerformance result
 * @param {object} [scenario.demandResult] analyseBoardingAlighting result
 * @param {object} [scenario.speedResult]  analyseSpeedDelay result
 * @param {object} [scenario.accessResult] analyseAccessibility result
 * @param {object} [scenario.penalty]      walkingPenalty() result
 * @param {object} [scenario.counts]       { stopsServed, stopsDropped, boardingsServed, boardingsLost, totalBoardings }
 */
export function buildScenarioMetrics(scenario) {
  const {
    record,
    routeResult = null,
    speedResult = null,
    accessResult = null,
    penalty = null,
    counts = {},
  } = scenario;

  const ind = routeResult?.data?.indicators ?? {};
  const assumptions = {
    ...(record?.assumptions ?? {}),
    ...(routeResult?.assumptions ?? {}),
    ...(speedResult?.assumptions ?? {}),
    ...(accessResult?.assumptions ?? {}),
  };

  const totalBoardings = toFiniteOrNull(counts.totalBoardings);
  const boardingsServed = toFiniteOrNull(counts.boardingsServed);

  // Transfer penalty is only meaningful where it was supplied as an
  // assumption; there is no default.
  const transferPenaltyMin = toFiniteOrNull(
    record?.assumptions?.transfer_penalty_min ??
      record?.assumptions?.transferPenaltyMin
  );

  return {
    scenarioId: record?.id ?? null,
    name: record?.name ?? "Unnamed scenario",
    code: record?.code ?? null,
    isBaseline: record?.is_baseline === true,
    description: record?.description ?? null,
    assumptions,
    metrics: {
      routeLengthM: ind.routeLengthM?.value ?? null,
      stopsServed: toFiniteOrNull(counts.stopsServed),
      stopsDropped: toFiniteOrNull(counts.stopsDropped),
      boardingsServed,
      boardingsLost: toFiniteOrNull(counts.boardingsLost),
      demandCoverageShare:
        isFiniteNumber(boardingsServed) && isFiniteNumber(totalBoardings) && totalBoardings > 0
          ? round(boardingsServed / totalBoardings, 4)
          : null,
      meanJourneyTimeS: ind.meanJourneyTimeS?.value ?? null,
      commercialSpeedKph: ind.commercialSpeedKph?.value ?? null,
      observedDelayS: ind.totalObservedDelayS?.value ?? null,
      passengerWeightedWalkM: penalty?.passengerWeightedMeanWalkM ?? null,
      maxAdditionalWalkM: penalty?.maxAdditionalWalkM ?? null,
      transferPenaltyMin,
      stopCatchmentAreaM2: accessResult?.data?.coverage?.sumOfCatchmentAreasM2 ?? null,
    },
    confidence: weakestConfidence(
      routeResult?.confidence ?? CONFIDENCE.INSUFFICIENT,
      speedResult?.confidence ?? CONFIDENCE.MEASURED,
      accessResult?.confidence ?? CONFIDENCE.MEASURED
    ),
    limitations: [
      ...new Set([
        ...(routeResult?.limitations ?? []),
        ...(speedResult?.limitations ?? []),
        ...(accessResult?.limitations ?? []),
      ]),
    ],
    penaltyDetail: penalty ?? null,
  };
}

/**
 * Compare scenarios.
 *
 * @param {object[]} scenarioMetrics  output of buildScenarioMetrics, one per scenario
 * @param {object}   [options]
 */
export function compareScenarios(scenarioMetrics = [], options = {}) {
  const { filters = {} } = options;

  if (scenarioMetrics.length === 0) {
    return insufficientResult({
      methodRef: METHOD_REF,
      kind: "scenario_comparison",
      reason: "No scenarios were supplied for comparison.",
      filters,
    });
  }

  if (scenarioMetrics.length === 1) {
    return insufficientResult({
      methodRef: METHOD_REF,
      kind: "scenario_comparison",
      reason:
        "Only one scenario is defined. A comparison needs a baseline and at least one alternative. Create an alternative scenario in Scenario Evaluation.",
      filters,
      data: { scenarios: scenarioMetrics },
    });
  }

  const limitations = [];
  const baseline =
    scenarioMetrics.find((s) => s.isBaseline) ?? scenarioMetrics[0];

  if (!scenarioMetrics.some((s) => s.isBaseline)) {
    limitations.push(
      `No scenario is marked as the baseline, so "${baseline.name}" has been used as the comparison basis. Mark the existing configuration as the baseline for a correct comparison.`
    );
  }

  /* --- Comparison rows ---------------------------------------------------- */
  const rows = COMPARISON_METRICS.map((metric) => {
    const values = scenarioMetrics.map((s) => ({
      scenarioId: s.scenarioId,
      name: s.name,
      isBaseline: s.isBaseline,
      value: s.metrics[metric.key] ?? null,
    }));

    const baselineValue = baseline.metrics[metric.key] ?? null;

    const withDeltas = values.map((v) => {
      const hasBoth = isFiniteNumber(v.value) && isFiniteNumber(baselineValue);
      const delta = hasBoth ? round(v.value - baselineValue, 4) : null;
      const deltaShare =
        hasBoth && baselineValue !== 0 ? round((v.value - baselineValue) / Math.abs(baselineValue), 4) : null;

      return {
        ...v,
        delta: v.isBaseline ? null : delta,
        deltaShare: v.isBaseline ? null : deltaShare,
        // Direction of benefit, or null where the metric has no single
        // direction of benefit.
        isImprovement:
          v.isBaseline || delta === null || metric.betterWhen === "context"
            ? null
            : metric.betterWhen === "higher"
              ? delta > 0
              : delta < 0,
      };
    });

    const available = withDeltas.filter((v) => isFiniteNumber(v.value));

    // Which scenario leads on this one metric. Not a recommendation.
    let leader = null;
    if (available.length > 1 && metric.betterWhen !== "context") {
      const sorted = [...available].sort((a, b) =>
        metric.betterWhen === "higher" ? b.value - a.value : a.value - b.value
      );
      // Only name a leader where there is a genuine difference.
      if (sorted[0].value !== sorted[1].value) {
        leader = { scenarioId: sorted[0].scenarioId, name: sorted[0].name };
      }
    }

    return {
      ...metric,
      values: withDeltas,
      baselineValue,
      leader,
      availableCount: available.length,
      isComparable: available.length === scenarioMetrics.length,
    };
  });

  /* --- Comparability check ------------------------------------------------ */
  const partiallyComparable = rows.filter(
    (r) => r.availableCount > 0 && !r.isComparable
  );
  if (partiallyComparable.length > 0) {
    limitations.push(
      `${partiallyComparable.length} metric(s) are available for some scenarios but not all: ${partiallyComparable
        .map((r) => r.label)
        .join(", ")}. Scenarios cannot be compared on those metrics until the same data exist for each.`
    );
  }

  const unavailable = rows.filter((r) => r.availableCount === 0);
  if (unavailable.length > 0) {
    limitations.push(
      `${unavailable.length} metric(s) could not be computed for any scenario: ${unavailable
        .map((r) => r.label)
        .join(", ")}.`
    );
  }

  /* --- Trade-off detection ------------------------------------------------ */
  // A trade-off exists when different scenarios lead on different metrics.
  // Naming them explicitly is the point of the whole module.
  const leaderCounts = new Map();
  for (const row of rows) {
    if (!row.leader) continue;
    const key = row.leader.scenarioId ?? row.leader.name;
    if (!leaderCounts.has(key)) {
      leaderCounts.set(key, { ...row.leader, metrics: [] });
    }
    leaderCounts.get(key).metrics.push({ key: row.key, label: row.label });
  }

  const metricLeaders = [...leaderCounts.values()].sort(
    (a, b) => b.metrics.length - a.metrics.length
  );

  const tradeOffs = [];
  if (metricLeaders.length > 1) {
    // Pairwise statement of the conflict, in plain language.
    for (let i = 0; i < metricLeaders.length; i += 1) {
      for (let j = i + 1; j < metricLeaders.length; j += 1) {
        const a = metricLeaders[i];
        const b = metricLeaders[j];
        tradeOffs.push({
          between: [a.name, b.name],
          statement: `"${a.name}" performs better on ${formatList(
            a.metrics.map((m) => m.label.toLowerCase())
          )}, while "${b.name}" performs better on ${formatList(
            b.metrics.map((m) => m.label.toLowerCase())
          )}. These are different objectives; which matters more is a judgement about who the service is for, not something the data decide.`,
          aMetrics: a.metrics,
          bMetrics: b.metrics,
        });
      }
    }
  }

  /* --- Access vs operations tension -------------------------------------- */
  // The specific tension the corridor study is about, surfaced by name when
  // the data show it.
  const accessRow = rows.find((r) => r.key === "demandCoverageShare");
  const timeRow = rows.find((r) => r.key === "meanJourneyTimeS");
  let accessOperationsTension = null;

  if (accessRow?.leader && timeRow?.leader) {
    const accessLeaderId = accessRow.leader.scenarioId ?? accessRow.leader.name;
    const timeLeaderId = timeRow.leader.scenarioId ?? timeRow.leader.name;
    if (accessLeaderId !== timeLeaderId) {
      accessOperationsTension = {
        accessLeader: accessRow.leader.name,
        operationsLeader: timeRow.leader.name,
        statement: `"${accessRow.leader.name}" retains more of the observed passenger demand, while "${timeRow.leader.name}" gives the shorter journey time. This is the central trade-off in the rerouting question: operational efficiency against passenger access. Both figures are reported above; the choice between them requires a stated policy position on how much additional walking distance is acceptable in exchange for how much journey time saving.`,
      };
    }
  }

  /* --- Assumption divergence --------------------------------------------- */
  // Scenarios resting on different assumptions are not directly comparable.
  const assumptionKeys = new Set();
  for (const s of scenarioMetrics) {
    for (const key of Object.keys(s.assumptions ?? {})) assumptionKeys.add(key);
  }

  const assumptionComparison = [...assumptionKeys].map((key) => ({
    key,
    values: scenarioMetrics.map((s) => ({
      scenarioId: s.scenarioId,
      name: s.name,
      value: s.assumptions?.[key]?.value ?? s.assumptions?.[key] ?? null,
      source: s.assumptions?.[key]?.source ?? null,
    })),
  }));

  const divergent = assumptionComparison.filter((a) => {
    const vals = a.values.map((v) => JSON.stringify(v.value));
    return new Set(vals).size > 1;
  });

  if (divergent.length > 0) {
    limitations.push(
      `The scenarios do not share the same assumptions for: ${divergent
        .map((d) => d.key)
        .join(", ")}. Differences in outcome partly reflect differences in assumption rather than differences in the configuration being tested.`
    );
  }

  /* --- Confidence --------------------------------------------------------- */
  let confidence = scenarioMetrics.reduce(
    (worst, s) => weakestConfidence(worst, s.confidence),
    CONFIDENCE.MEASURED
  );
  if (partiallyComparable.length > 0 || divergent.length > 0) {
    confidence = weakestConfidence(confidence, CONFIDENCE.PARTIAL);
  }

  const data = {
    baseline: { scenarioId: baseline.scenarioId, name: baseline.name },
    scenarios: scenarioMetrics.map((s) => ({
      scenarioId: s.scenarioId,
      name: s.name,
      code: s.code,
      isBaseline: s.isBaseline,
      description: s.description,
      confidence: s.confidence,
      metrics: s.metrics,
      penaltyDetail: s.penaltyDetail,
    })),
    rows,
    metricLeaders,
    tradeOffs,
    accessOperationsTension,
    assumptionComparison,
    // Stated prominently so no consumer treats metricLeaders as a verdict.
    recommendation: null,
    recommendationNote:
      "Traffix does not nominate a preferred scenario. The metrics above measure different things that cannot be reduced to one number, and the weighting between passenger access and operational efficiency is an engineering and policy judgement for the project team. Use the trade-off statements as the basis for that judgement, and record the reasoning in the technical report.",
  };

  return makeResult({
    methodRef: METHOD_REF,
    kind: "scenario_comparison",
    data,
    confidence,
    limitations: [
      ...new Set([
        ...limitations,
        ...scenarioMetrics.flatMap((s) => s.limitations ?? []),
      ]),
    ],
    provenance: {
      includedCount: scenarioMetrics.length,
    },
    filters,
  });
}

function formatList(items) {
  if (items.length === 0) return "no metrics";
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function toFiniteOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Export the comparison as one row per metric, scenarios as columns. */
export function scenarioComparisonExportRows(result) {
  if (!result?.data?.rows) return [];
  return result.data.rows.map((row) => {
    const out = {
      "Metric": row.label,
      "Unit": row.unit,
      "Better when": row.betterWhen === "context" ? "depends on context" : row.betterWhen,
    };
    for (const v of row.values) {
      out[v.name] = isFiniteNumber(v.value) ? v.value : "not available";
      if (!v.isBaseline) {
        out[`${v.name} — change vs baseline`] =
          v.delta === null ? "" : v.delta;
      }
    }
    out["Leads on this metric"] = row.leader?.name ?? "no clear difference";
    return out;
  });
}
