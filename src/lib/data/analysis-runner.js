import "server-only";

/**
 * Analysis runner.
 *
 * Bridges the pure calculation modules in `src/lib/engineering/` to the
 * database: it assembles the observation pool, runs the calculation, and —
 * when asked — persists the run with its provenance so the result can be cited
 * and reproduced later.
 *
 * The calculation modules themselves know nothing about Supabase. That
 * separation is what makes them testable, and it means a methodology change
 * is a change to one pure function rather than to a query.
 */

import { createClient } from "../supabase/server.js";
import { getCurrentUser } from "../auth/guards.js";
import {
  getObservations,
  getObservationsWithChainage,
  getRoute,
  getRouteStops,
  getStops,
  getZones,
} from "./queries.js";

import {
  ANALYSIS_READY_STATUSES,
  PROVISIONAL_STATUSES,
  analyseAccessibility,
  analyseBoardingAlighting,
  analyseOriginDestination,
  analysePassengerLoad,
  analyseRoutePerformance,
  analyseSpeedDelay,
  analyseTrafficVolume,
} from "../engineering/index.js";

/**
 * Observation statuses to admit, given whether the caller asked for a
 * provisional view.
 *
 * Analyses default to validated and corrected records only. A project manager
 * mid-fieldwork often needs to see incoming data before review is complete,
 * which `provisional` enables — and the result then carries a limitation
 * saying the figures are provisional, so the distinction survives into any
 * report built from it.
 */
function statusesFor(provisional) {
  return provisional ? PROVISIONAL_STATUSES : ANALYSIS_READY_STATUSES;
}

/**
 * Run an analysis.
 *
 * @param {string} projectId
 * @param {string} kind       analysis_kind value
 * @param {object} options
 * @param {string[]} [options.routeIds]
 * @param {string[]} [options.directions]
 * @param {string[]} [options.periods]
 * @param {string}  [options.dateFrom]
 * @param {string}  [options.dateTo]
 * @param {boolean} [options.provisional]
 * @param {number}  [options.radiusM]            accessibility
 * @param {number}  [options.circuityFactor]     accessibility
 * @param {string}  [options.circuitySource]
 * @param {number}  [options.referenceSpeedKph]  speed-delay
 * @param {string}  [options.referenceSpeedSource]
 * @param {string}  [options.odBasis]            'stop' | 'zone' | 'label'
 * @param {boolean} [options.applyWeights]
 * @returns {Promise<object>} AnalysisResult
 */
