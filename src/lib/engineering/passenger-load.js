/**
 * Passenger load profile analysis.
 *
 * METHOD
 * ------
 * The on-board load after stop i follows the continuity recurrence
 *
 *     L(i) = L(i-1) + B(i) - A(i)
 *
 * where B(i) and A(i) are the passengers boarding and alighting at stop i.
 * Applied in stop order along one direction of one vehicle run, this produces
 * the load profile — the curve of occupancy along the route, whose peak
 * determines the capacity the service must provide.
 *
 * THE INITIAL LOAD PROBLEM
 * ------------------------
 * The recurrence needs L(0), the load the vehicle was carrying when the survey
 * began. Traffix does NOT default it to zero. Assuming an empty vehicle on a
 * ride-check that began mid-route understates every load downstream of the
 * first observed stop, and the error never washes out — it shifts the entire
 * profile and therefore the peak load, which is the number that sizes the
 * fleet.
 *
 * Three cases are handled explicitly:
 *
 *   1. `arriving_load` recorded at the first observed stop
 *      → L(0) is measured. Confidence: measured.
 *
 *   2. The first observed stop is the route terminus (sequence 1) and the
 *      surveyor recorded no arriving load
 *      → L(0) = 0 is a defensible inference, since a vehicle starting its run
 *        at the terminus is empty. Confidence: measured, with the inference
 *        stated as an assumption.
 *
 *   3. The run begins mid-route with no arriving load recorded
 *      → L(0) is unknown. The profile is reported as a RELATIVE profile
 *        (change in load from the start of observation), the peak is reported
 *        as a lower bound, and confidence is downgraded to `estimated` with an
 *        explicit limitation. An unknown constant offset is never silently
 *        set to zero.
 *
 * NEGATIVE LOADS
 * --------------
 * If the cumulative arithmetic drives the load below zero, the data are
 * internally inconsistent — more passengers alighted than could have been on
 * board. The negative value is retained in the output (clipping it would hide
 * the error) and flagged as a data-quality finding.
 *
 * INPUTS   boarding_alighting_observations rows with stop_sequence and run_ref
 * OUTPUTS  per-run load profiles, aggregate profile, peak load section
 * UNITS    passengers (whole people), chainage in metres
 */

import { describe, isFiniteNumber, max, mean, round, toCount } from "./units.js";
import {
  ANALYSIS_READY_STATUSES,
  CONFIDENCE,
  insufficientResult,
  makeResult,
  partitionObservations,
  provisionalLimitation,
  weakestConfidence,
} from "./result.js";

export const METHOD_REF = "passenger_load@1.0.0";

/** How L(0) was established for a run. */
export const INITIAL_LOAD_BASIS = {
  OBSERVED: "observed", // arriving_load was recorded
  TERMINUS: "terminus", // run starts at sequence 1; empty vehicle inferred
  UNKNOWN: "unknown", // mid-route start, no arriving load
};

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
    direction: payload.direction ?? row.direction ?? "outbound",
    period: row.period ?? payload.period ?? null,
    observedDate: row.observed_date ?? null,
    boardings: toCount(payload.boardings),
    alightings: toCount(payload.alightings),
    observedLoad: toCount(payload.observed_load),
    arrivingLoad: toCount(payload.arriving_load),
    runRef: payload.run_ref ?? row.run_ref ?? null,
    vehicleRef: payload.vehicle_ref ?? row.vehicle_ref ?? null,
    cumulativeDistanceM: toFiniteOrNull(row.cumulative_distance_m),
  };
}

function toFiniteOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Build the load profile for a single vehicle run.
 *
 * @param {object[]} runRows  rows for one run, one direction
 * @param {object}   options
 * @param {number}  [options.vehicleCapacity]  seated+standing capacity, if known
 * @returns {object} run profile including basis for L(0) and any issues
 */
