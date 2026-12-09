/**
 * Traffic volume analysis.
 *
 * METHOD
 * ------
 * A count interval records the vehicles passing a point during a known period.
 * Converting a count to a flow rate requires the interval length:
 *
 *     flow (veh/h) = count × (60 / interval_minutes)
 *
 * PEAK HOUR
 * ---------
 * The peak hour is found by a moving sum over consecutive intervals spanning
 * 60 minutes — not by taking the busiest single interval and scaling it up,
 * which overstates the hourly flow whenever demand is uneven within the hour.
 *
 * The Peak Hour Factor relates the peak hour to its busiest sub-interval:
 *
 *     PHF = V(hour) / (n × V(max sub-interval))
 *
 * where n is the number of sub-intervals in the hour (4 for 15-minute counts).
 * PHF ranges from 1/n to 1; a low PHF means demand is concentrated in a short
 * surge, which matters for capacity design. PHF is only reported when the
 * intervals actually tile the hour — computing it from a partial hour would
 * produce a number with no meaning.
 *
 * COMPOSITION
 * -----------
 * Vehicle classes come from the project's configured classification scheme
 * (held in `class_counts`), not from a fixed platform list, because
 * classification schemes differ between jurisdictions and study types.
 *
 * INPUTS   traffic_volume_observations rows joined to their envelope
 * OUTPUTS  hourly profiles, peak hour, composition, directional split
 * UNITS    vehicles, vehicles/hour
 */

import { describe, isFiniteNumber, round, sum, toHourlyRate } from "./units.js";
import {
  ANALYSIS_READY_STATUSES,
  CONFIDENCE,
  insufficientResult,
  makeResult,
  partitionObservations,
  provisionalLimitation,
  weakestConfidence,
} from "./result.js";

export const METHOD_REF = "traffic_volume@1.0.0";

function normaliseRow(row) {
  const payload = row.payload ?? row;
  const classCounts = payload.class_counts ?? {};
  // Sanitise the class tally: only non-negative finite counts are admitted.
  const classes = {};
  for (const [key, value] of Object.entries(classCounts)) {
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) classes[key] = n;
  }

  const declaredTotal = Number(payload.total_vehicles);
  const classSum = sum(Object.values(classes));

  return {
    observationId: row.observation_id ?? row.id ?? null,
    status: row.status ?? "raw",
    segmentId: payload.segment_id ?? row.segment_id ?? null,
    segmentCode: row.segment_code ?? null,
    segmentName: row.segment_name ?? null,
    stopId: payload.stop_id ?? row.stop_id ?? null,
    direction: payload.direction ?? row.direction ?? null,
    period: row.period ?? null,
    observedDate: row.observed_date ?? null,
    intervalStart: payload.interval_start ?? null,
    intervalMinutes: Number(payload.interval_minutes) || null,
    classCounts: classes,
    classSum,
    totalVehicles: Number.isFinite(declaredTotal) ? declaredTotal : classSum,
    turningMovements: payload.turning_movements ?? null,
    approachName: payload.approach_name ?? null,
    weather: payload.weather ?? null,
  };
}