export async function runAnalysis(projectId, kind, options = {}) {
  const {
    routeIds = null,
    directions = null,
    periods = null,
    dateFrom = null,
    dateTo = null,
    provisional = false,
  } = options;

  const statuses = statusesFor(provisional);
  const filters = {
    routeIds,
    directions,
    periods,
    dateFrom,
    dateTo,
    statuses,
    provisional,
  };

  const obsFilter = { routeIds, directions, periods, dateFrom, dateTo };

  switch (kind) {
    case "boarding_alighting": {
      const observations = await getObservationsWithChainage(projectId, {
        ...obsFilter,
        surveyType: "boarding_alighting",
      });
      return analyseBoardingAlighting(observations, { statuses, filters });
    }

    case "passenger_load": {
      const observations = await getObservationsWithChainage(projectId, {
        ...obsFilter,
        surveyType: "boarding_alighting",
      });

      // Vehicle capacity comes from the route when exactly one route is in
      // scope. Across several routes with different vehicle types a single
      // capacity would be meaningless, so it is withheld and the analysis
      // reports the absence as a limitation.
      let vehicleCapacity = null;
      if (routeIds?.length === 1) {
        const route = await getRoute(projectId, routeIds[0]);
        vehicleCapacity = route?.vehicle_capacity ?? null;
      }

      return analysePassengerLoad(observations, {
        statuses,
        filters,
        vehicleCapacity,
      });
    }

    case "od_matrix": {
      const observations = await getObservations(projectId, {
        ...obsFilter,
        surveyType: "passenger_od",
      });

      // Resolve display names for the matrix axes.
      const [stops, zones] = await Promise.all([
        getStops(projectId),
        getZones(projectId),
      ]);
      const stopNames = new Map(stops.map((s) => [s.id, s.name]));
      const zoneNames = new Map(zones.map((z) => [z.id, z.name]));

      const enriched = observations.map((o) => ({
        ...o,
        origin_stop_name: stopNames.get(o.payload?.origin_stop_id) ?? null,
        destination_stop_name: stopNames.get(o.payload?.destination_stop_id) ?? null,
        origin_zone_name: zoneNames.get(o.payload?.origin_zone_id) ?? null,
        destination_zone_name: zoneNames.get(o.payload?.destination_zone_id) ?? null,
      }));

      return analyseOriginDestination(enriched, {
        basis: options.odBasis ?? "stop",
        applyWeights: options.applyWeights ?? false,
        statuses,
        filters,
      });
    }

    case "speed_delay": {
      const observations = await getObservations(projectId, {
        ...obsFilter,
        surveyType: "speed_delay",
      });

      // Join segment geometry length so the analysis can fall back to it when
      // no odometer distance was recorded — and label the result estimated.
      const supabase = await createClient();
      const { data: segments } = await supabase
        .from("road_segments")
        .select("id, code, name, length_m")
        .eq("project_id", projectId);

      const segmentById = new Map((segments ?? []).map((s) => [s.id, s]));
      const { data: alignments } = await supabase
        .from("route_alignments")
        .select("id, name")
        .eq("project_id", projectId);
      const alignmentNames = new Map((alignments ?? []).map((a) => [a.id, a.name]));

      const enriched = observations.map((o) => {
        const seg = segmentById.get(o.payload?.segment_id);
        return {
          ...o,
          segment_code: seg?.code ?? null,
          segment_name: seg?.name ?? null,
          segment_length_m: seg?.length_m ?? null,
          alignment_name: alignmentNames.get(o.payload?.alignment_id) ?? null,
        };
      });

      return analyseSpeedDelay(enriched, {
        referenceSpeedKph: options.referenceSpeedKph ?? null,
        referenceSpeedSource: options.referenceSpeedSource ?? null,
        statuses,
        filters,
      });
    }

    case "traffic_volume": {
      const observations = await getObservations(projectId, {
        ...obsFilter,
        surveyType: "traffic_volume",
      });

      const supabase = await createClient();
      const { data: segments } = await supabase
        .from("road_segments")
        .select("id, code, name")
        .eq("project_id", projectId);
      const segmentById = new Map((segments ?? []).map((s) => [s.id, s]));

      const enriched = observations.map((o) => {
        const seg = segmentById.get(o.payload?.segment_id);
        return {
          ...o,
          segment_code: seg?.code ?? null,
          segment_name: seg?.name ?? null,
        };
      });

      return analyseTrafficVolume(enriched, { statuses, filters });
    }

    case "accessibility": {
      const [allStops, zones] = await Promise.all([
        getStops(projectId),
        getZones(projectId),
      ]);

      // Stops still carrying a template placeholder position are excluded.
      // Including them would put a catchment circle around a position nobody
      // has surveyed, and a coverage figure built on that is worse than none.
      const positioned = allStops.filter(
        (s) => s.metadata?.needsPositioning !== true
      );
      const excludedForPosition = allStops.length - positioned.length;

      // Narrow to one route's stops when asked, carrying chainage for spacing.
      let stops = positioned;
      if (routeIds?.length === 1) {
        const routeStops = await getRouteStops(projectId, routeIds[0], {
          direction: directions?.length === 1 ? directions[0] : null,
        });
        const chainage = new Map(
          routeStops.map((rs) => [rs.id, rs])
        );
        stops = positioned
          .filter((s) => chainage.has(s.id))
          .map((s) => ({
            ...s,
            stop_sequence: chainage.get(s.id)?.stopSequence ?? null,
            cumulative_distance_m: chainage.get(s.id)?.cumulativeDistanceM ?? null,
          }));
      }

      const result = analyseAccessibility(
        { stops, zones },
        {
          radiusM: options.radiusM ?? 400,
          circuityFactor: options.circuityFactor ?? null,
          circuitySource: options.circuitySource ?? null,
          filters,
        }
      );

      if (excludedForPosition > 0) {
        result.limitations.unshift(
          `${excludedForPosition} stop(s) are excluded because they still hold a placeholder position from the project template rather than a surveyed location. Position them in Transport Network to include them.`
        );
      }

      return result;
    }

    case "route_performance": {
      if (!routeIds || routeIds.length !== 1) {
        // Composite indicators are per-route by construction: a stop density
        // or commercial speed averaged across routes describes no route.
        const { insufficientResult } = await import("../engineering/result.js");
        return insufficientResult({
          methodRef: "route_performance@1.0.0",
          kind: "route_performance",
          reason:
            "Route performance is reported for one route at a time. Select a single route to see its indicator set.",
          filters,
        });
      }

      const routeId = routeIds[0];
      const [route, routeStops] = await Promise.all([
        getRoute(projectId, routeId),
        getRouteStops(projectId, routeId, {
          direction: directions?.length === 1 ? directions[0] : null,
        }),
      ]);

      const alignment =
        route?.route_alignments?.find((a) => a.is_active) ??
        route?.route_alignments?.[0] ??
        null;

      // Run the contributing analyses, then compose.
      const [demandResult, loadResult, speedResult, accessResult] = await Promise.all([
        runAnalysis(projectId, "boarding_alighting", options),
        runAnalysis(projectId, "passenger_load", options),
        runAnalysis(projectId, "speed_delay", options),
        runAnalysis(projectId, "accessibility", options),
      ]);

      return analyseRoutePerformance(
        {
          route,
          alignment,
          stops: routeStops,
          demandResult,
          loadResult,
          speedResult,
          accessResult,
        },
        { filters }
      );
    }

    default: {
      const { insufficientResult } = await import("../engineering/result.js");
      return insufficientResult({
        methodRef: "unknown@0.0.0",
        kind,
        reason: `No calculation is implemented for "${kind}".`,
        filters,
      });
    }
  }
}

