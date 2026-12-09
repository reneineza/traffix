/**
 * Route performance analysis.
 *
 * METHOD
 * ------
 * Brings the separate analyses together into one performance picture for a
 * route. Nothing here recomputes demand or travel time: it consumes the
 * results of `boarding-alighting`, `passenger-load`, `speed-delay` and
 * `accessibility`, and derives the composite indicators that depend on more
 * than one of them.
 *
 * DERIVED INDICATORS
 * ------------------
 *   Stop density              stops per route-kilometre
 *   Mean stop spacing         route length / (stop count − 1)
 *   Boardings per km          total boardings / route length in km
 *   Average trip length       passenger-km / total boardings
 *   Load factor at peak       peak load / vehicle capacity
 *   Commercial speed          route length / total journey time
 *
 * Average trip length deserves a note. From a boarding/alighting survey it is
 * derived as
 *
 *     L̄ = passenger-km / boardings
 *
 * which requires both a complete load profile and measured stop chainage. When
 * either is missing the indicator is withheld rather than approximated, since
 * an average trip length computed from a partial profile is not comparable
 * with one computed from a complete one.
 *
 * NO COMPOSITE SCORE
 * ------------------
 * Traffix does not combine these indicators into a single route score. A
 * weighted index would bury the trade-offs that the engineer is being asked to
 * judge, and the weights would be the software's opinion rather than the
 * project's. Indicators are reported side by side.
 *
 * INPUTS   route record, alignment, stops, plus prior analysis results
 * OUTPUTS  per-route indicator set with the provenance of each indicator
 * UNITS    metres, km, seconds, passengers
 */

import { isFiniteNumber, round, speedKph, sum } from "./units.js";
import {
  CONFIDENCE,
  insufficientResult,
  makeResult,
  weakestConfidence,
} from "./result.js";

export const METHOD_REF = "route_performance@1.0.0";

/**
 * Assemble the performance indicator set for one route.
 *
 * Every indicator carries `{ value, unit, available, basis }` so the UI can
 * show why a figure is missing instead of rendering a blank or a zero.
 *
 * @param {object} input
 * @param {object} input.route            route record
 * @param {object} [input.alignment]      active alignment (for length_m)
 * @param {object[]} [input.stops]        stops on the route, with sequence
 * @param {object} [input.demandResult]   result of analyseBoardingAlighting
 * @param {object} [input.loadResult]     result of analysePassengerLoad
 * @param {object} [input.speedResult]    result of analyseSpeedDelay
 * @param {object} [input.accessResult]   result of analyseAccessibility
 * @param {object} [options]
 */