export function buildRunProfile(runRows, { vehicleCapacity = null } = {}) {
  // Order along the route. Rows without a sequence cannot be placed, so they
  // are set aside rather than guessed at.
  const sequenced = runRows
    .filter((r) => r.stopSequence !== null)
    .sort((a, b) => a.stopSequence - b.stopSequence);
  const unsequenced = runRows.filter((r) => r.stopSequence === null);

  const issues = [];
  if (unsequenced.length > 0) {
    issues.push(
      `${unsequenced.length} stop event(s) in this run have no stop sequence and could not be placed in the load profile.`
    );
  }

  if (sequenced.length === 0) {
    return {
      runRef: runRows[0]?.runRef ?? null,
      points: [],
      initialLoad: null,
      initialLoadBasis: INITIAL_LOAD_BASIS.UNKNOWN,
      isRelative: true,
      peakLoad: null,
      peakStop: null,
      issues: [
        ...issues,
        "No stop in this run has a position in the route stop sequence, so no load profile can be built.",
      ],
    };
  }

  /* --- Establish L(0) ----------------------------------------------------- */
  const first = sequenced[0];
  let initialLoad;
  let basis;

  if (first.arrivingLoad !== null) {
    // Case 1: measured.
    initialLoad = first.arrivingLoad;
    basis = INITIAL_LOAD_BASIS.OBSERVED;
  } else if (first.stopSequence === 1) {
    // Case 2: the run starts at the terminus, so an empty vehicle is a sound
    // inference rather than a convenient default.
    initialLoad = 0;
    basis = INITIAL_LOAD_BASIS.TERMINUS;
  } else {
    // Case 3: unknown offset. Compute a relative profile from 0 and say so.
    initialLoad = 0;
    basis = INITIAL_LOAD_BASIS.UNKNOWN;
    issues.push(
      `This run was first observed at stop sequence ${first.stopSequence}, not at the route terminus, and no arriving load was recorded. The load profile below is RELATIVE to the start of observation: actual loads are higher by the unknown number of passengers already on board. Peak load is a lower bound.`
    );
  }

  /* --- Apply the recurrence ---------------------------------------------- */
  const points = [];
  let load = initialLoad;
  let negativeAt = null;

  for (const r of sequenced) {
    const b = r.boardings ?? 0;
    const a = r.alightings ?? 0;
    const loadBefore = load;

    //  L(i) = L(i-1) + B(i) - A(i)
    load = loadBefore + b - a;

    if (load < 0 && negativeAt === null) {
      negativeAt = r.stopSequence;
    }

    // Where the surveyor counted the on-board load directly, compare it with
    // the computed value. A persistent gap means a missed stop event.
    const discrepancy =
      r.observedLoad !== null ? r.observedLoad - load : null;

    points.push({
      stopSequence: r.stopSequence,
      stopId: r.stopId,
      stopCode: r.stopCode,
      stopName: r.stopName,
      cumulativeDistanceM: r.cumulativeDistanceM,
      boardings: b,
      alightings: a,
      loadBefore,
      load,
      observedLoad: r.observedLoad,
      loadDiscrepancy: discrepancy,
      // Fraction of vehicle capacity in use, only when capacity is known.
      loadFactor:
        vehicleCapacity && vehicleCapacity > 0 ? round(load / vehicleCapacity, 3) : null,
      isOverCapacity:
        vehicleCapacity && vehicleCapacity > 0 ? load > vehicleCapacity : null,
    });
  }

  if (negativeAt !== null) {
    issues.push(
      `The cumulative load falls below zero at stop sequence ${negativeAt}, which is physically impossible. Either an alighting count is too high, a boarding count is missing, or the initial load is understated. The negative values are shown unaltered so the inconsistency stays visible.`
    );
  }

  // Check observed-vs-computed agreement where both exist.
  const discrepancies = points
    .map((p) => p.loadDiscrepancy)
    .filter((d) => d !== null);
  if (discrepancies.length > 0) {
    const worst = max(discrepancies.map(Math.abs));
    if (worst !== null && worst > 5) {
      issues.push(
        `The computed load differs from the directly observed load by up to ${worst} passengers on this run. A gap of this size usually means a stop event was missed during the ride check.`
      );
    }
  }

  const loads = points.map((p) => p.load);
  const peakLoad = max(loads);
  const peakPoint = points.find((p) => p.load === peakLoad) ?? null;

  // Passenger-kilometres: load carried over each inter-stop link, which is the
  // basis for average trip length and for utilisation measures. Requires
  // chainage, so it is null when the route has not been measured.
  let passengerKm = 0;
  let passengerKmComputable = true;
  for (let i = 0; i < points.length - 1; i += 1) {
    const from = points[i];
    const to = points[i + 1];
    if (from.cumulativeDistanceM === null || to.cumulativeDistanceM === null) {
      passengerKmComputable = false;
      break;
    }
    const linkKm = (to.cumulativeDistanceM - from.cumulativeDistanceM) / 1000;
    passengerKm += from.load * linkKm;
  }

  return {
    runRef: first.runRef,
    vehicleRef: first.vehicleRef,
    routeId: first.routeId,
    routeNumber: first.routeNumber,
    direction: first.direction,
    period: first.period,
    observedDate: first.observedDate,
    points,
    initialLoad,
    initialLoadBasis: basis,
    // When true, the loads are offsets from an unknown baseline, not absolutes.
    isRelative: basis === INITIAL_LOAD_BASIS.UNKNOWN,
    firstStopSequence: first.stopSequence,
    lastStopSequence: sequenced[sequenced.length - 1].stopSequence,
    stopCount: points.length,
    peakLoad,
    peakStop: peakPoint
      ? {
          stopSequence: peakPoint.stopSequence,
          stopId: peakPoint.stopId,
          stopCode: peakPoint.stopCode,
          stopName: peakPoint.stopName,
          load: peakPoint.load,
        }
      : null,
    totalBoardings: points.reduce((acc, p) => acc + p.boardings, 0),
    totalAlightings: points.reduce((acc, p) => acc + p.alightings, 0),
    passengerKm: passengerKmComputable ? round(passengerKm, 2) : null,
    hasNegativeLoad: negativeAt !== null,
    issues,
  };
}

