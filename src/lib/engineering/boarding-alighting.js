/**
 * Passenger boarding and alighting analysis.
 *
 * METHOD
 * ------
 * Boarding and alighting counts are aggregated over the observation pool along
 * whichever dimensions the caller asks for: stop, route, direction, period.
 * The arithmetic is a straight summation — no factoring or expansion is applied
 * unless an explicit expansion weight is supplied, because inventing a scaling
 * factor would change a count into an estimate without saying so.
 *
 * INPUTS   rows from boarding_alighting_observations joined to their envelope
 * OUTPUTS  totals, per-stop profile, per-route profile, per-period profile
 * UNITS    passengers (whole people)
 *
 * NET FLOW
 * --------
 *   net(i) = B(i) - A(i)
 *
 * A positive net flow at a stop means the stop loads more passengers than it
 * discharges; a negative net flow means the reverse. Summed over a full route
 * in one direction, the net should approach zero for a closed service — a large
 * residual is reported as a limitation because it indicates missing stop
 * coverage rather than a real imbalance.
 *
 * REPEATED OBSERVATIONS
 * ---------------------
 * A stop counted on several vehicle runs yields several rows. Totals sum them
 * (total demand observed), while `meanPerRun` divides by the number of distinct
 * runs (demand per vehicle). Both are reported because they answer different
 * engineering questions and are easy to confuse.
 */

import {
  describe,
  isFiniteNumber,
  round,
  sum,
  toCount,
} from "./units.js";
import {
  ANALYSIS_READY_STATUSES,
  CONFIDENCE,
  insufficientResult,
  makeResult,
  partitionObservations,
  provisionalLimitation,
} from "./result.js";

export const METHOD_REF = "boarding_alighting@1.0.0";

/**
 * Normalise one joined observation row into the shape the calculations use.
 * Accepts either a flat row or a nested `{ ...envelope, payload }` shape so
 * that both the Supabase join result and test fixtures work unchanged.
 */
function normaliseRow(row) {
  const payload = row.payload ?? row;
  return {
    observationId: row.observation_id ?? row.id ?? null,
    status: row.status ?? "raw",
    routeId: payload.route_id ?? row.route_id ?? null,
    routeNumber: row.route_number ?? payload.route_number ?? null,
    stopId: payload.stop_id ?? row.stop_id ?? null,
    stopCode: row.stop_code ?? payload.stop_code ?? null,
    stopName: row.stop_name ?? payload.stop_name ?? null,
    stopSequence: toCount(payload.stop_sequence ?? row.stop_sequence),
    direction: payload.direction ?? row.direction ?? null,
    period: row.period ?? payload.period ?? null,
    observedDate: row.observed_date ?? null,
    boardings: toCount(payload.boardings),
    alightings: toCount(payload.alightings),
    observedLoad: toCount(payload.observed_load),
    arrivingLoad: toCount(payload.arriving_load),
    runRef: payload.run_ref ?? row.run_ref ?? null,
    vehicleRef: payload.vehicle_ref ?? row.vehicle_ref ?? null,
    dwellSeconds: toCount(payload.dwell_seconds),
    passengersDenied: toCount(payload.passengers_denied),
    cumulativeDistanceM: isFiniteNumber(row.cumulative_distance_m)
      ? row.cumulative_distance_m
      : Number(row.cumulative_distance_m) || null,
  };
}

/** Count distinct, non-null values of `key` across rows. */
function distinctCount(rows, key) {
  return new Set(rows.map((r) => r[key]).filter((v) => v !== null && v !== undefined)).size;
}

/**
 * Run the boarding/alighting analysis.
 *
 * @param {object[]} observations  joined observation rows
 * @param {object}   options
 * @param {string[]} [options.statuses]  observation statuses to admit
 * @param {object}   [options.filters]   filter description, recorded on the result
 * @returns {object} AnalysisResult
 */