export function analyseRoutePerformance(
  {
    route,
    alignment = null,
    stops = [],
    demandResult = null,
    loadResult = null,
    speedResult = null,
    accessResult = null,
  } = {},
  options = {}
) {
  const { filters = {} } = options;

  if (!route) {
    return insufficientResult({
      methodRef: METHOD_REF,
      kind: "route_performance",
      reason: "No route was supplied for performance analysis.",
      filters,
    });
  }

  const limitations = [];
  const assumptions = {};
  let confidence = CONFIDENCE.MEASURED;

  /* --- Route geometry ----------------------------------------------------- */
  const lengthM = toFiniteOrNull(alignment?.length_m);
  const stopCount = stops.length;

  if (lengthM === null) {
    limitations.push(
      "The route has no measured length because no alignment geometry has been drawn or imported. Distance-based indicators (stop density, boardings per kilometre, commercial speed) are not reported."
    );
    confidence = weakestConfidence(confidence, CONFIDENCE.PARTIAL);
  }

  const lengthKm = lengthM === null ? null : lengthM / 1000;

  /* --- Stop configuration ------------------------------------------------- */
  const stopDensity =
    lengthKm && lengthKm > 0 ? round(stopCount / lengthKm, 2) : null;

  // Mean spacing from route length over the number of inter-stop links.
  const meanSpacingFromLength =
    lengthM !== null && stopCount > 1 ? round(lengthM / (stopCount - 1), 1) : null;

  // Observed spacing from the accessibility analysis, where chainage exists.
  const observedSpacing = accessResult?.data?.stopSpacing?.meanSpacingM ?? null;

  /* --- Demand ------------------------------------------------------------- */
  const totalBoardings = demandResult?.data?.totals?.boardings ?? null;
  const totalAlightings = demandResult?.data?.totals?.alightings ?? null;
  const observedRuns = demandResult?.data?.totals?.runCount ?? null;

  const boardingsPerKm =
    isFiniteNumber(totalBoardings) && lengthKm && lengthKm > 0
      ? round(totalBoardings / lengthKm, 2)
      : null;

  const boardingsPerRun = demandResult?.data?.totals?.boardingsPerRun ?? null;

  if (!demandResult || demandResult.confidence === CONFIDENCE.INSUFFICIENT) {
    limitations.push(
      "No usable passenger demand analysis is available for this route, so demand indicators are not reported."
    );
    confidence = weakestConfidence(confidence, CONFIDENCE.PARTIAL);
  }

  /* --- Load --------------------------------------------------------------- */
  const peak = loadResult?.data?.peak ?? null;
  const peakLoad = peak?.observedPeakLoad ?? null;
  const peakIsLowerBound = peak?.isLowerBound === true;
  const vehicleCapacity = toFiniteOrNull(route.vehicle_capacity);

  const loadFactorAtPeak =
    isFiniteNumber(peakLoad) && vehicleCapacity && vehicleCapacity > 0
      ? round(peakLoad / vehicleCapacity, 3)
      : null;

  if (peakIsLowerBound) {
    limitations.push(
      "The peak load figure is a lower bound: the initial on-board load was not established on any observed run. Capacity conclusions drawn from it will understate the true requirement."
    );
    confidence = weakestConfidence(confidence, CONFIDENCE.ESTIMATED);
  }

  if (!vehicleCapacity) {
    limitations.push(
      "No vehicle capacity is recorded for this route, so the load factor is not reported. Record the capacity of the vehicle type in service to enable it."
    );
  } else {
    assumptions.vehicleCapacity = {
      value: vehicleCapacity,
      unit: "passengers",
      source: "Route configuration in Transport Network",
    };
  }

  /* --- Passenger-kilometres and average trip length ---------------------- */
  const passengerKm = loadResult?.data?.passengerKm ?? null;
  const pkmComplete =
    passengerKm !== null &&
    passengerKm.runsExcluded === 0 &&
    isFiniteNumber(passengerKm.total) &&
    passengerKm.total > 0;

  // L̄ = passenger-km / boardings. Withheld unless both inputs are complete,
  // because a partial numerator over a complete denominator understates the
  // mean trip length without any signal that it has done so.
  let averageTripLengthKm = null;
  if (pkmComplete && isFiniteNumber(totalBoardings) && totalBoardings > 0) {
    averageTripLengthKm = round(passengerKm.total / totalBoardings, 2);
  } else if (isFiniteNumber(totalBoardings) && totalBoardings > 0) {
    limitations.push(
      "Average passenger trip length is not reported: it requires passenger-kilometres from a complete load profile with measured stop chainage, which is not available for every observed run."
    );
  }

  /* --- Travel time -------------------------------------------------------- */
  const journeyTimeS = speedResult?.data?.totals?.meanJourneyTimeS ?? null;
  const p85JourneyTimeS = speedResult?.data?.totals?.p85JourneyTimeS ?? null;
  const observedJourneySpeed = speedResult?.data?.totals?.meanJourneySpeedKph ?? null;
  const totalDelayS = speedResult?.data?.totals?.totalObservedDelayS ?? null;

  // Commercial speed over the full route length, as distinct from the mean of
  // the surveyed segments (which may not cover the whole route).
  const commercialSpeedKph =
    lengthM !== null && isFiniteNumber(journeyTimeS)
      ? round(speedKph(lengthM, journeyTimeS), 2)
      : null;

  if (!speedResult || speedResult.confidence === CONFIDENCE.INSUFFICIENT) {
    limitations.push(
      "No usable travel-time analysis is available for this route, so journey time and speed indicators are not reported."
    );
    confidence = weakestConfidence(confidence, CONFIDENCE.PARTIAL);
  } else if (
    lengthM !== null &&
    isFiniteNumber(journeyTimeS) &&
    speedResult?.data?.runs?.length
  ) {
    // Warn when the surveyed segments cover materially less than the route:
    // a commercial speed computed from the full length over a partial journey
    // time would be wrong, so flag the mismatch.
    const surveyedDistances = speedResult.data.runs
      .map((r) => r.totalDistanceM)
      .filter(isFiniteNumber);
    if (surveyedDistances.length > 0) {
      const meanSurveyed = sum(surveyedDistances) / surveyedDistances.length;
      const coverage = meanSurveyed / lengthM;
      if (coverage < 0.85) {
        limitations.push(
          `Travel-time runs covered on average ${round(coverage * 100, 0)}% of the route length. The commercial speed shown divides the full route length by the surveyed journey time and therefore overstates the speed; treat the segment speeds as the reliable figures.`
        );
        confidence = weakestConfidence(confidence, CONFIDENCE.ESTIMATED);
      }
    }
  }

  /* --- Service ------------------------------------------------------------ */
  const headwayMinutes = toFiniteOrNull(route.headway_minutes);
  // Vehicles per hour implied by the headway, where a headway is recorded.
  const vehiclesPerHour =
    headwayMinutes && headwayMinutes > 0 ? round(60 / headwayMinutes, 2) : null;
  // Offered capacity per hour, which needs both headway and vehicle capacity.
  const offeredCapacityPerHour =
    vehiclesPerHour && vehicleCapacity
      ? round(vehiclesPerHour * vehicleCapacity, 0)
      : null;

  if (!headwayMinutes) {
    limitations.push(
      "No service headway is recorded for this route, so frequency and offered capacity are not reported. Headway must be observed in the field or supplied by the operator."
    );
  }

  /* --- Accessibility ------------------------------------------------------ */
  const catchmentStopCount = accessResult?.data?.coverage?.stopCount ?? null;
  const populationServed = accessResult?.data?.population?.reportable
    ? accessResult.data.population.populationServed
    : null;

  if (accessResult) {
    // The Euclidean caveat propagates to the route-level view.
    confidence = weakestConfidence(confidence, accessResult.confidence);
  }

  /* --- Indicator set ----------------------------------------------------- */
  // Each indicator states its own availability and basis, so the UI can render
  // "not available — no alignment geometry" rather than an empty cell.
  const indicators = {
    routeLengthM: indicator(lengthM, "m", "Active alignment geometry"),
    routeLengthKm: indicator(lengthKm === null ? null : round(lengthKm, 3), "km", "Active alignment geometry"),
    stopCount: indicator(stopCount, "stops", "Route stop configuration"),
    stopDensityPerKm: indicator(stopDensity, "stops/km", "Stop count over alignment length"),
    meanStopSpacingM: indicator(
      observedSpacing ?? meanSpacingFromLength,
      "m",
      observedSpacing !== null
        ? "Measured chainage between consecutive stops"
        : "Alignment length divided by the number of inter-stop links"
    ),
    totalBoardings: indicator(totalBoardings, "passengers", "Boarding and alighting survey"),
    totalAlightings: indicator(totalAlightings, "passengers", "Boarding and alighting survey"),
    boardingsPerKm: indicator(boardingsPerKm, "passengers/km", "Observed boardings over alignment length"),
    boardingsPerRun: indicator(boardingsPerRun, "passengers/run", "Observed boardings over distinct vehicle runs"),
    observedRuns: indicator(observedRuns, "runs", "Distinct run references in the survey"),
    peakLoad: indicator(
      peakLoad,
      "passengers",
      peakIsLowerBound
        ? "Lower bound — initial on-board load not established"
        : "Maximum of the computed load profile"
    ),
    loadFactorAtPeak: indicator(loadFactorAtPeak, "ratio", "Peak load over recorded vehicle capacity"),
    passengerKm: indicator(
      pkmComplete ? passengerKm.total : null,
      "passenger-km",
      "Load carried over each inter-stop link, summed"
    ),
    averageTripLengthKm: indicator(
      averageTripLengthKm,
      "km",
      "Passenger-kilometres divided by total boardings"
    ),
    meanJourneyTimeS: indicator(journeyTimeS, "s", "Mean of observed end-to-end runs"),
    p85JourneyTimeS: indicator(
      p85JourneyTimeS,
      "s",
      "85th percentile of observed runs — the time a schedule must allow"
    ),
    observedJourneySpeedKph: indicator(
      observedJourneySpeed,
      "km/h",
      "Mean of observed run speeds over surveyed distance"
    ),
    commercialSpeedKph: indicator(
      commercialSpeedKph,
      "km/h",
      "Full alignment length over mean observed journey time"
    ),
    totalObservedDelayS: indicator(totalDelayS, "s", "Stopped time and itemised delays recorded in the field"),
    headwayMinutes: indicator(headwayMinutes, "min", "Route service configuration"),
    vehiclesPerHour: indicator(vehiclesPerHour, "veh/h", "Derived from recorded headway"),
    offeredCapacityPerHour: indicator(
      offeredCapacityPerHour,
      "passengers/h",
      "Vehicles per hour multiplied by vehicle capacity"
    ),
    stopsWithCatchment: indicator(catchmentStopCount, "stops", "Stops with a recorded location"),
    populationWithinCatchment: indicator(
      populationServed,
      "people",
      "Zones with a cited population figure whose centroid falls within a straight-line stop catchment"
    ),
  };

  const availableCount = Object.values(indicators).filter((i) => i.available).length;
  const totalCount = Object.keys(indicators).length;

  if (availableCount < totalCount / 2) {
    limitations.push(
      `${totalCount - availableCount} of ${totalCount} performance indicators could not be computed from the data collected so far. The route performance picture is incomplete.`
    );
    confidence = weakestConfidence(confidence, CONFIDENCE.PARTIAL);
  }

  const data = {
    route: {
      routeId: route.id,
      routeNumber: route.route_number,
      name: route.name,
      origin: route.origin_name,
      destination: route.destination_name,
      direction: route.direction,
      operator: route.operator_name,
    },
    alignment: alignment
      ? {
          alignmentId: alignment.id,
          name: alignment.name,
          kind: alignment.kind,
          lengthM,
        }
      : null,
    indicators,
    indicatorAvailability: {
      available: availableCount,
      total: totalCount,
      share: round(availableCount / totalCount, 3),
    },
    // Where each contributing analysis came from, for the traceability panel.
    sourceAnalyses: {
      demand: summariseSource(demandResult),
      load: summariseSource(loadResult),
      speed: summariseSource(speedResult),
      accessibility: summariseSource(accessResult),
    },
  };

  // Caveats from the contributing analyses travel with the composite result.
  const inheritedLimitations = [
    ...(demandResult?.limitations ?? []),
    ...(loadResult?.limitations ?? []),
    ...(speedResult?.limitations ?? []),
    ...(accessResult?.limitations ?? []),
  ];

  return makeResult({
    methodRef: METHOD_REF,
    kind: "route_performance",
    data,
    confidence,
    limitations: [...new Set([...limitations, ...inheritedLimitations])],
    assumptions: {
      ...assumptions,
      ...(loadResult?.assumptions ?? {}),
      ...(speedResult?.assumptions ?? {}),
      ...(accessResult?.assumptions ?? {}),
    },
    provenance: {
      // Union of every observation that fed any contributing analysis.
      observationIds: [
        ...new Set([
          ...(demandResult?.provenance?.observationIds ?? []),
          ...(loadResult?.provenance?.observationIds ?? []),
          ...(speedResult?.provenance?.observationIds ?? []),
        ]),
      ],
      includedCount:
        (demandResult?.provenance?.includedCount ?? 0) +
        (speedResult?.provenance?.includedCount ?? 0),
      excludedCount:
        (demandResult?.provenance?.excludedCount ?? 0) +
        (speedResult?.provenance?.excludedCount ?? 0),
    },
    filters,
  });
}