/** Bucket an ISO timestamp to its clock hour, for hourly profiling. */
function hourKey(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${String(d.getUTCHours()).padStart(2, "0")}:00`;
}

/**
 * Traffic volume analysis.
 *
 * @param {object[]} observations
 * @param {object}   options
 * @param {string[]}[options.statuses]
 * @param {object}  [options.filters]
 */
export function analyseTrafficVolume(observations = [], options = {}) {
  const { statuses = ANALYSIS_READY_STATUSES, filters = {} } = options;

  const { included, provenance } = partitionObservations(observations, { statuses });

  if (included.length === 0) {
    return insufficientResult({
      methodRef: METHOD_REF,
      kind: "traffic_volume",
      reason:
        "No traffic count observations are available for the selected filters and review status.",
      filters,
      provenance,
    });
  }

  const rows = included
    .map(normaliseRow)
    .filter((r) => isFiniteNumber(r.totalVehicles) && r.intervalMinutes);

  if (rows.length === 0) {
    return insufficientResult({
      methodRef: METHOD_REF,
      kind: "traffic_volume",
      reason:
        "No count observation carries both a vehicle total and a counting interval length, so flow rates cannot be computed.",
      filters,
      provenance,
    });
  }

  const limitations = [];

  const rawCount = rows.filter((r) => r.status === "raw").length;
  const flaggedCount = rows.filter((r) => r.status === "flagged").length;
  const provisional = provisionalLimitation(rawCount, flaggedCount);
  if (provisional) limitations.push(provisional);

  /* --- Internal consistency ---------------------------------------------- */
  // Where both a declared total and a class breakdown exist, they should agree.
  const mismatched = rows.filter(
    (r) =>
      Object.keys(r.classCounts).length > 0 &&
      Math.abs(r.totalVehicles - r.classSum) > 0
  );
  if (mismatched.length > 0) {
    limitations.push(
      `${mismatched.length} count interval(s) have a declared vehicle total that differs from the sum of the class counts. The declared total is used for flow figures; the class breakdown is used for composition, so the two may not reconcile exactly.`
    );
  }

  /* --- Per-interval flows ------------------------------------------------- */
  const intervals = rows
    .map((r) => ({
      observationId: r.observationId,
      segmentId: r.segmentId,
      segmentCode: r.segmentCode,
      segmentName: r.segmentName,
      direction: r.direction,
      period: r.period,
      observedDate: r.observedDate,
      intervalStart: r.intervalStart,
      intervalMinutes: r.intervalMinutes,
      totalVehicles: r.totalVehicles,
      // Flow rate the interval implies if sustained for a full hour.
      hourlyFlow: round(toHourlyRate(r.totalVehicles, r.intervalMinutes), 1),
      classCounts: r.classCounts,
      approachName: r.approachName,
      turningMovements: r.turningMovements,
    }))
    .sort((a, b) => String(a.intervalStart).localeCompare(String(b.intervalStart)));

  /* --- Composition -------------------------------------------------------- */
  const compositionTotals = new Map();
  for (const r of rows) {
    for (const [cls, count] of Object.entries(r.classCounts)) {
      compositionTotals.set(cls, (compositionTotals.get(cls) ?? 0) + count);
    }
  }
  const classGrandTotal = sum([...compositionTotals.values()]);
  const composition = [...compositionTotals.entries()]
    .map(([vehicleClass, count]) => ({
      vehicleClass,
      count,
      share: classGrandTotal > 0 ? round(count / classGrandTotal, 4) : null,
    }))
    .sort((a, b) => b.count - a.count);

  if (composition.length === 0) {
    limitations.push(
      "No vehicle classification was recorded, so traffic composition is not reported. Only total volumes are available."
    );
  }

  /* --- Hourly profile ----------------------------------------------------- */
  const hourMap = new Map();
  for (const iv of intervals) {
    const key = hourKey(iv.intervalStart);
    if (!key) continue;
    if (!hourMap.has(key)) {
      hourMap.set(key, { hour: key, vehicles: 0, minutes: 0, intervalCount: 0 });
    }
    const agg = hourMap.get(key);
    agg.vehicles += iv.totalVehicles;
    agg.minutes += iv.intervalMinutes;
    agg.intervalCount += 1;
  }

  const hourlyProfile = [...hourMap.values()]
    .map((h) => ({
      ...h,
      // Only a complete hour of counting gives a true hourly volume. Partial
      // coverage is scaled up and flagged, never silently reported as a count.
      isComplete: h.minutes >= 60,
      volume: h.minutes >= 60 ? h.vehicles : null,
      scaledVolume:
        h.minutes > 0 ? round(h.vehicles * (60 / h.minutes), 1) : null,
      coverageMinutes: h.minutes,
    }))
    .sort((a, b) => a.hour.localeCompare(b.hour));

  const partialHours = hourlyProfile.filter((h) => !h.isComplete).length;
  if (partialHours > 0) {
    limitations.push(
      `${partialHours} hour(s) in the profile were counted for less than a full 60 minutes. Their volumes are scaled from the observed minutes to an hourly equivalent and are estimates, not counts.`
    );
  }

  /* --- Peak hour (moving sum) -------------------------------------------- */
  const peak = findPeakHour(intervals);
  if (!peak) {
    limitations.push(
      "The count intervals do not form a continuous 60-minute block, so no peak hour or peak hour factor is reported. Peak hour analysis requires consecutive intervals covering a full hour."
    );
  }

  /* --- Directional split -------------------------------------------------- */
  const byDirection = groupVolumes(rows, (r) => r.direction, (r) => ({
    direction: r.direction,
  }));

  // Directional split ratio: the share carried by the heavier direction, which
  // governs lane allocation decisions.
  let directionalSplit = null;
  if (byDirection.length === 2) {
    const total = sum(byDirection.map((d) => d.totalVehicles));
    const heavier = [...byDirection].sort((a, b) => b.totalVehicles - a.totalVehicles)[0];
    directionalSplit =
      total > 0
        ? {
            heavierDirection: heavier.direction,
            heavierShare: round(heavier.totalVehicles / total, 4),
          }
        : null;
  }

  const bySegment = groupVolumes(rows, (r) => r.segmentId, (r) => ({
    segmentId: r.segmentId,
    segmentCode: r.segmentCode,
    segmentName: r.segmentName,
  }));

  const byPeriod = groupVolumes(rows, (r) => r.period, (r) => ({ period: r.period }));
  const byDate = groupVolumes(rows, (r) => r.observedDate, (r) => ({
    observedDate: r.observedDate,
  }));

  /* --- Turning movements -------------------------------------------------- */
  const turning = summariseTurningMovements(rows);

  /* --- Confidence --------------------------------------------------------- */
  let confidence = CONFIDENCE.MEASURED;
  if (rawCount > 0 || flaggedCount > 0 || mismatched.length > 0) {
    confidence = weakestConfidence(confidence, CONFIDENCE.PARTIAL);
  }
  if (partialHours > 0) {
    confidence = weakestConfidence(confidence, CONFIDENCE.ESTIMATED);
  }

  const data = {
    intervals,
    hourlyProfile,
    composition,
    peakHour: peak,
    byDirection,
    directionalSplit,
    bySegment,
    byPeriod,
    byDate,
    turningMovements: turning,
    totals: {
      intervalCount: intervals.length,
      totalVehicles: sum(rows.map((r) => r.totalVehicles)),
      observedMinutes: sum(rows.map((r) => r.intervalMinutes)),
      meanHourlyFlow: round(
        describe(intervals.map((i) => i.hourlyFlow)).mean,
        1
      ),
      maxIntervalFlow: describe(intervals.map((i) => i.hourlyFlow)).max,
      flowStats: describe(intervals.map((i) => i.hourlyFlow)),
    },
  };

  return makeResult({
    methodRef: METHOD_REF,
    kind: "traffic_volume",
    data,
    confidence,
    limitations,
    provenance,
    filters,
  });
}

/**
 * Find the busiest 60 minutes using a moving sum over consecutive intervals.
 *
 * Returns null unless a genuine 60-minute window of contiguous counting exists.
 * Scaling the busiest single interval to an hour would overstate the flow, so
 * that shortcut is deliberately not taken.
 */
export function findPeakHour(intervals) {
  const timed = intervals
    .filter((i) => i.intervalStart && i.intervalMinutes)
    .map((i) => ({ ...i, startMs: new Date(i.intervalStart).getTime() }))
    .filter((i) => Number.isFinite(i.startMs))
    .sort((a, b) => a.startMs - b.startMs);

  if (timed.length === 0) return null;

  let best = null;

  for (let start = 0; start < timed.length; start += 1) {
    let minutes = 0;
    let vehicles = 0;
    const window = [];
    let expectedNextMs = timed[start].startMs;

    for (let i = start; i < timed.length && minutes < 60; i += 1) {
      const iv = timed[i];
      // Intervals must be contiguous: a gap means the hour was not counted
      // continuously, so the window is abandoned.
      if (iv.startMs !== expectedNextMs) break;
      window.push(iv);
      minutes += iv.intervalMinutes;
      vehicles += iv.totalVehicles;
      expectedNextMs = iv.startMs + iv.intervalMinutes * 60_000;
    }

    if (minutes !== 60) continue;

    if (!best || vehicles > best.volume) {
      const subTotals = window.map((w) => w.totalVehicles);
      const maxSub = Math.max(...subTotals);
      const n = window.length;
      //  PHF = V / (n × V_max)
      const phf = maxSub > 0 ? vehicles / (n * maxSub) : null;

      best = {
        startTime: window[0].intervalStart,
        endTimeMs: window[0].startMs + 3_600_000,
        volume: vehicles,
        intervalCount: n,
        subIntervalMinutes: window[0].intervalMinutes,
        peakSubInterval: maxSub,
        peakHourFactor: phf === null ? null : round(phf, 3),
        direction: window[0].direction,
        segmentId: window[0].segmentId,
        segmentName: window[0].segmentName,
        intervals: window.map((w) => ({
          intervalStart: w.intervalStart,
          totalVehicles: w.totalVehicles,
        })),
      };
    }
  }

  return best;
}

/** Sum volumes within a grouping. */
function groupVolumes(rows, keyFn, describeFn) {
  const map = new Map();
  for (const r of rows) {
    const key = keyFn(r);
    if (key === null || key === undefined) continue;
    if (!map.has(key)) {
      map.set(key, { ...describeFn(r), totalVehicles: 0, minutes: 0, intervalCount: 0, flows: [] });
    }
    const agg = map.get(key);
    agg.totalVehicles += r.totalVehicles;
    agg.minutes += r.intervalMinutes;
    agg.intervalCount += 1;
    const flow = toHourlyRate(r.totalVehicles, r.intervalMinutes);
    if (isFiniteNumber(flow)) agg.flows.push(flow);
  }
  return [...map.values()]
    .map(({ flows, ...rest }) => ({
      ...rest,
      meanHourlyFlow: round(describe(flows).mean, 1),
      maxHourlyFlow: describe(flows).max,
      // Average flow over the whole counted duration.
      averageFlowOverPeriod:
        rest.minutes > 0 ? round(rest.totalVehicles * (60 / rest.minutes), 1) : null,
    }))
    .sort((a, b) => b.totalVehicles - a.totalVehicles);
}

/**
 * Aggregate intersection turning movements by approach.
 * Shape expected per observation:
 *   { approach, left, through, right, uturn }
 */
function summariseTurningMovements(rows) {
  const withTurning = rows.filter((r) => r.turningMovements);
  if (withTurning.length === 0) return null;

  const map = new Map();
  for (const r of withTurning) {
    const tm = r.turningMovements;
    const approach = tm.approach ?? r.approachName ?? "(unspecified)";
    if (!map.has(approach)) {
      map.set(approach, { approach, left: 0, through: 0, right: 0, uturn: 0, intervalCount: 0 });
    }
    const agg = map.get(approach);
    for (const key of ["left", "through", "right", "uturn"]) {
      const n = Number(tm[key]);
      if (Number.isFinite(n) && n >= 0) agg[key] += n;
    }
    agg.intervalCount += 1;
  }

  return [...map.values()]
    .map((a) => {
      const total = a.left + a.through + a.right + a.uturn;
      return {
        ...a,
        total,
        leftShare: total > 0 ? round(a.left / total, 4) : null,
        throughShare: total > 0 ? round(a.through / total, 4) : null,
        rightShare: total > 0 ? round(a.right / total, 4) : null,
      };
    })
    .sort((a, b) => b.total - a.total);
}

/** Export rows for the interval-level counts. */
export function trafficVolumeExportRows(result) {
  if (!result?.data?.intervals) return [];
  // Union of every class seen, so the export has stable columns.
  const classes = [...new Set(result.data.composition.map((c) => c.vehicleClass))];
  return result.data.intervals.map((iv) => {
    const out = {
      "Interval start": iv.intervalStart ?? "",
      "Interval (min)": iv.intervalMinutes,
      "Segment": iv.segmentName ?? iv.segmentCode ?? "",
      "Direction": iv.direction ?? "",
      "Period": iv.period ?? "",
      "Total vehicles": iv.totalVehicles,
      "Hourly flow (veh/h)": iv.hourlyFlow ?? "",
    };
    for (const cls of classes) {
      out[`${cls} (veh)`] = iv.classCounts[cls] ?? 0;
    }
    return out;
  });
}