/**
 * Passenger load analysis across an observation pool.
 *
 * Runs are identified by `run_ref`. Rows without one cannot be sequenced into
 * a vehicle journey, so they are reported separately rather than merged into a
 * synthetic run — merging stop events from different vehicles would produce a
 * load profile that describes no real vehicle.
 *
 * @param {object[]} observations
 * @param {object}   options
 * @param {number}  [options.vehicleCapacity]
 * @param {string[]}[options.statuses]
 * @param {object}  [options.filters]
 */
export function analysePassengerLoad(observations = [], options = {}) {
  const {
    statuses = ANALYSIS_READY_STATUSES,
    filters = {},
    vehicleCapacity = null,
  } = options;

  const { included, provenance } = partitionObservations(observations, { statuses });

  if (included.length === 0) {
    return insufficientResult({
      methodRef: METHOD_REF,
      kind: "passenger_load",
      reason:
        "No boarding and alighting observations are available for the selected filters and review status.",
      filters,
      provenance,
    });
  }

  const rows = included
    .map(normaliseRow)
    .filter((r) => r.boardings !== null && r.alightings !== null);

  if (rows.length === 0) {
    return insufficientResult({
      methodRef: METHOD_REF,
      kind: "passenger_load",
      reason:
        "The selected observations have no usable boarding and alighting counts, so the load recurrence cannot be applied.",
      filters,
      provenance,
    });
  }

  const limitations = [];
  const assumptions = {};

  const rawCount = rows.filter((r) => r.status === "raw").length;
  const flaggedCount = rows.filter((r) => r.status === "flagged").length;
  const provisional = provisionalLimitation(rawCount, flaggedCount);
  if (provisional) limitations.push(provisional);

  /* --- Group into runs ---------------------------------------------------- */
  // A run is one vehicle travelling in one direction on one date. Without a
  // run reference the stop events cannot be attributed to a single vehicle.
  const withRun = rows.filter((r) => r.runRef);
  const withoutRun = rows.filter((r) => !r.runRef);

  if (withoutRun.length > 0) {
    limitations.push(
      `${withoutRun.length} observation(s) carry no vehicle run reference. A load profile describes one vehicle travelling the route, so these records cannot be included — stop events from different vehicles cannot be chained into a single profile. Record a run reference during ride checks to resolve this.`
    );
  }

  if (withRun.length === 0) {
    return insufficientResult({
      methodRef: METHOD_REF,
      kind: "passenger_load",
      reason:
        "No observation carries a vehicle run reference, so no passenger load profile can be constructed. Load profiles require boarding and alighting counts chained in stop order for a single vehicle run.",
      filters,
      provenance,
      data: { unassignedObservations: withoutRun.length },
    });
  }

  const runGroups = new Map();
  for (const r of withRun) {
    const key = `${r.runRef}|${r.direction}|${r.observedDate ?? ""}`;
    if (!runGroups.has(key)) runGroups.set(key, []);
    runGroups.get(key).push(r);
  }

  const runs = [...runGroups.values()].map((runRows) =>
    buildRunProfile(runRows, { vehicleCapacity })
  );

  // Surface each run's issues once at the analysis level.
  const runIssues = new Set();
  for (const run of runs) {
    for (const issue of run.issues) runIssues.add(issue);
  }

  /* --- Initial-load accounting ------------------------------------------- */
  const observedBasis = runs.filter((r) => r.initialLoadBasis === INITIAL_LOAD_BASIS.OBSERVED);
  const terminusBasis = runs.filter((r) => r.initialLoadBasis === INITIAL_LOAD_BASIS.TERMINUS);
  const unknownBasis = runs.filter((r) => r.initialLoadBasis === INITIAL_LOAD_BASIS.UNKNOWN);

  if (terminusBasis.length > 0) {
    assumptions.initialLoadAtTerminus = {
      value: 0,
      unit: "passengers",
      source: `Inferred for ${terminusBasis.length} run(s) that were first observed at stop sequence 1: a vehicle beginning its run at the terminus is taken to be empty. No arriving load was recorded for these runs.`,
    };
  }

  if (unknownBasis.length > 0) {
    limitations.push(
      `${unknownBasis.length} of ${runs.length} run(s) were first observed away from the route terminus with no arriving load recorded. For those runs the load profile is relative to the start of observation and the peak load is a lower bound, not a measurement. Absolute loads for these runs cannot be established from the data collected.`
    );
  }

  /* --- Aggregate profile -------------------------------------------------- */
  // Averaged across runs at each stop sequence. Only runs with an absolute
  // basis are averaged: mixing absolute and relative profiles would produce a
  // curve that is neither.
  const absoluteRuns = runs.filter((r) => !r.isRelative && r.points.length > 0);

  const bySequence = new Map();
  for (const run of absoluteRuns) {
    for (const p of run.points) {
      if (!bySequence.has(p.stopSequence)) {
        bySequence.set(p.stopSequence, {
          stopSequence: p.stopSequence,
          stopId: p.stopId,
          stopCode: p.stopCode,
          stopName: p.stopName,
          cumulativeDistanceM: p.cumulativeDistanceM,
          loads: [],
          boardings: [],
          alightings: [],
        });
      }
      const agg = bySequence.get(p.stopSequence);
      agg.loads.push(p.load);
      agg.boardings.push(p.boardings);
      agg.alightings.push(p.alightings);
    }
  }

  const aggregateProfile = [...bySequence.values()]
    .sort((a, b) => a.stopSequence - b.stopSequence)
    .map((agg) => ({
      stopSequence: agg.stopSequence,
      stopId: agg.stopId,
      stopCode: agg.stopCode,
      stopName: agg.stopName,
      cumulativeDistanceM: agg.cumulativeDistanceM,
      runCount: agg.loads.length,
      meanLoad: round(mean(agg.loads), 1),
      maxLoad: max(agg.loads),
      meanBoardings: round(mean(agg.boardings), 1),
      meanAlightings: round(mean(agg.alightings), 1),
      loadFactor:
        vehicleCapacity && vehicleCapacity > 0
          ? round(mean(agg.loads) / vehicleCapacity, 3)
          : null,
    }));

  if (absoluteRuns.length === 0) {
    limitations.push(
      "No run has an established initial load, so no absolute aggregate load profile is reported. Only the per-run relative profiles are available."
    );
  }

  /* --- Peak load section -------------------------------------------------- */
  // The maximum load point across absolute runs. This is the section that
  // governs the capacity the service must supply.
  const peakLoads = absoluteRuns.map((r) => r.peakLoad).filter(isFiniteNumber);
  const observedPeak = max(peakLoads);
  const peakRun = absoluteRuns.find((r) => r.peakLoad === observedPeak) ?? null;

  // The lower bound includes relative runs, whose true peak is at least their
  // computed peak.
  const relativePeaks = runs
    .filter((r) => r.isRelative)
    .map((r) => r.peakLoad)
    .filter(isFiniteNumber);

  /* --- Capacity ----------------------------------------------------------- */
  if (!vehicleCapacity) {
    limitations.push(
      "No vehicle capacity is recorded for this route, so load factors and over-capacity sections are not reported. Set the vehicle capacity on the route in Transport Network to enable them."
    );
  } else {
    assumptions.vehicleCapacity = {
      value: vehicleCapacity,
      unit: "passengers",
      source: "Route configuration in Transport Network",
    };
  }

  /* --- Confidence --------------------------------------------------------- */
  let confidence = CONFIDENCE.MEASURED;
  if (unknownBasis.length > 0) {
    // Any run with an unknown offset makes the aggregate an estimate.
    confidence = weakestConfidence(confidence, CONFIDENCE.ESTIMATED);
  }
  if (rawCount > 0 || flaggedCount > 0 || withoutRun.length > 0) {
    confidence = weakestConfidence(confidence, CONFIDENCE.PARTIAL);
  }
  if (runs.some((r) => r.hasNegativeLoad)) {
    confidence = weakestConfidence(confidence, CONFIDENCE.PARTIAL);
  }

  const data = {
    runs,
    aggregateProfile,
    runCount: runs.length,
    absoluteRunCount: absoluteRuns.length,
    relativeRunCount: unknownBasis.length,
    initialLoadBasisCounts: {
      observed: observedBasis.length,
      terminusInferred: terminusBasis.length,
      unknown: unknownBasis.length,
    },
    peak: {
      // Null rather than a guess when nothing can be stated absolutely.
      observedPeakLoad: observedPeak,
      peakRunRef: peakRun?.runRef ?? null,
      peakStop: peakRun?.peakStop ?? null,
      // True when the figure is a floor, not a measurement.
      isLowerBound: absoluteRuns.length === 0 && relativePeaks.length > 0,
      lowerBoundPeakLoad: absoluteRuns.length === 0 ? max(relativePeaks) : null,
      meanPeakLoadAcrossRuns: round(mean(peakLoads), 1),
      loadFactorAtPeak:
        vehicleCapacity && vehicleCapacity > 0 && isFiniteNumber(observedPeak)
          ? round(observedPeak / vehicleCapacity, 3)
          : null,
    },
    peakLoadStatistics: describe(peakLoads),
    passengerKm: {
      // Summed over runs where chainage was available throughout.
      total: round(
        runs.reduce((acc, r) => acc + (r.passengerKm ?? 0), 0),
        2
      ),
      runsIncluded: runs.filter((r) => r.passengerKm !== null).length,
      runsExcluded: runs.filter((r) => r.passengerKm === null).length,
    },
    unassignedObservations: withoutRun.length,
  };

  if (data.passengerKm.runsExcluded > 0) {
    limitations.push(
      `Passenger-kilometres could not be computed for ${data.passengerKm.runsExcluded} run(s) because the stops have no measured chainage along the route. Run the chainage calculation in Transport Network after drawing or importing the route alignment.`
    );
  }

  return makeResult({
    methodRef: METHOD_REF,
    kind: "passenger_load",
    data,
    confidence,
    limitations: [...limitations, ...runIssues],
    assumptions,
    provenance,
    filters,
  });
}