/** Wrap a value with its unit and the basis on which it was computed. */
function indicator(value, unit, basis) {
  const available = value !== null && value !== undefined && !Number.isNaN(value);
  return {
    value: available ? value : null,
    unit,
    available,
    basis,
  };
}

function summariseSource(result) {
  if (!result) return { available: false };
  return {
    available: result.confidence !== CONFIDENCE.INSUFFICIENT,
    methodRef: result.methodRef,
    confidence: result.confidence,
    observationCount: result.provenance?.includedCount ?? 0,
    limitationCount: result.limitations?.length ?? 0,
  };
}

function toFiniteOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Export rows: one indicator per row, with its basis. */
export function routePerformanceExportRows(result) {
  if (!result?.data?.indicators) return [];
  const route = result.data.route;
  return Object.entries(result.data.indicators).map(([key, ind]) => ({
    "Route": route.routeNumber ?? "",
    "Indicator": humanise(key),
    "Value": ind.available ? ind.value : "not available",
    "Unit": ind.unit,
    "Basis": ind.basis,
  }));
}

function humanise(camel) {
  return camel
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (c) => c.toUpperCase())
    .replace(/\bKph\b/, "(km/h)")
    .replace(/\bKm\b/, "(km)")
    .replace(/\bM\b/, "(m)")
    .replace(/\bS\b/, "(s)")
    .trim();
}
