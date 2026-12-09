/**
 * Speed and delay analysis.
 *
 * METHOD
 * ------
 * A travel-time run records, for each segment traversed, the time taken and
 * the distance covered. From those two measurements:
 *
 *     journey speed (km/h) = (distance_m / 1000) / (travel_time_s / 3600)
 *
 * Journey speed includes stopped time; running speed excludes it:
 *
 *     running speed (km/h) = (distance_m / 1000) / (running_time_s / 3600)
 *
 * Total journey time for a run is the sum of its segment travel times, and
 * total journey distance the sum of its segment distances. The run-level
 * average speed is computed from those totals — not as the mean of the segment
 * speeds, which would weight a 200 m segment the same as a 3 km one and give a
 * figure that corresponds to no actual journey.
 *
 * DELAY
 * -----
 * Traffix reports two delay quantities, and keeps them apart:
 *
 *   OBSERVED delay    — stopped time and the itemised causes the surveyor
 *                       recorded (signal, congestion, boarding, other). This is
 *                       measurement.
 *
 *   REFERENCE delay   — excess travel time relative to a reference speed:
 *                           delay_s = travel_time_s - (distance_m / v_ref)
 *                       This requires a free-flow or reference speed, which
 *                       Traffix does NOT hold defaults for. It is computed only
 *                       when the caller supplies one, and the result is then
 *                       labelled `estimated` with the reference and its source
 *                       recorded as an assumption.
 *
 * Inventing a free-flow speed would convert a measurement into a fabricated
 * comparison, so a reference delay is simply absent until someone supplies and
 * attributes the reference value.
 *
 * INPUTS   speed_delay_observations rows joined to their envelope
 * OUTPUTS  per-run journey times/speeds, per-segment performance, delay split
 * UNITS    metres, seconds, km/h
 */

import {
  describe,
  isFiniteNumber,
  mean,
  round,
  speedKph,
  sum,
  travelTimeS,
} from "./units.js";
import {
  ANALYSIS_READY_STATUSES,
  CONFIDENCE,
  insufficientResult,
  makeResult,
  partitionObservations,
  provisionalLimitation,
  weakestConfidence,
} from "./result.js";

export const METHOD_REF = "speed_delay@1.0.0";

/** Distance provenance, in descending order of trust. */
export const DISTANCE_SOURCE = {
  ODOMETER: "odometer",
  GPS: "gps",
  SEGMENT_GEOMETRY: "segment_geometry",
  ALIGNMENT_GEOMETRY: "alignment_geometry",
};

const MEASURED_DISTANCE_SOURCES = [DISTANCE_SOURCE.ODOMETER, DISTANCE_SOURCE.GPS];

function normaliseRow(row) {
  const payload = row.payload ?? row;
  return {
    observationId: row.observation_id ?? row.id ?? null,
    status: row.status ?? "raw",
    routeId: payload.route_id ?? row.route_id ?? null,
    routeNumber: row.route_number ?? null,
    alignmentId: payload.alignment_id ?? row.alignment_id ?? null,
    alignmentName: row.alignment_name ?? null,
    segmentId: payload.segment_id ?? row.segment_id ?? null,
    segmentCode: row.segment_code ?? null,
    segmentName: row.segment_name ?? null,
    fromStopId: payload.from_stop_id ?? null,
    toStopId: payload.to_stop_id ?? null,
    fromStopName: row.from_stop_name ?? null,
    toStopName: row.to_stop_name ?? null,
    direction: payload.direction ?? row.direction ?? "outbound",
    period: row.period ?? null,
    observedDate: row.observed_date ?? null,
    runRef: payload.run_ref ?? row.run_ref ?? null,
    segmentSequence: toFiniteOrNull(payload.segment_sequence),
    travelTimeS: toFiniteOrNull(payload.travel_time_s),
    runningTimeS: toFiniteOrNull(payload.running_time_s),
    stoppedTimeS: toFiniteOrNull(payload.stopped_time_s),
    distanceM: toFiniteOrNull(payload.distance_m),
    distanceSource: payload.distance_source ?? null,
    stopCount: toFiniteOrNull(payload.stop_count),
    signalDelayS: toFiniteOrNull(payload.signal_delay_s),
    congestionDelayS: toFiniteOrNull(payload.congestion_delay_s),
    boardingDelayS: toFiniteOrNull(payload.boarding_delay_s),
    otherDelayS: toFiniteOrNull(payload.other_delay_s),
    delayCause: payload.delay_cause ?? null,
    // Geometry length, available as a fallback distance when nothing was
    // measured in the field.
    segmentLengthM: toFiniteOrNull(row.segment_length_m),
  };
}

function toFiniteOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Resolve the distance to use for a segment traversal, and say where it came
 * from. A measured distance always wins; geometry is a labelled fallback.
 */
function resolveDistance(row) {
  if (isFiniteNumber(row.distanceM) && row.distanceM > 0) {
    const source = row.distanceSource ?? DISTANCE_SOURCE.ODOMETER;
    return {
      distanceM: row.distanceM,
      source,
      isMeasured: MEASURED_DISTANCE_SOURCES.includes(source),
    };
  }
  if (isFiniteNumber(row.segmentLengthM) && row.segmentLengthM > 0) {
    return {
      distanceM: row.segmentLengthM,
      source: DISTANCE_SOURCE.SEGMENT_GEOMETRY,
      isMeasured: false,
    };
  }
  return { distanceM: null, source: null, isMeasured: false };
}

/**
 * Speed and delay analysis.
 *
 * @param {object[]} observations
 * @param {object}   options
 * @param {number}  [options.referenceSpeedKph]  reference/free-flow speed for
 *   delay computation. No default: omit it and reference delay is not reported.
 * @param {string}  [options.referenceSpeedSource]  attribution for the above.
 * @param {string[]}[options.statuses]
 * @param {object}  [options.filters]
 */
export function analyseSpeedDelay(observations = [], options = {}) {
  const {
    referenceSpeedKph = null,
    referenceSpeedSource = null,
    statuses = ANALYSIS_READY_STATUSES,
    filters = {},
  } = options;

  const { included, provenance } = partitionObservations(observations, { statuses });

  if (included.length === 0) {
    return insufficientResult({
      methodRef: METHOD_REF,
      kind: "speed_delay",
      reason:
        "No travel-time observations are available for the selected filters and review status.",
      filters,
      provenance,
    });
  }

  const rows = included
    .map(normaliseRow)
    .filter((r) => isFiniteNumber(r.travelTimeS) && r.travelTimeS > 0);

  if (rows.length === 0) {
    return insufficientResult({
      methodRef: METHOD_REF,
      kind: "speed_delay",
      reason:
        "No observation in the selection carries a positive travel time, so no journey time or speed can be computed.",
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

  /* --- Reference speed handling ------------------------------------------ */
  const hasReference = isFiniteNumber(referenceSpeedKph) && referenceSpeedKph > 0;
  if (hasReference) {
    assumptions.referenceSpeedKph = {
      value: referenceSpeedKph,
      unit: "km/h",
      source:
        referenceSpeedSource ??
        "Supplied by the analyst. No source was recorded — state the basis for this reference speed before using the delay figures in a report.",
    };
    if (!referenceSpeedSource) {
      limitations.push(
        "A reference speed was supplied without a source. Reference-based delay figures are only defensible when the reference speed is attributed (posted limit, observed off-peak run, or design speed)."
      );
    }
  } else {
    limitations.push(
      "No reference speed was supplied, so delay against free-flow conditions is not reported. Only directly observed stopped time and itemised delay causes are shown. Traffix does not hold default free-flow speeds."
    );
  }

  /* --- Per-segment traversals -------------------------------------------- */
  const traversals = rows.map((r) => {
    const dist = resolveDistance(r);
    const journeySpeed = speedKph(dist.distanceM, r.travelTimeS);
    const runningSpeed = speedKph(dist.distanceM, r.runningTimeS);

    // Observed delay: prefer the explicitly recorded stopped time; otherwise
    // sum the itemised causes. Returns null when neither was recorded —
    // "no delay recorded" is not the same as "no delay occurred".
    const itemised =
      [r.signalDelayS, r.congestionDelayS, r.boardingDelayS, r.otherDelayS]
        .filter(isFiniteNumber);
    const observedDelayS = isFiniteNumber(r.stoppedTimeS)
      ? r.stoppedTimeS
      : itemised.length > 0
        ? sum(itemised)
        : null;

    // Reference delay, only where a reference speed exists.
    let referenceDelayS = null;
    let delayRateSPerKm = null;
    if (hasReference && isFiniteNumber(dist.distanceM)) {
      const idealS = travelTimeS(dist.distanceM, referenceSpeedKph);
      if (isFiniteNumber(idealS)) {
        referenceDelayS = round(r.travelTimeS - idealS, 1);
        const km = dist.distanceM / 1000;
        delayRateSPerKm = km > 0 ? round(referenceDelayS / km, 1) : null;
      }
    }

    return {
      observationId: r.observationId,
      runRef: r.runRef,
      routeId: r.routeId,
      routeNumber: r.routeNumber,
      alignmentId: r.alignmentId,
      alignmentName: r.alignmentName,
      segmentId: r.segmentId,
      segmentCode: r.segmentCode,
      segmentName:
        r.segmentName ??
        (r.fromStopName && r.toStopName ? `${r.fromStopName} → ${r.toStopName}` : null),
      segmentSequence: r.segmentSequence,
      direction: r.direction,
      period: r.period,
      observedDate: r.observedDate,
      travelTimeS: r.travelTimeS,
      runningTimeS: r.runningTimeS,
      stoppedTimeS: r.stoppedTimeS,
      distanceM: dist.distanceM,
      distanceSource: dist.source,
      distanceIsMeasured: dist.isMeasured,
      journeySpeedKph: round(journeySpeed, 2),
      runningSpeedKph: round(runningSpeed, 2),
      observedDelayS,
      referenceDelayS,
      delayRateSPerKm,
      stopCount: r.stopCount,
      delayBreakdown: {
        signal: r.signalDelayS,
        congestion: r.congestionDelayS,
        boarding: r.boardingDelayS,
        other: r.otherDelayS,
      },
      delayCause: r.delayCause,
    };
  });

  /* --- Distance provenance accounting ----------------------------------- */
  const noDistance = traversals.filter((t) => t.distanceM === null).length;
  const geometryDistance = traversals.filter(
    (t) => t.distanceM !== null && !t.distanceIsMeasured
  ).length;

  if (noDistance > 0) {
    limitations.push(
      `${noDistance} segment traversal(s) have neither a measured distance nor a segment geometry, so no speed could be computed for them. Travel times are still reported.`
    );
  }
  if (geometryDistance > 0) {
    limitations.push(
      `${geometryDistance} segment traversal(s) use the distance derived from mapped route geometry rather than a field measurement. Speeds for these are estimates: the vehicle's actual path may differ from the digitised line.`
    );
  }

  /* --- Per-run journey totals -------------------------------------------- */
  // A run is one vehicle traversing a sequence of segments. Run-level speed is
  // computed from summed distance over summed time, which is the only figure
  // that describes the journey a passenger actually experiences.
  const runMap = new Map();
  for (const t of traversals) {
    if (!t.runRef) continue;
    const key = `${t.runRef}|${t.direction}|${t.observedDate ?? ""}`;
    if (!runMap.has(key)) {
      runMap.set(key, {
        runRef: t.runRef,
        routeId: t.routeId,
        routeNumber: t.routeNumber,
        alignmentId: t.alignmentId,
        alignmentName: t.alignmentName,
        direction: t.direction,
        period: t.period,
        observedDate: t.observedDate,
        segments: [],
      });
    }
    runMap.get(key).segments.push(t);
  }

  const runs = [...runMap.values()].map((run) => {
    const segments = run.segments.sort(
      (a, b) => (a.segmentSequence ?? 0) - (b.segmentSequence ?? 0)
    );
    const totalTimeS = sum(segments.map((s) => s.travelTimeS));
    const distances = segments.map((s) => s.distanceM);
    const allHaveDistance = distances.every(isFiniteNumber);
    const totalDistanceM = allHaveDistance ? sum(distances) : null;
    const anyEstimatedDistance = segments.some(
      (s) => s.distanceM !== null && !s.distanceIsMeasured
    );

    const observedDelays = segments.map((s) => s.observedDelayS).filter(isFiniteNumber);
    const referenceDelays = segments.map((s) => s.referenceDelayS).filter(isFiniteNumber);

    return {
      ...run,
      segments,
      segmentCount: segments.length,
      totalJourneyTimeS: round(totalTimeS, 1),
      totalDistanceM: totalDistanceM === null ? null : round(totalDistanceM, 1),
      // Journey speed over the whole run: totals, not a mean of segment speeds.
      averageJourneySpeedKph: round(speedKph(totalDistanceM, totalTimeS), 2),
      totalObservedDelayS: observedDelays.length ? round(sum(observedDelays), 1) : null,
      totalReferenceDelayS: referenceDelays.length ? round(sum(referenceDelays), 1) : null,
      // Proportion of the journey spent stationary.
      stoppedTimeShare:
        observedDelays.length && totalTimeS > 0
          ? round(sum(observedDelays) / totalTimeS, 3)
          : null,
      totalStops: sum(segments.map((s) => s.stopCount).filter(isFiniteNumber)) || null,
      distanceIsEstimated: anyEstimatedDistance,
      distanceIncomplete: !allHaveDistance,
    };
  });

  const orphanTraversals = traversals.filter((t) => !t.runRef).length;
  if (orphanTraversals > 0) {
    limitations.push(
      `${orphanTraversals} segment traversal(s) carry no run reference, so they contribute to segment statistics but not to end-to-end journey times.`
    );
  }

  /* --- Per-segment performance ------------------------------------------- */
  const segmentMap = new Map();
  for (const t of traversals) {
    const key = t.segmentId ?? `${t.segmentName ?? "unnamed"}|${t.direction}`;
    if (!segmentMap.has(key)) {
      segmentMap.set(key, {
        segmentId: t.segmentId,
        segmentCode: t.segmentCode,
        segmentName: t.segmentName,
        direction: t.direction,
        segmentSequence: t.segmentSequence,
        distanceM: t.distanceM,
        travelTimes: [],
        journeySpeeds: [],
        observedDelays: [],
        referenceDelays: [],
      });
    }
    const agg = segmentMap.get(key);
    agg.travelTimes.push(t.travelTimeS);
    if (isFiniteNumber(t.journeySpeedKph)) agg.journeySpeeds.push(t.journeySpeedKph);
    if (isFiniteNumber(t.observedDelayS)) agg.observedDelays.push(t.observedDelayS);
    if (isFiniteNumber(t.referenceDelayS)) agg.referenceDelays.push(t.referenceDelayS);
  }

  const bySegment = [...segmentMap.values()]
    .map((agg) => {
      const meanTime = mean(agg.travelTimes);
      return {
        segmentId: agg.segmentId,
        segmentCode: agg.segmentCode,
        segmentName: agg.segmentName,
        direction: agg.direction,
        segmentSequence: agg.segmentSequence,
        distanceM: agg.distanceM,
        runCount: agg.travelTimes.length,
        meanTravelTimeS: round(meanTime, 1),
        travelTimeStats: describe(agg.travelTimes),
        // Speed from the mean time over the segment distance, consistent with
        // the run-level method.
        meanJourneySpeedKph: round(speedKph(agg.distanceM, meanTime), 2),
        speedStats: describe(agg.journeySpeeds),
        meanObservedDelayS: agg.observedDelays.length
          ? round(mean(agg.observedDelays), 1)
          : null,
        meanReferenceDelayS: agg.referenceDelays.length
          ? round(mean(agg.referenceDelays), 1)
          : null,
        // Travel-time reliability: a high coefficient of variation means the
        // segment is unpredictable, which matters as much as the mean.
        reliabilityCv: describe(agg.travelTimes).cv,
      };
    })
    .sort((a, b) => (a.segmentSequence ?? 0) - (b.segmentSequence ?? 0));

  /* --- Grouped comparisons ----------------------------------------------- */
  const byDirection = groupRuns(runs, (r) => r.direction, (r) => ({ direction: r.direction }));
  const byPeriod = groupRuns(runs, (r) => r.period, (r) => ({ period: r.period }));
  const byRoute = groupRuns(runs, (r) => r.routeId, (r) => ({
    routeId: r.routeId,
    routeNumber: r.routeNumber,
  }));
  // Alignment comparison — the lower-road vs upper-road question.
  const byAlignment = groupRuns(runs, (r) => r.alignmentId, (r) => ({
    alignmentId: r.alignmentId,
    alignmentName: r.alignmentName,
  }));

  /* --- Worst-performing segments ----------------------------------------- */
  const slowestSegments = [...bySegment]
    .filter((s) => isFiniteNumber(s.meanJourneySpeedKph))
    .sort((a, b) => a.meanJourneySpeedKph - b.meanJourneySpeedKph)
    .slice(0, 10);

  const mostDelayedSegments = [...bySegment]
    .filter((s) => isFiniteNumber(s.meanObservedDelayS))
    .sort((a, b) => b.meanObservedDelayS - a.meanObservedDelayS)
    .slice(0, 10);

  /* --- Delay cause split -------------------------------------------------- */
  const delayTotals = {
    signal: sum(traversals.map((t) => t.delayBreakdown.signal).filter(isFiniteNumber)),
    congestion: sum(traversals.map((t) => t.delayBreakdown.congestion).filter(isFiniteNumber)),
    boarding: sum(traversals.map((t) => t.delayBreakdown.boarding).filter(isFiniteNumber)),
    other: sum(traversals.map((t) => t.delayBreakdown.other).filter(isFiniteNumber)),
  };
  const delayTotal = sum(Object.values(delayTotals));
  const delayBreakdown = Object.entries(delayTotals).map(([cause, seconds]) => ({
    cause,
    seconds: round(seconds, 1),
    share: delayTotal > 0 ? round(seconds / delayTotal, 4) : null,
  }));

  const anyItemisedDelay = delayTotal > 0;
  if (!anyItemisedDelay) {
    limitations.push(
      "No delay causes were itemised in the field, so delay cannot be attributed to signals, congestion or boarding. Only total travel times are available."
    );
  }

  /* --- Confidence --------------------------------------------------------- */
  let confidence = CONFIDENCE.MEASURED;
  if (hasReference) {
    confidence = weakestConfidence(confidence, CONFIDENCE.ESTIMATED);
  }
  if (geometryDistance > 0) {
    confidence = weakestConfidence(confidence, CONFIDENCE.ESTIMATED);
  }
  if (noDistance > 0 || rawCount > 0 || flaggedCount > 0 || orphanTraversals > 0) {
    confidence = weakestConfidence(confidence, CONFIDENCE.PARTIAL);
  }

  const runSpeeds = runs.map((r) => r.averageJourneySpeedKph).filter(isFiniteNumber);
  const runTimes = runs.map((r) => r.totalJourneyTimeS).filter(isFiniteNumber);

  if (runs.length > 0 && runs.length < 3) {
    limitations.push(
      `End-to-end journey times rest on ${runs.length} run(s). Travel time varies substantially between runs, so a small number of runs gives a weak estimate of typical conditions.`
    );
    confidence = weakestConfidence(confidence, CONFIDENCE.PARTIAL);
  }

  const data = {
    traversals,
    runs,
    bySegment,
    byDirection,
    byPeriod,
    byRoute,
    byAlignment,
    slowestSegments,
    mostDelayedSegments,
    delayBreakdown,
    totals: {
      traversalCount: traversals.length,
      runCount: runs.length,
      segmentCount: bySegment.length,
      meanJourneyTimeS: round(mean(runTimes), 1),
      medianJourneyTimeS: describe(runTimes).median,
      meanJourneySpeedKph: round(mean(runSpeeds), 2),
      journeyTimeStats: describe(runTimes),
      journeySpeedStats: describe(runSpeeds),
      // 85th-percentile journey time: the figure a schedule must accommodate
      // if most runs are to arrive on time.
      p85JourneyTimeS: describe(runTimes).p85,
      totalObservedDelayS: round(
        sum(runs.map((r) => r.totalObservedDelayS).filter(isFiniteNumber)),
        1
      ),
    },
    referenceSpeedKph: hasReference ? referenceSpeedKph : null,
  };

  return makeResult({
    methodRef: METHOD_REF,
    kind: "speed_delay",
    data,
    confidence,
    limitations,
    assumptions,
    provenance,
    filters,
  });
}

/** Aggregate run-level metrics by a grouping key. */
function groupRuns(runs, keyFn, describeFn) {
  const map = new Map();
  for (const r of runs) {
    const key = keyFn(r);
    if (key === null || key === undefined) continue;
    if (!map.has(key)) {
      map.set(key, { ...describeFn(r), times: [], speeds: [], delays: [], distances: [] });
    }
    const agg = map.get(key);
    if (isFiniteNumber(r.totalJourneyTimeS)) agg.times.push(r.totalJourneyTimeS);
    if (isFiniteNumber(r.averageJourneySpeedKph)) agg.speeds.push(r.averageJourneySpeedKph);
    if (isFiniteNumber(r.totalObservedDelayS)) agg.delays.push(r.totalObservedDelayS);
    if (isFiniteNumber(r.totalDistanceM)) agg.distances.push(r.totalDistanceM);
  }
  return [...map.values()].map(({ times, speeds, delays, distances, ...rest }) => ({
    ...rest,
    runCount: times.length,
    meanJourneyTimeS: round(mean(times), 1),
    medianJourneyTimeS: describe(times).median,
    p85JourneyTimeS: describe(times).p85,
    meanJourneySpeedKph: round(mean(speeds), 2),
    meanObservedDelayS: delays.length ? round(mean(delays), 1) : null,
    meanDistanceM: distances.length ? round(mean(distances), 1) : null,
    journeyTimeCv: describe(times).cv,
  }));
}

/** Export rows for segment performance. */
export function speedDelayExportRows(result) {
  if (!result?.data?.bySegment) return [];
  return result.data.bySegment.map((s) => ({
    "Sequence": s.segmentSequence ?? "",
    "Segment code": s.segmentCode ?? "",
    "Segment": s.segmentName ?? "",
    "Direction": s.direction ?? "",
    "Distance (m)": s.distanceM ?? "",
    "Runs": s.runCount,
    "Mean travel time (s)": s.meanTravelTimeS ?? "",
    "Mean journey speed (km/h)": s.meanJourneySpeedKph ?? "",
    "Mean observed delay (s)": s.meanObservedDelayS ?? "",
    "Mean reference delay (s)": s.meanReferenceDelayS ?? "",
    "Travel time CV": s.reliabilityCv ?? "",
  }));
}

/** Export rows for end-to-end runs. */
export function runExportRows(result) {
  if (!result?.data?.runs) return [];
  return result.data.runs.map((r) => ({
    "Run": r.runRef ?? "",
    "Route": r.routeNumber ?? "",
    "Alignment": r.alignmentName ?? "",
    "Direction": r.direction ?? "",
    "Period": r.period ?? "",
    "Date": r.observedDate ?? "",
    "Segments": r.segmentCount,
    "Journey time (s)": r.totalJourneyTimeS ?? "",
    "Journey distance (m)": r.totalDistanceM ?? "",
    "Average journey speed (km/h)": r.averageJourneySpeedKph ?? "",
    "Observed delay (s)": r.totalObservedDelayS ?? "",
    "Stopped time share": r.stoppedTimeShare ?? "",
    "Distance estimated": r.distanceIsEstimated ? "yes" : "no",
  }));
}