/**
 * Persist an analysis run with its results and source observations.
 *
 * Writing the source observation ids is what makes the traceability claim
 * true in the data: a stored metric can be followed back to the field records
 * behind it, even after further data arrive and the live figure changes.
 */
export async function saveAnalysisRun(projectId, result, { label = null, scenarioId = null } = {}) {
  const supabase = await createClient();
  if (!supabase) return null;

  const user = await getCurrentUser();

  const { data: run, error } = await supabase
    .from("analysis_runs")
    .insert({
      project_id: projectId,
      kind: result.kind,
      scenario_id: scenarioId,
      label,
      parameters: result.filters ?? {},
      assumptions: result.assumptions ?? {},
      method_ref: result.methodRef,
      status: "complete",
      confidence: result.confidence,
      observation_count: result.provenance?.includedCount ?? 0,
      excluded_count: result.provenance?.excludedCount ?? 0,
      limitations: result.limitations ?? [],
      run_by: user?.id ?? null,
      completed_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (error) {
    console.error("[traffix] saveAnalysisRun", error.message);
    return null;
  }

  // Flatten the result into metric rows.
  const rows = flattenResultToRows(result, projectId, run.id, scenarioId);
  if (rows.length > 0) {
    // Chunked: a corridor-wide load profile can produce several thousand rows,
    // and a single oversized insert is rejected.
    for (let i = 0; i < rows.length; i += 500) {
      const { error: rowError } = await supabase
        .from("analysis_results")
        .insert(rows.slice(i, i + 500));
      if (rowError) {
        console.error("[traffix] analysis_results insert", rowError.message);
        break;
      }
    }
  }

  // Source observations, for traceability.
  const observationIds = result.provenance?.observationIds ?? [];
  if (observationIds.length > 0) {
    const sourceRows = observationIds.map((id) => ({
      run_id: run.id,
      observation_id: id,
    }));
    for (let i = 0; i < sourceRows.length; i += 500) {
      await supabase.from("result_sources").insert(sourceRows.slice(i, i + 500));
    }
  }

  return run.id;
}

/**
 * Convert a result payload into `analysis_results` rows.
 *
 * Only the headline, citable metrics are stored. The full result object is
 * recomputed on demand rather than serialised wholesale, because a stored blob
 * would be opaque to a query and would drift from the method that produced it.
 */
function flattenResultToRows(result, projectId, runId, scenarioId) {
  const rows = [];
  const base = {
    run_id: runId,
    project_id: projectId,
    scenario_id: scenarioId,
    confidence: result.confidence,
  };

  const data = result.data;
  if (!data) return rows;

  if (result.kind === "boarding_alighting") {
    rows.push(
      metric(base, "total_boardings", data.totals.boardings, "passengers"),
      metric(base, "total_alightings", data.totals.alightings, "passengers"),
      metric(base, "stops_observed", data.totals.stopCount, "stops"),
      metric(base, "runs_observed", data.totals.runCount, "runs")
    );
    for (const stop of data.byStop ?? []) {
      rows.push({
        ...base,
        stop_id: stop.stopId,
        sequence: stop.stopSequence,
        metric_code: "boardings_at_stop",
        metric_value: stop.boardings,
        metric_unit: "passengers",
        sample_size: stop.observationCount,
        detail: {
          alightings: stop.alightings,
          netFlow: stop.netFlow,
          runCount: stop.runCount,
          stopCode: stop.stopCode,
          stopName: stop.stopName,
        },
      });
    }
  }

  if (result.kind === "passenger_load") {
    rows.push(
      metric(base, "peak_load", data.peak.observedPeakLoad, "passengers", {
        isLowerBound: data.peak.isLowerBound,
        peakStop: data.peak.peakStop,
      }),
      metric(base, "runs_analysed", data.runCount, "runs"),
      metric(base, "passenger_km", data.passengerKm?.total, "passenger-km")
    );
    for (const point of data.aggregateProfile ?? []) {
      rows.push({
        ...base,
        stop_id: point.stopId,
        sequence: point.stopSequence,
        metric_code: "load_after_stop",
        metric_value: point.meanLoad,
        metric_unit: "passengers",
        sample_size: point.runCount,
        detail: {
          maxLoad: point.maxLoad,
          loadFactor: point.loadFactor,
          stopCode: point.stopCode,
          stopName: point.stopName,
        },
      });
    }
  }

  if (result.kind === "od_matrix") {
    rows.push(
      metric(base, "total_trips", data.totals.trips, data.weighted ? "estimated trips" : "interviews"),
      metric(base, "interviews", data.totals.interviews, "interviews"),
      metric(base, "uncoded_interviews", data.totals.uncoded, "interviews")
    );
    for (const cell of data.cells ?? []) {
      rows.push({
        ...base,
        metric_code: "od_cell",
        metric_value: cell.trips,
        metric_unit: data.weighted ? "estimated trips" : "interviews",
        sample_size: cell.interviews,
        detail: {
          origin: cell.originLabel,
          destination: cell.destinationLabel,
          originKey: cell.originKey,
          destinationKey: cell.destinationKey,
          share: cell.share,
        },
      });
    }
  }

  if (result.kind === "speed_delay") {
    rows.push(
      metric(base, "mean_journey_time", data.totals.meanJourneyTimeS, "s"),
      metric(base, "p85_journey_time", data.totals.p85JourneyTimeS, "s"),
      metric(base, "mean_journey_speed", data.totals.meanJourneySpeedKph, "km/h"),
      metric(base, "total_observed_delay", data.totals.totalObservedDelayS, "s"),
      metric(base, "runs_observed", data.totals.runCount, "runs")
    );
    for (const seg of data.bySegment ?? []) {
      rows.push({
        ...base,
        segment_id: seg.segmentId,
        sequence: seg.segmentSequence,
        direction: seg.direction,
        metric_code: "segment_mean_travel_time",
        metric_value: seg.meanTravelTimeS,
        metric_unit: "s",
        sample_size: seg.runCount,
        detail: {
          segmentName: seg.segmentName,
          meanJourneySpeedKph: seg.meanJourneySpeedKph,
          meanObservedDelayS: seg.meanObservedDelayS,
          reliabilityCv: seg.reliabilityCv,
        },
      });
    }
  }

  if (result.kind === "traffic_volume") {
    rows.push(
      metric(base, "total_vehicles", data.totals.totalVehicles, "vehicles"),
      metric(base, "mean_hourly_flow", data.totals.meanHourlyFlow, "veh/h"),
      metric(base, "peak_hour_volume", data.peakHour?.volume, "vehicles", {
        startTime: data.peakHour?.startTime,
        peakHourFactor: data.peakHour?.peakHourFactor,
      }),
      metric(base, "peak_hour_factor", data.peakHour?.peakHourFactor, "ratio")
    );
    for (const cls of data.composition ?? []) {
      rows.push({
        ...base,
        metric_code: "class_count",
        metric_value: cls.count,
        metric_unit: "vehicles",
        detail: { vehicleClass: cls.vehicleClass, share: cls.share },
      });
    }
  }

  if (result.kind === "accessibility") {
    rows.push(
      metric(base, "catchment_radius", data.radiusM, "m", {
        basis: "euclidean",
        networkDistanceAvailable: false,
      }),
      metric(base, "stops_with_catchment", data.coverage.stopCount, "stops"),
      metric(base, "mean_stop_spacing", data.stopSpacing.meanSpacingM, "m"),
      metric(
        base,
        "population_within_catchment",
        data.population.reportable ? data.population.populationServed : null,
        "people",
        { method: data.population.method }
      )
    );
  }

  if (result.kind === "route_performance") {
    for (const [key, ind] of Object.entries(data.indicators ?? {})) {
      if (!ind.available) continue;
      rows.push({
        ...base,
        route_id: data.route.routeId,
        metric_code: snake(key),
        metric_value: typeof ind.value === "number" ? ind.value : null,
        metric_unit: ind.unit,
        detail: { basis: ind.basis },
      });
    }
  }

  // Drop metrics with no value: storing a null teaches nothing, and the
  // absence is already explained by the run's limitations.
  return rows.filter((r) => r.metric_value !== null && r.metric_value !== undefined);
}

function metric(base, code, value, unit, detail = {}) {
  return {
    ...base,
    metric_code: code,
    metric_value: typeof value === "number" ? value : null,
    metric_unit: unit,
    detail,
  };
}

function snake(camel) {
  return camel.replace(/([A-Z])/g, (m) => `_${m.toLowerCase()}`);
}