export function analyseBoardingAlighting(observations = [], options = {}) {
  const { statuses = ANALYSIS_READY_STATUSES, filters = {} } = options;

  const { included, provenance } = partitionObservations(observations, { statuses });

  if (included.length === 0) {
    return insufficientResult({
      methodRef: METHOD_REF,
      kind: "boarding_alighting",
      reason:
        "No boarding and alighting observations are available for the selected filters and review status.",
      filters,
      provenance,
    });
  }

  const rows = included.map(normaliseRow);
  const limitations = [];

  /* --- Data completeness -------------------------------------------------- */
  // A row with a null count was submitted with the field left empty. It is
  // excluded from the arithmetic rather than treated as zero.
  const usable = rows.filter(
    (r) => r.boardings !== null && r.alightings !== null
  );
  const incompleteCount = rows.length - usable.length;
  if (incompleteCount > 0) {
    limitations.push(
      `${incompleteCount} observation(s) were submitted without a boarding or alighting count and are excluded from the totals. They are not counted as zero.`
    );
  }

  if (usable.length === 0) {
    return insufficientResult({
      methodRef: METHOD_REF,
      kind: "boarding_alighting",
      reason:
        "Every observation in the selection is missing its boarding or alighting count.",
      filters,
      provenance,
    });
  }

  // Provisional data warning.
  const rawCount = rows.filter((r) => r.status === "raw").length;
  const flaggedCount = rows.filter((r) => r.status === "flagged").length;
  const provisional = provisionalLimitation(rawCount, flaggedCount);
  if (provisional) limitations.push(provisional);

  /* --- Totals ------------------------------------------------------------- */
  const totalBoardings = sum(usable.map((r) => r.boardings));
  const totalAlightings = sum(usable.map((r) => r.alightings));
  const runCount = distinctCount(usable, "runRef");
  const stopCount = distinctCount(usable, "stopId");

  // A closed service should discharge everyone it loads. A large residual
  // almost always means some stops were not surveyed, not that passengers
  // vanished, so it is surfaced as a coverage caveat.
  const netResidual = totalBoardings - totalAlightings;
  const residualShare =
    totalBoardings > 0 ? Math.abs(netResidual) / totalBoardings : 0;
  if (residualShare > 0.1) {
    limitations.push(
      `Total boardings and alightings differ by ${Math.abs(netResidual)} passengers (${round(residualShare * 100, 1)}% of boardings). On a complete end-to-end survey these should approximately balance; the difference suggests some stops on the route were not observed.`
    );
  }

  /* --- Per-stop profile --------------------------------------------------- */
  const byStopMap = new Map();
  for (const r of usable) {
    const key = r.stopId ?? `unmapped:${r.stopCode ?? "unknown"}`;
    if (!byStopMap.has(key)) {
      byStopMap.set(key, {
        stopId: r.stopId,
        stopCode: r.stopCode,
        stopName: r.stopName,
        stopSequence: r.stopSequence,
        cumulativeDistanceM: r.cumulativeDistanceM,
        boardings: 0,
        alightings: 0,
        observationCount: 0,
        runRefs: new Set(),
        dwellSamples: [],
        deniedTotal: 0,
      });
    }
    const agg = byStopMap.get(key);
    agg.boardings += r.boardings;
    agg.alightings += r.alightings;
    agg.observationCount += 1;
    if (r.runRef) agg.runRefs.add(r.runRef);
    if (r.dwellSeconds !== null) agg.dwellSamples.push(r.dwellSeconds);
    if (r.passengersDenied !== null) agg.deniedTotal += r.passengersDenied;
    // Keep the lowest non-null sequence/chainage seen for ordering.
    if (agg.stopSequence === null && r.stopSequence !== null) {
      agg.stopSequence = r.stopSequence;
    }
    if (agg.cumulativeDistanceM === null && r.cumulativeDistanceM !== null) {
      agg.cumulativeDistanceM = r.cumulativeDistanceM;
    }
  }

  const byStop = [...byStopMap.values()]
    .map((agg) => {
      const runs = agg.runRefs.size || null;
      return {
        stopId: agg.stopId,
        stopCode: agg.stopCode,
        stopName: agg.stopName,
        stopSequence: agg.stopSequence,
        cumulativeDistanceM: agg.cumulativeDistanceM,
        boardings: agg.boardings,
        alightings: agg.alightings,
        totalActivity: agg.boardings + agg.alightings,
        netFlow: agg.boardings - agg.alightings,
        observationCount: agg.observationCount,
        runCount: runs,
        // Demand per vehicle run, which is what a capacity discussion needs.
        boardingsPerRun: runs ? round(agg.boardings / runs, 2) : null,
        alightingsPerRun: runs ? round(agg.alightings / runs, 2) : null,
        meanDwellSeconds: agg.dwellSamples.length
          ? round(sum(agg.dwellSamples) / agg.dwellSamples.length, 1)
          : null,
        passengersDenied: agg.deniedTotal || null,
        // Share of all boardings observed in this selection.
        boardingShare:
          totalBoardings > 0 ? round(agg.boardings / totalBoardings, 4) : null,
      };
    })
    .sort((a, b) => {
      // Order along the route when sequence is known; fall back to demand.
      if (a.stopSequence !== null && b.stopSequence !== null) {
        return a.stopSequence - b.stopSequence;
      }
      if (a.stopSequence !== null) return -1;
      if (b.stopSequence !== null) return 1;
      return b.totalActivity - a.totalActivity;
    });

  const unsequencedStops = byStop.filter((s) => s.stopSequence === null).length;
  if (unsequencedStops > 0) {
    limitations.push(
      `${unsequencedStops} stop(s) have no position in the route stop sequence, so they cannot be placed on a demand profile along the route. Set the stop order in Transport Network to resolve this.`
    );
  }

  /* --- Grouped profiles --------------------------------------------------- */
  const byRoute = groupSum(usable, (r) => r.routeId, (r) => ({
    routeId: r.routeId,
    routeNumber: r.routeNumber,
  }));

  const byDirection = groupSum(usable, (r) => r.direction, (r) => ({
    direction: r.direction,
  }));

  const byPeriod = groupSum(usable, (r) => r.period, (r) => ({
    period: r.period,
  }));

  const byDate = groupSum(usable, (r) => r.observedDate, (r) => ({
    observedDate: r.observedDate,
  }));

  // Route × direction × period, which is the cell the assignment compares.
  const byRouteDirectionPeriod = groupSum(
    usable,
    (r) => `${r.routeId ?? "?"}|${r.direction ?? "?"}|${r.period ?? "?"}`,
    (r) => ({
      routeId: r.routeId,
      routeNumber: r.routeNumber,
      direction: r.direction,
      period: r.period,
    })
  );

  const missingPeriod = usable.filter((r) => !r.period).length;
  if (missingPeriod > 0) {
    limitations.push(
      `${missingPeriod} observation(s) carry no survey period, so they cannot be attributed to the AM peak, PM peak or off-peak comparison.`
    );
  }

  /* --- Busiest stops ------------------------------------------------------ */
  const busiestByBoardings = [...byStop]
    .sort((a, b) => b.boardings - a.boardings)
    .slice(0, 10);
  const busiestByAlightings = [...byStop]
    .sort((a, b) => b.alightings - a.alightings)
    .slice(0, 10);

  /* --- Confidence --------------------------------------------------------- */
  let confidence = CONFIDENCE.MEASURED;
  if (rawCount > 0 || flaggedCount > 0 || incompleteCount > 0) {
    confidence = CONFIDENCE.PARTIAL;
  }

  const data = {
    totals: {
      boardings: totalBoardings,
      alightings: totalAlightings,
      totalActivity: totalBoardings + totalAlightings,
      netResidual,
      observationCount: usable.length,
      stopCount,
      runCount: runCount || null,
      boardingsPerRun: runCount ? round(totalBoardings / runCount, 2) : null,
      alightingsPerRun: runCount ? round(totalAlightings / runCount, 2) : null,
    },
    byStop,
    byRoute,
    byDirection,
    byPeriod,
    byDate,
    byRouteDirectionPeriod,
    busiestByBoardings,
    busiestByAlightings,
    stopStatistics: {
      boardings: describe(byStop.map((s) => s.boardings)),
      alightings: describe(byStop.map((s) => s.alightings)),
    },
  };

  return makeResult({
    methodRef: METHOD_REF,
    kind: "boarding_alighting",
    data,
    confidence,
    limitations,
    provenance,
    filters,
  });
}

