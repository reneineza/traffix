/**
 * Origin–destination analysis.
 *
 * METHOD
 * ------
 * Each interviewed trip contributes one movement from an origin to a
 * destination. Movements are tallied into a matrix T[o][d], where o and d are
 * drawn from a configurable coding scheme:
 *
 *   'stop'  — origin/destination coded to a surveyed stop
 *   'zone'  — coded to an analysis zone (district, sector, neighbourhood)
 *   'label' — free-text place name, used when neither reference was available
 *
 * The coding basis is chosen by the project manager, not fixed by the
 * platform, because a corridor study codes to stops while a city-wide study
 * codes to zones.
 *
 * EXPANSION WEIGHTS
 * -----------------
 * Interview surveys sample a population. `weight` on each observation is the
 * expansion factor from sample to population. It defaults to 1, meaning the
 * observation represents only itself. Traffix does not derive weights on its
 * own — a weight requires a known sampling rate, which the platform cannot
 * infer. When every weight is 1 the result states that the matrix is an
 * unexpanded sample count, not an estimate of total travel.
 *
 * INPUTS   od_observations rows joined to their envelope
 * OUTPUTS  matrix cells, row/column marginals, trip-length distribution
 * UNITS    trips (unweighted: interviews; weighted: estimated trips)
 */

import { describe, isFiniteNumber, round, sum } from "./units.js";
import {
  ANALYSIS_READY_STATUSES,
  CONFIDENCE,
  insufficientResult,
  makeResult,
  partitionObservations,
  provisionalLimitation,
  weakestConfidence,
} from "./result.js";

export const METHOD_REF = "od_matrix@1.0.0";

export const CODING_BASIS = {
  STOP: "stop",
  ZONE: "zone",
  LABEL: "label",
};

function normaliseRow(row) {
  const payload = row.payload ?? row;
  const weight = Number(payload.weight ?? 1);
  return {
    observationId: row.observation_id ?? row.id ?? null,
    status: row.status ?? "raw",
    routeId: payload.route_id ?? row.route_id ?? null,
    routeNumber: row.route_number ?? null,
    period: row.period ?? null,
    observedDate: row.observed_date ?? null,
    direction: row.direction ?? null,

    originStopId: payload.origin_stop_id ?? null,
    destinationStopId: payload.destination_stop_id ?? null,
    originZoneId: payload.origin_zone_id ?? null,
    destinationZoneId: payload.destination_zone_id ?? null,
    originLabel: payload.origin_label ?? null,
    destinationLabel: payload.destination_label ?? null,

    // Display names resolved by the caller's join, when present.
    originStopName: row.origin_stop_name ?? null,
    destinationStopName: row.destination_stop_name ?? null,
    originZoneName: row.origin_zone_name ?? null,
    destinationZoneName: row.destination_zone_name ?? null,

    boardedStopId: payload.boarded_stop_id ?? null,
    alightedStopId: payload.alighted_stop_id ?? null,

    tripPurpose: payload.trip_purpose ?? null,
    accessMode: payload.access_mode ?? null,
    egressMode: payload.egress_mode ?? null,
    accessWalkM: toFiniteOrNull(payload.access_walk_m),
    egressWalkM: toFiniteOrNull(payload.egress_walk_m),
    transfers: toFiniteOrNull(payload.transfers),
    farePaid: toFiniteOrNull(payload.fare_paid),
    tripFrequency: payload.trip_frequency ?? null,
    weight: Number.isFinite(weight) && weight > 0 ? weight : 1,
  };
}

function toFiniteOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Resolve the origin/destination key pair for a row under the chosen basis.
 * Returns null when the row cannot be coded, so uncoded trips are counted
 * rather than being dropped unnoticed.
 */
