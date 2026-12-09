/**
 * Traffix engineering layer — public surface.
 *
 * Everything here is pure JavaScript with no React, no Supabase client and no
 * DOM dependency. That separation is deliberate: the calculations are the part
 * of the product that must be verifiable, so they are kept testable in
 * isolation and reusable from a server route, a client component, a report
 * generator or a test.
 *
 * Each analysis returns the same result envelope (see `result.js`), carrying
 * its confidence level, limitations, assumptions and the provenance of the
 * observations it used.
 *
 * Method registry
 * ---------------
 * `METHODS` maps each analysis kind to its module reference and a short
 * description. `analysis_runs.method_ref` stores these strings so a stored
 * result stays interpretable after a methodology change.
 */

export {
  CONFIDENCE,
  ANALYSIS_READY_STATUSES,
  PROVISIONAL_STATUSES,
  confidenceLabel,
  insufficientResult,
  isReportable,
  makeResult,
  partitionObservations,
  provisionalLimitation,
  weakestConfidence,
  withAssumption,
  withLimitation,
} from "./result.js";

export * from "./units.js";
export * from "./geo.js";

export {
  METHOD_REF as BOARDING_ALIGHTING_METHOD,
  analyseBoardingAlighting,
  boardingAlightingExportRows,
} from "./boarding-alighting.js";

export {
  INITIAL_LOAD_BASIS,
  METHOD_REF as PASSENGER_LOAD_METHOD,
  analysePassengerLoad,
  buildRunProfile,
  passengerLoadExportRows,
  runProfileExportRows,
} from "./passenger-load.js";

export {
  CODING_BASIS,
  METHOD_REF as OD_MATRIX_METHOD,
  analyseOriginDestination,
  odMatrixExportRows,
  odMatrixWideExportRows,
} from "./od-matrix.js";

export {
  DISTANCE_SOURCE,
  METHOD_REF as SPEED_DELAY_METHOD,
  analyseSpeedDelay,
  runExportRows,
  speedDelayExportRows,
} from "./speed-delay.js";

export {
  METHOD_REF as TRAFFIC_VOLUME_METHOD,
  analyseTrafficVolume,
  findPeakHour,
  trafficVolumeExportRows,
} from "./traffic-volume.js";

export {
  CATCHMENT_RADII_M,
  METHOD_REF as ACCESSIBILITY_METHOD,
  accessibilityExportRows,
  analyseAccessibility,
  catchmentsToGeoJson,
  walkingPenalty,
} from "./accessibility.js";

export {
  METHOD_REF as ROUTE_PERFORMANCE_METHOD,
  analyseRoutePerformance,
  routePerformanceExportRows,
} from "./route-performance.js";

export {
  COMPARISON_METRICS,
  METHOD_REF as SCENARIO_METHOD,
  buildScenarioMetrics,
  compareScenarios,
  scenarioComparisonExportRows,
} from "./scenario.js";

/**
 * Registry of implemented analyses.
 *
 * `requires` lists what each analysis needs in order to produce a result; the
 * UI uses it to explain why an analysis is unavailable instead of simply
 * disabling a button.
 */
export const METHODS = {
  boarding_alighting: {
    kind: "boarding_alighting",
    methodRef: "boarding_alighting@1.0.0",
    label: "Boarding and alighting analysis",
    summary:
      "Totals and per-stop demand profiles from ride-check and stop-based counts.",
    requires: ["Boarding and alighting observations"],
    documentedIn: "ENGINEERING_METHODOLOGY.md#boarding-and-alighting-analysis",
  },
  passenger_load: {
    kind: "passenger_load",
    methodRef: "passenger_load@1.0.0",
    label: "Passenger load profile",
    summary:
      "On-board occupancy along the route from the continuity recurrence L(i) = L(i-1) + B(i) - A(i).",
    requires: [
      "Boarding and alighting observations",
      "A vehicle run reference on each observation",
      "Stop sequence configured for the route",
    ],
    documentedIn: "ENGINEERING_METHODOLOGY.md#passenger-load-analysis",
  },
  od_matrix: {
    kind: "od_matrix",
    methodRef: "od_matrix@1.0.0",
    label: "Origin-destination analysis",
    summary:
      "Trip matrices coded to stops, zones or place names, with trip characteristics.",
    requires: ["Passenger origin-destination interviews"],
    documentedIn: "ENGINEERING_METHODOLOGY.md#origin-destination-analysis",
  },
  speed_delay: {
    kind: "speed_delay",
    methodRef: "speed_delay@1.0.0",
    label: "Speed and delay analysis",
    summary:
      "Journey times, segment speeds and delay attribution from travel-time runs.",
    requires: ["Speed-delay observations with travel times"],
    documentedIn: "ENGINEERING_METHODOLOGY.md#speed-and-delay-analysis",
  },
  traffic_volume: {
    kind: "traffic_volume",
    methodRef: "traffic_volume@1.0.0",
    label: "Traffic volume analysis",
    summary:
      "Flow rates, hourly profiles, peak hour with PHF, composition and directional split.",
    requires: ["Traffic count observations with interval lengths"],
    documentedIn: "ENGINEERING_METHODOLOGY.md#traffic-volume-analysis",
  },
  accessibility: {
    kind: "accessibility",
    methodRef: "accessibility@1.0.0",
    label: "Accessibility analysis",
    summary:
      "Straight-line stop catchments, stop spacing, corridor comparison and walking penalties.",
    requires: ["Stops with recorded coordinates"],
    documentedIn: "ENGINEERING_METHODOLOGY.md#accessibility-analysis",
  },
  route_performance: {
    kind: "route_performance",
    methodRef: "route_performance@1.0.0",
    label: "Route performance",
    summary:
      "Composite indicator set per route, drawing on demand, load, travel time and access.",
    requires: ["A route with an alignment", "At least one completed analysis"],
    documentedIn: "ENGINEERING_METHODOLOGY.md#route-performance-analysis",
  },
  scenario_comparison: {
    kind: "scenario_comparison",
    methodRef: "scenario_comparison@1.0.0",
    label: "Scenario comparison",
    summary:
      "Side-by-side evaluation of a baseline and alternatives, with explicit trade-offs.",
    requires: ["A baseline scenario", "At least one alternative scenario"],
    documentedIn: "ENGINEERING_METHODOLOGY.md#scenario-evaluation",
  },
};

/** Look up the registry entry for an analysis kind. */
export function methodFor(kind) {
  return METHODS[kind] ?? null;
}