/** Export rows for the aggregate load profile. */
export function passengerLoadExportRows(result) {
  if (!result?.data?.aggregateProfile) return [];
  return result.data.aggregateProfile.map((p) => ({
    "Stop sequence": p.stopSequence,
    "Stop code": p.stopCode ?? "",
    "Stop name": p.stopName ?? "",
    "Chainage (m)": p.cumulativeDistanceM ?? "",
    "Mean boardings (passengers)": p.meanBoardings ?? "",
    "Mean alightings (passengers)": p.meanAlightings ?? "",
    "Mean load (passengers)": p.meanLoad ?? "",
    "Maximum load (passengers)": p.maxLoad ?? "",
    "Load factor": p.loadFactor ?? "",
    "Runs observed": p.runCount,
  }));
}

/** Export rows for a single run's profile, including the L(0) basis. */
export function runProfileExportRows(run) {
  if (!run?.points) return [];
  return run.points.map((p) => ({
    "Run": run.runRef ?? "",
    "Direction": run.direction ?? "",
    "Stop sequence": p.stopSequence,
    "Stop code": p.stopCode ?? "",
    "Stop name": p.stopName ?? "",
    "Boardings B(i)": p.boardings,
    "Alightings A(i)": p.alightings,
    "Load before L(i-1)": p.loadBefore,
    "Load after L(i)": p.load,
    "Observed load": p.observedLoad ?? "",
    "Discrepancy": p.loadDiscrepancy ?? "",
    "Basis for L(0)": run.initialLoadBasis,
    "Profile type": run.isRelative ? "Relative (L0 unknown)" : "Absolute",
  }));
}