function codeRow(row, basis) {
  if (basis === CODING_BASIS.STOP) {
    if (!row.originStopId || !row.destinationStopId) return null;
    return {
      o: row.originStopId,
      d: row.destinationStopId,
      oLabel: row.originStopName ?? row.originStopId,
      dLabel: row.destinationStopName ?? row.destinationStopId,
    };
  }
  if (basis === CODING_BASIS.ZONE) {
    if (!row.originZoneId || !row.destinationZoneId) return null;
    return {
      o: row.originZoneId,
      d: row.destinationZoneId,
      oLabel: row.originZoneName ?? row.originZoneId,
      dLabel: row.destinationZoneName ?? row.destinationZoneId,
    };
  }
  // Label basis: normalise case and whitespace so "Muhima" and "muhima " merge.
  const o = row.originLabel?.trim().toLowerCase();
  const d = row.destinationLabel?.trim().toLowerCase();
  if (!o || !d) return null;
  return {
    o,
    d,
    oLabel: row.originLabel.trim(),
    dLabel: row.destinationLabel.trim(),
  };
}

/**
 * Build an OD matrix.
 *
 * @param {object[]} observations
 * @param {object}   options
 * @param {string}  [options.basis]      'stop' | 'zone' | 'label'
 * @param {boolean} [options.applyWeights]  expand by observation weight
 * @param {string[]}[options.statuses]
 * @param {object}  [options.filters]
 */