/**
 * Group rows by a key and sum the counts, attaching the descriptive fields
 * taken from the first row of each group.
 */
function groupSum(rows, keyFn, describeFn) {
  const map = new Map();
  for (const r of rows) {
    const key = keyFn(r);
    if (key === null || key === undefined) continue;
    if (!map.has(key)) {
      map.set(key, {
        ...describeFn(r),
        boardings: 0,
        alightings: 0,
        observationCount: 0,
        runRefs: new Set(),
      });
    }
    const agg = map.get(key);
    agg.boardings += r.boardings;
    agg.alightings += r.alightings;
    agg.observationCount += 1;
    if (r.runRef) agg.runRefs.add(r.runRef);
  }
  return [...map.values()]
    .map(({ runRefs, ...rest }) => ({
      ...rest,
      netFlow: rest.boardings - rest.alightings,
      totalActivity: rest.boardings + rest.alightings,
      runCount: runRefs.size || null,
      boardingsPerRun: runRefs.size ? round(rest.boardings / runRefs.size, 2) : null,
    }))
    .sort((a, b) => b.totalActivity - a.totalActivity);
}

/**
 * Flatten the per-stop profile into export rows (CSV/XLSX).
 * Column headings carry their units so an exported file is self-describing.
 */
export function boardingAlightingExportRows(result) {
  if (!result?.data?.byStop) return [];
  return result.data.byStop.map((s) => ({
    "Stop sequence": s.stopSequence ?? "",
    "Stop code": s.stopCode ?? "",
    "Stop name": s.stopName ?? "",
    "Chainage (m)": s.cumulativeDistanceM ?? "",
    "Boardings (passengers)": s.boardings,
    "Alightings (passengers)": s.alightings,
    "Total activity (passengers)": s.totalActivity,
    "Net flow (passengers)": s.netFlow,
    "Observations": s.observationCount,
    "Vehicle runs": s.runCount ?? "",
    "Boardings per run": s.boardingsPerRun ?? "",
    "Alightings per run": s.alightingsPerRun ?? "",
    "Mean dwell (s)": s.meanDwellSeconds ?? "",
    "Share of boardings": s.boardingShare ?? "",
  }));
}