export function analyseOriginDestination(observations = [], options = {}) {
  const {
    basis = CODING_BASIS.STOP,
    applyWeights = false,
    statuses = ANALYSIS_READY_STATUSES,
    filters = {},
  } = options;

  const { included, provenance } = partitionObservations(observations, { statuses });

  if (included.length === 0) {
    return insufficientResult({
      methodRef: METHOD_REF,
      kind: "od_matrix",
      reason:
        "No origin-destination interviews are available for the selected filters and review status.",
      filters: { ...filters, basis },
      provenance,
    });
  }

  const rows = included.map(normaliseRow);
  const limitations = [];
  const assumptions = {};

  const rawCount = rows.filter((r) => r.status === "raw").length;
  const flaggedCount = rows.filter((r) => r.status === "flagged").length;
  const provisional = provisionalLimitation(rawCount, flaggedCount);
  if (provisional) limitations.push(provisional);

  /* --- Code the trips ----------------------------------------------------- */
  const coded = [];
  let uncoded = 0;
  for (const r of rows) {
    const key = codeRow(r, basis);
    if (!key) {
      uncoded += 1;
      continue;
    }
    coded.push({ row: r, ...key });
  }

  if (uncoded > 0) {
    const basisName =
      basis === CODING_BASIS.STOP
        ? "a surveyed stop"
        : basis === CODING_BASIS.ZONE
          ? "an analysis zone"
          : "a place name";
    limitations.push(
      `${uncoded} of ${rows.length} interview(s) could not be coded because the origin or destination was not recorded as ${basisName}. They are excluded from the matrix. Consider a different coding basis, or code the missing references in Data Management.`
    );
  }

  if (coded.length === 0) {
    return insufficientResult({
      methodRef: METHOD_REF,
      kind: "od_matrix",
      reason: `None of the ${rows.length} interview(s) could be coded on the "${basis}" basis. Choose a coding basis that matches how origins and destinations were recorded in the field.`,
      filters: { ...filters, basis },
      provenance,
      data: { uncodedCount: rows.length },
    });
  }

  /* --- Weighting ---------------------------------------------------------- */
  const allWeightsUnity = coded.every((c) => c.row.weight === 1);
  const effectiveWeighting = applyWeights && !allWeightsUnity;

  if (applyWeights && allWeightsUnity) {
    limitations.push(
      "Expansion was requested but every observation carries a weight of 1, so the matrix is an unexpanded count of interviews. Set sampling weights in Data Management to produce population estimates."
    );
  }
  if (!effectiveWeighting) {
    limitations.push(
      "The matrix reports interview counts, not an estimate of total travel on the corridor. Expanding to population totals requires a sampling rate, which has not been recorded for this survey."
    );
  } else {
    assumptions.expansionWeights = {
      value: "applied",
      unit: "trips per interview",
      source:
        "Per-observation weights recorded in Data Management. Totals are population estimates, not counts.",
    };
  }

  const valueOf = (c) => (effectiveWeighting ? c.row.weight : 1);

  /* --- Matrix ------------------------------------------------------------- */
  const cellMap = new Map();
  const originLabels = new Map();
  const destLabels = new Map();

  for (const c of coded) {
    originLabels.set(c.o, c.oLabel);
    destLabels.set(c.d, c.dLabel);
    const key = `${c.o}\u0000${c.d}`;
    if (!cellMap.has(key)) {
      cellMap.set(key, {
        originKey: c.o,
        destinationKey: c.d,
        originLabel: c.oLabel,
        destinationLabel: c.dLabel,
        trips: 0,
        interviews: 0,
      });
    }
    const cell = cellMap.get(key);
    cell.trips += valueOf(c);
    cell.interviews += 1;
  }

  const cells = [...cellMap.values()]
    .map((c) => ({ ...c, trips: round(c.trips, 2) }))
    .sort((a, b) => b.trips - a.trips);

  const totalTrips = sum(cells.map((c) => c.trips));
  const totalInterviews = coded.length;

  // Share of total movement in each cell, which is what the corridor
  // discussion actually turns on.
  const cellsWithShare = cells.map((c) => ({
    ...c,
    share: totalTrips > 0 ? round(c.trips / totalTrips, 4) : null,
  }));

  /* --- Marginals ---------------------------------------------------------- */
  const productions = marginal(cells, "originKey", "originLabel");
  const attractions = marginal(cells, "destinationKey", "destinationLabel");

  /* --- Dense matrix for display ------------------------------------------ */
  // Ordered by total production/attraction so the heaviest movements sit in
  // the top-left of the rendered matrix.
  const originOrder = productions.map((p) => p.key);
  const destOrder = attractions.map((a) => a.key);

  const lookup = new Map(cells.map((c) => [`${c.originKey}\u0000${c.destinationKey}`, c.trips]));
  const matrix = originOrder.map((o) => ({
    originKey: o,
    originLabel: originLabels.get(o) ?? o,
    values: destOrder.map((d) => lookup.get(`${o}\u0000${d}`) ?? 0),
    rowTotal: productions.find((p) => p.key === o)?.trips ?? 0,
  }));

  /* --- Trip characteristics ---------------------------------------------- */
  const accessWalks = rows.map((r) => r.accessWalkM).filter(isFiniteNumber);
  const egressWalks = rows.map((r) => r.egressWalkM).filter(isFiniteNumber);
  const transferCounts = rows.map((r) => r.transfers).filter(isFiniteNumber);
  const fares = rows.map((r) => r.farePaid).filter(isFiniteNumber);

  const byPurpose = categorical(rows, (r) => r.tripPurpose, effectiveWeighting);
  const byAccessMode = categorical(rows, (r) => r.accessMode, effectiveWeighting);
  const byFrequency = categorical(rows, (r) => r.tripFrequency, effectiveWeighting);
  const byPeriod = categorical(rows, (r) => r.period, effectiveWeighting);
  const byRoute = categorical(rows, (r) => r.routeNumber ?? r.routeId, effectiveWeighting);

  if (accessWalks.length === 0 && egressWalks.length === 0) {
    limitations.push(
      "No access or egress walking distances were recorded, so walking penalties cannot be quantified from these interviews."
    );
  }

  /* --- Sample size caution ------------------------------------------------ */
  // With few interviews per cell, individual cells are unreliable even though
  // the marginals may be usable. Stated rather than silently tolerated.
  const thinCells = cellsWithShare.filter((c) => c.interviews < 5).length;
  if (thinCells > 0 && cellsWithShare.length > 0) {
    limitations.push(
      `${thinCells} of ${cellsWithShare.length} matrix cell(s) rest on fewer than 5 interviews. Individual cell values at that sample size are indicative only; the origin and destination totals are more robust than the cell detail.`
    );
  }

  /* --- Confidence --------------------------------------------------------- */
  let confidence = CONFIDENCE.MEASURED;
  if (effectiveWeighting) {
    // Expanded figures depend on the sampling assumption.
    confidence = weakestConfidence(confidence, CONFIDENCE.ESTIMATED);
  }
  if (uncoded > 0 || rawCount > 0 || flaggedCount > 0) {
    confidence = weakestConfidence(confidence, CONFIDENCE.PARTIAL);
  }
  if (totalInterviews < 30) {
    confidence = weakestConfidence(confidence, CONFIDENCE.PARTIAL);
    limitations.push(
      `The matrix is built from ${totalInterviews} interview(s). This is a small sample for origin-destination work; treat the pattern as indicative of the main movements rather than a precise distribution.`
    );
  }

  const data = {
    basis,
    weighted: effectiveWeighting,
    cells: cellsWithShare,
    matrix,
    destinationOrder: destOrder.map((d) => ({
      key: d,
      label: destLabels.get(d) ?? d,
    })),
    productions,
    attractions,
    totals: {
      trips: round(totalTrips, 2),
      interviews: totalInterviews,
      uncoded,
      originCount: productions.length,
      destinationCount: attractions.length,
      cellCount: cellsWithShare.length,
    },
    topMovements: cellsWithShare.slice(0, 15),
    tripCharacteristics: {
      accessWalkM: describe(accessWalks),
      egressWalkM: describe(egressWalks),
      transfers: describe(transferCounts),
      farePaid: describe(fares),
      byPurpose,
      byAccessMode,
      byFrequency,
      byPeriod,
      byRoute,
    },
  };

  return makeResult({
    methodRef: METHOD_REF,
    kind: "od_matrix",
    data,
    confidence,
    limitations,
    assumptions,
    provenance,
    filters: { ...filters, basis },
  });
}

/** Row or column totals of the matrix. */
function marginal(cells, keyField, labelField) {
  const map = new Map();
  for (const c of cells) {
    const key = c[keyField];
    if (!map.has(key)) {
      map.set(key, { key, label: c[labelField], trips: 0, interviews: 0 });
    }
    const agg = map.get(key);
    agg.trips += c.trips;
    agg.interviews += c.interviews;
  }
  const total = sum([...map.values()].map((v) => v.trips));
  return [...map.values()]
    .map((v) => ({
      ...v,
      trips: round(v.trips, 2),
      share: total > 0 ? round(v.trips / total, 4) : null,
    }))
    .sort((a, b) => b.trips - a.trips);
}

/** Tally a categorical attribute, optionally weighted. */
function categorical(rows, accessor, weighted) {
  const map = new Map();
  for (const r of rows) {
    const value = accessor(r);
    const key = value === null || value === undefined || value === "" ? "(not recorded)" : String(value);
    if (!map.has(key)) map.set(key, { category: key, trips: 0, interviews: 0 });
    const agg = map.get(key);
    agg.trips += weighted ? r.weight : 1;
    agg.interviews += 1;
  }
  const total = sum([...map.values()].map((v) => v.trips));
  return [...map.values()]
    .map((v) => ({
      ...v,
      trips: round(v.trips, 2),
      share: total > 0 ? round(v.trips / total, 4) : null,
    }))
    .sort((a, b) => b.trips - a.trips);
}

/** Export the matrix in long form, which is what spreadsheets pivot best. */
export function odMatrixExportRows(result) {
  if (!result?.data?.cells) return [];
  const unit = result.data.weighted ? "estimated trips" : "interviews";
  return result.data.cells.map((c) => ({
    "Origin": c.originLabel,
    "Destination": c.destinationLabel,
    [`Trips (${unit})`]: c.trips,
    "Interviews": c.interviews,
    "Share of total": c.share ?? "",
  }));
}

/** Export the matrix in wide (square) form. */
export function odMatrixWideExportRows(result) {
  if (!result?.data?.matrix) return [];
  const destinations = result.data.destinationOrder;
  return result.data.matrix.map((row) => {
    const out = { "Origin \\ Destination": row.originLabel };
    destinations.forEach((d, i) => {
      out[d.label] = row.values[i];
    });
    out["Row total"] = row.rowTotal;
    return out;
  });
}
