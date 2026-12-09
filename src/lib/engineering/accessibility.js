/**
 * Accessibility analysis.
 *
 * METHOD
 * ------
 * Accessibility is assessed through stop catchments: the area within a stated
 * walking distance of a stop. Traffix computes straight-line (Euclidean)
 * catchments and is explicit that this is what they are.
 *
 * EUCLIDEAN vs NETWORK DISTANCE — why this distinction is kept visible
 * --------------------------------------------------------------------
 * A 400 m straight-line radius is not a 400 m walk. Real walking routes follow
 * streets and paths, so the area genuinely reachable on foot within 400 m is
 * typically 50–75% of the circle's area, and far less where a river, a railway,
 * a wall or a steep bank intervenes.
 *
 * On the Kanogo–Nyabugogo corridor this matters directly: the upper road (DBL)
 * and the lower road may be a short straight-line distance apart while the
 * actual walk between them involves a substantial climb or a long detour to a
 * crossing point. A Euclidean catchment would show the two roads serving
 * almost the same area, which would be wrong.
 *
 * Traffix therefore:
 *   - labels every catchment as a straight-line radius, in the UI and exports;
 *   - reports a `networkDistanceAvailable: false` flag on every result;
 *   - never describes a Euclidean catchment as a walking isochrone;
 *   - applies a circuity factor ONLY when the caller supplies one, recording
 *     it as a stated assumption.
 *
 * Pedestrian-network routing requires a routable footway network, which this
 * deployment does not have. That is a stated limitation, not a silent gap.
 *
 * CIRCUITY FACTOR
 * ---------------
 * Where the caller supplies a circuity factor c (> 1), the straight-line
 * radius for a target walking distance d is approximated as:
 *
 *     r_euclidean = d / c
 *
 * A factor of 1.3 means walking routes are typically 30% longer than the
 * direct line. The value is a local empirical parameter; Traffix holds no
 * default for it because it varies with street pattern and terrain.
 *
 * POPULATION COVERAGE
 * -------------------
 * Population within a catchment is reported only for zones that carry both a
 * population figure and a citation for it. Zones without a source are excluded
 * and counted, so a partial coverage figure is never presented as complete.
 *
 * INPUTS   stops with point geometry; optional zones with population
 * OUTPUTS  catchment polygons, stop spacing, coverage, corridor comparison
 * UNITS    metres, m², people
 */

import { describe, isFiniteNumber, mean, round, sum } from "./units.js";
import {
  CONFIDENCE,
  insufficientResult,
  makeResult,
  weakestConfidence,
} from "./result.js";
import { circlePolygon, haversineM, pointCoords } from "./geo.js";

export const METHOD_REF = "accessibility@1.0.0";

/**
 * Walking-distance thresholds offered in the UI, in metres.
 *
 * These are presented as selectable options rather than as platform defaults
 * with implied authority. 400 m and 800 m are the distances most commonly used
 * in transit planning practice as proxies for roughly 5 and 10 minutes' walk,
 * but the appropriate threshold for a given study is a decision for the
 * engineer, not the software.
 */
export const CATCHMENT_RADII_M = [200, 300, 400, 500, 800, 1000];

function normaliseStop(stop) {
  const coords = pointCoords(stop.location ?? stop.location_geojson ?? stop.geometry);
  return {
    stopId: stop.id ?? stop.stop_id ?? null,
    code: stop.code ?? stop.stop_code ?? null,
    name: stop.name ?? stop.stop_name ?? null,
    kind: stop.kind ?? null,
    roadName: stop.road_name ?? null,
    corridorSide: stop.corridor_side ?? null,
    zoneId: stop.zone_id ?? null,
    hasShelter: stop.has_shelter ?? null,
    isAccessible: stop.is_accessible ?? null,
    coords,
    // Route membership, when the caller joined it.
    routeIds: stop.route_ids ?? [],
    stopSequence: stop.stop_sequence ?? null,
    cumulativeDistanceM: toFiniteOrNull(stop.cumulative_distance_m),
  };
}

function toFiniteOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Accessibility analysis.
 *
 * @param {object}   input
 * @param {object[]} input.stops     stops with point geometry
 * @param {object[]} [input.zones]   zones, optionally with population
 * @param {object}   options
 * @param {number}  [options.radiusM]          catchment radius, metres
 * @param {number}  [options.circuityFactor]   walking-route circuity (> 1). No default.
 * @param {string}  [options.circuitySource]   attribution for the above
 * @param {object}  [options.filters]
 */
export function analyseAccessibility({ stops = [], zones = [] } = {}, options = {}) {
  const {
    radiusM = 400,
    circuityFactor = null,
    circuitySource = null,
    filters = {},
  } = options;

  const normalised = stops.map(normaliseStop);
  const located = normalised.filter((s) => s.coords !== null);
  const unlocated = normalised.length - located.length;

  if (located.length === 0) {
    return insufficientResult({
      methodRef: METHOD_REF,
      kind: "accessibility",
      reason:
        "No stop in the selection has a recorded location, so no catchment or coverage analysis is possible.",
      filters: { ...filters, radiusM },
    });
  }

  const limitations = [];
  const assumptions = {};

  if (unlocated > 0) {
    limitations.push(
      `${unlocated} stop(s) have no recorded coordinates and are excluded from the accessibility analysis.`
    );
  }

  /* --- The Euclidean caveat, always stated ------------------------------- */
  limitations.push(
    `Catchments are straight-line (as-the-crow-flies) radii of ${radiusM} m, not pedestrian-network walking distances. The area genuinely reachable on foot is smaller, and substantially smaller where terrain, watercourses, walls or the absence of a crossing force a detour. No routable footway network is available for this study area, so network-distance catchments cannot be computed.`
  );

  /* --- Effective radius, if circuity was supplied ------------------------ */
  let effectiveRadiusM = radiusM;
  if (isFiniteNumber(circuityFactor) && circuityFactor > 1) {
    // A target walking distance of `radiusM` along the street network
    // corresponds to a shorter straight-line radius.
    effectiveRadiusM = radiusM / circuityFactor;
    assumptions.circuityFactor = {
      value: circuityFactor,
      unit: "ratio",
      source:
        circuitySource ??
        "Supplied by the analyst; no source recorded. State the basis for this factor before using the coverage figures in a report.",
    };
    limitations.push(
      `A circuity factor of ${circuityFactor} has been applied: the ${radiusM} m walking distance is represented by a straight-line radius of ${round(effectiveRadiusM, 0)} m. This is an approximation of network distance, not a measurement of it.`
    );
  } else {
    limitations.push(
      "No circuity factor was supplied, so the catchment radius is the raw straight-line distance. Actual walking distances to these stops will be longer than the radius shown."
    );
  }

  /* --- Catchments --------------------------------------------------------- */
  const catchments = located.map((s) => ({
    stopId: s.stopId,
    code: s.code,
    name: s.name,
    corridorSide: s.corridorSide,
    roadName: s.roadName,
    centre: s.coords,
    radiusM: round(effectiveRadiusM, 1),
    requestedWalkingDistanceM: radiusM,
    // Area of the circle. Reported as the catchment's geometric area, with the
    // Euclidean caveat attached above.
    areaM2: round(Math.PI * effectiveRadiusM ** 2, 0),
    geometry: circlePolygon(s.coords, effectiveRadiusM),
    isEuclidean: true,
    networkDistanceAvailable: false,
  }));

  /* --- Stop spacing ------------------------------------------------------- */
  // Spacing is measured along the route where chainage exists, because the
  // straight-line gap between consecutive stops understates the distance a
  // vehicle travels between them.
  const sequenced = located
    .filter((s) => s.stopSequence !== null && s.cumulativeDistanceM !== null)
    .sort((a, b) => a.stopSequence - b.stopSequence);

  const spacings = [];
  for (let i = 0; i < sequenced.length - 1; i += 1) {
    const from = sequenced[i];
    const to = sequenced[i + 1];
    const alongRouteM = to.cumulativeDistanceM - from.cumulativeDistanceM;
    const straightLineM = haversineM(from.coords, to.coords);
    spacings.push({
      fromStopId: from.stopId,
      fromName: from.name,
      toStopId: to.stopId,
      toName: to.name,
      alongRouteM: round(alongRouteM, 1),
      straightLineM: round(straightLineM, 1),
    });
  }

  let spacingStats = null;
  if (spacings.length > 0) {
    spacingStats = describe(spacings.map((s) => s.alongRouteM));
  } else {
    limitations.push(
      "Stop spacing along the route is not reported because the stops have no measured chainage. Draw or import the route alignment and run the chainage calculation in Transport Network to enable it."
    );
  }

  /* --- Catchment overlap -------------------------------------------------- */
  // Stops closer together than twice the radius have overlapping catchments,
  // so the union area is less than the sum of the individual areas. Counting
  // the overlaps prevents double-counted coverage claims.
  let overlappingPairs = 0;
  for (let i = 0; i < located.length; i += 1) {
    for (let j = i + 1; j < located.length; j += 1) {
      const d = haversineM(located[i].coords, located[j].coords);
      if (d !== null && d < 2 * effectiveRadiusM) overlappingPairs += 1;
    }
  }

  if (overlappingPairs > 0) {
    limitations.push(
      `${overlappingPairs} pair(s) of stops have overlapping catchments. The sum of individual catchment areas therefore exceeds the actual area served; use the served-area figure rather than the sum when describing coverage.`
    );
  }

  /* --- Population coverage ------------------------------------------------ */
  const population = analysePopulationCoverage(located, zones, effectiveRadiusM);
  if (population.zonesWithoutPopulation > 0) {
    limitations.push(
      `${population.zonesWithoutPopulation} zone(s) have no population figure with a recorded source, so they are excluded from the population coverage calculation. Population coverage is reported only for zones with a cited figure.`
    );
  }
  if (!population.reportable) {
    limitations.push(
      "Population coverage is not reported: no analysis zone in this project carries a population figure together with a source citation. Add zone populations with their source in Transport Network to enable this analysis."
    );
  }

  /* --- Corridor comparison ------------------------------------------------ */
  // Groups stops by `corridor_side`, which is how the lower-road vs upper-road
  // (DBL) comparison is expressed in the data.
  const byCorridorSide = compareCorridorSides(located, effectiveRadiusM);

  if (byCorridorSide.length > 1) {
    const gap = byCorridorSide
      .map((c) => `${c.corridorSide}: ${c.stopCount} stop(s)`)
      .join("; ");
    // Not a conclusion — just a statement of what is in the data.
    limitations.push(
      `Corridor comparison is based on the stops assigned to each side (${gap}). Comparing accessibility between alignments requires that stops on both be surveyed to the same standard; verify this before drawing conclusions from the comparison.`
    );
  }

  /* --- Stop facilities ---------------------------------------------------- */
  const withShelter = located.filter((s) => s.hasShelter === true).length;
  const stepFree = located.filter((s) => s.isAccessible === true).length;
  const facilitiesUnknown = located.filter(
    (s) => s.hasShelter === null && s.isAccessible === null
  ).length;

  if (facilitiesUnknown > 0) {
    limitations.push(
      `${facilitiesUnknown} stop(s) have no recorded shelter or step-free access information. Facility provision figures cover only the stops where a stop observation survey was completed.`
    );
  }

  /* --- Confidence --------------------------------------------------------- */
  // A Euclidean catchment is, by construction, an approximation of walking
  // access. It is never `measured`.
  let confidence = CONFIDENCE.ESTIMATED;
  if (unlocated > 0 || located.length < 3) {
    confidence = weakestConfidence(confidence, CONFIDENCE.PARTIAL);
  }

  const data = {
    radiusM: round(effectiveRadiusM, 1),
    requestedWalkingDistanceM: radiusM,
    circuityFactor: isFiniteNumber(circuityFactor) ? circuityFactor : null,
    catchments,
    // Explicit, machine-readable flag so no consumer can mistake these for
    // network-distance isochrones.
    networkDistanceAvailable: false,
    catchmentBasis: "euclidean",
    stopSpacing: {
      pairs: spacings,
      stats: spacingStats,
      meanSpacingM: spacingStats ? round(spacingStats.mean, 1) : null,
      minSpacingM: spacingStats ? spacingStats.min : null,
      maxSpacingM: spacingStats ? spacingStats.max : null,
    },
    coverage: {
      stopCount: located.length,
      unlocatedStopCount: unlocated,
      overlappingPairs,
      // Sum of circle areas; overstated where catchments overlap, which the
      // limitation above records.
      sumOfCatchmentAreasM2: round(
        sum(catchments.map((c) => c.areaM2)),
        0
      ),
    },
    population,
    byCorridorSide,
    facilities: {
      withShelter,
      stepFree,
      unknown: facilitiesUnknown,
      shelterShare:
        located.length - facilitiesUnknown > 0
          ? round(withShelter / (located.length - facilitiesUnknown), 3)
          : null,
    },
  };

  return makeResult({
    methodRef: METHOD_REF,
    kind: "accessibility",
    data,
    confidence,
    limitations,
    assumptions,
    provenance: {
      includedCount: located.length,
      excludedCount: unlocated,
      excludedReasons: unlocated > 0 ? { "missing:coordinates": unlocated } : {},
    },
    filters: { ...filters, radiusM },
  });
}

/**
 * Population within catchment, by zone centroid containment.
 *
 * This is a coarse method: a zone counts as served when its centroid falls
 * inside a catchment. It is appropriate only where zones are small relative to
 * the catchment radius, and the result says so.
 */
function analysePopulationCoverage(stops, zones, radiusM) {
  const usable = zones.filter(
    (z) =>
      isFiniteNumber(Number(z.population)) &&
      Number(z.population) >= 0 &&
      z.population_source &&
      String(z.population_source).trim() !== ""
  );

  const withoutPopulation = zones.length - usable.length;

  if (usable.length === 0) {
    return {
      reportable: false,
      zonesConsidered: 0,
      zonesWithoutPopulation: withoutPopulation,
      populationServed: null,
      populationTotal: null,
      coverageShare: null,
      method: null,
      servedZones: [],
    };
  }

  const servedZones = [];
  let populationServed = 0;

  for (const zone of usable) {
    const centroid = pointCoords(zone.centroid);
    if (!centroid) continue;

    const nearest = stops.reduce(
      (best, s) => {
        const d = haversineM(centroid, s.coords);
        if (d === null) return best;
        return !best || d < best.distanceM ? { stop: s, distanceM: d } : best;
      },
      null
    );

    const isServed = nearest !== null && nearest.distanceM <= radiusM;
    if (isServed) {
      populationServed += Number(zone.population);
      servedZones.push({
        zoneId: zone.id,
        code: zone.code,
        name: zone.name,
        population: Number(zone.population),
        populationSource: zone.population_source,
        nearestStopId: nearest.stop.stopId,
        nearestStopName: nearest.stop.name,
        distanceM: round(nearest.distanceM, 1),
      });
    }
  }

  const populationTotal = sum(usable.map((z) => Number(z.population)));

  return {
    reportable: true,
    zonesConsidered: usable.length,
    zonesWithoutPopulation: withoutPopulation,
    populationServed,
    populationTotal,
    coverageShare: populationTotal > 0 ? round(populationServed / populationTotal, 4) : null,
    method:
      "A zone counts as served when its centroid lies within the straight-line catchment radius of a stop. This is a coarse approximation and is only appropriate where zones are small relative to the catchment radius.",
    servedZones: servedZones.sort((a, b) => b.population - a.population),
  };
}

/**
 * Compare accessibility between corridor sides (e.g. lower road vs upper road).
 *
 * Reports the metrics for each side without ranking them. Which side serves
 * demand better depends on where passengers actually are, which comes from the
 * demand analysis — not from catchment geometry alone.
 */
function compareCorridorSides(stops, radiusM) {
  const map = new Map();

  for (const s of stops) {
    const key = s.corridorSide ?? "(unassigned)";
    if (!map.has(key)) map.set(key, { corridorSide: key, stops: [] });
    map.get(key).stops.push(s);
  }

  return [...map.values()]
    .map((group) => {
      const n = group.stops.length;

      // Mean distance to the nearest stop on the OTHER side, which is the
      // walking penalty a passenger faces if a route is moved across.
      const otherSideStops = stops.filter(
        (s) => (s.corridorSide ?? "(unassigned)") !== group.corridorSide
      );

      const crossingDistances = group.stops
        .map((s) => {
          const nearest = otherSideStops.reduce((best, o) => {
            const d = haversineM(s.coords, o.coords);
            if (d === null) return best;
            return best === null || d < best ? d : best;
          }, null);
          return nearest;
        })
        .filter(isFiniteNumber);

      return {
        corridorSide: group.corridorSide,
        stopCount: n,
        sumOfCatchmentAreasM2: round(n * Math.PI * radiusM ** 2, 0),
        stopsWithShelter: group.stops.filter((s) => s.hasShelter === true).length,
        stopsStepFree: group.stops.filter((s) => s.isAccessible === true).length,
        // Straight-line distance to the nearest stop on the other side.
        // A walking penalty estimate, subject to the same Euclidean caveat.
        meanDistanceToOtherSideM: crossingDistances.length
          ? round(mean(crossingDistances), 1)
          : null,
        maxDistanceToOtherSideM: crossingDistances.length
          ? round(Math.max(...crossingDistances), 1)
          : null,
        stopCodes: group.stops.map((s) => s.code).filter(Boolean),
      };
    })
    .sort((a, b) => b.stopCount - a.stopCount);
}

/**
 * Walking penalty for a scenario that drops stops.
 *
 * For each dropped stop, finds the nearest stop still served and reports the
 * extra straight-line walking distance. Where a demand figure is supplied per
 * stop, it also reports passenger-weighted additional walking distance, which
 * is what a scenario comparison needs.
 *
 * @param {object[]} droppedStops  stops no longer served (normalised or raw)
 * @param {object[]} retainedStops stops still served
 * @param {object}   [demandByStopId]  { [stopId]: boardings }
 */
export function walkingPenalty(droppedStops, retainedStops, demandByStopId = {}) {
  const dropped = droppedStops.map(normaliseStop).filter((s) => s.coords);
  const retained = retainedStops.map(normaliseStop).filter((s) => s.coords);

  if (dropped.length === 0) {
    return {
      affectedStops: [],
      totalAffectedBoardings: 0,
      meanAdditionalWalkM: null,
      maxAdditionalWalkM: null,
      passengerWeightedMeanWalkM: null,
      demandDataAvailable: Object.keys(demandByStopId).length > 0,
      isEuclidean: true,
    };
  }

  if (retained.length === 0) {
    return {
      affectedStops: dropped.map((s) => ({
        stopId: s.stopId,
        code: s.code,
        name: s.name,
        nearestRetainedStopId: null,
        additionalWalkM: null,
        boardings: demandByStopId[s.stopId] ?? null,
        note: "No alternative stop is served in this scenario.",
      })),
      totalAffectedBoardings: sum(
        dropped.map((s) => demandByStopId[s.stopId]).filter(isFiniteNumber)
      ),
      meanAdditionalWalkM: null,
      maxAdditionalWalkM: null,
      passengerWeightedMeanWalkM: null,
      demandDataAvailable: Object.keys(demandByStopId).length > 0,
      isEuclidean: true,
    };
  }

  const affected = dropped.map((s) => {
    const nearest = retained.reduce(
      (best, r) => {
        const d = haversineM(s.coords, r.coords);
        if (d === null) return best;
        return !best || d < best.distanceM ? { stop: r, distanceM: d } : best;
      },
      null
    );
    const boardings = demandByStopId[s.stopId];
    return {
      stopId: s.stopId,
      code: s.code,
      name: s.name,
      corridorSide: s.corridorSide,
      nearestRetainedStopId: nearest?.stop.stopId ?? null,
      nearestRetainedStopName: nearest?.stop.name ?? null,
      // Straight-line; the real walk is longer.
      additionalWalkM: nearest ? round(nearest.distanceM, 1) : null,
      boardings: isFiniteNumber(boardings) ? boardings : null,
    };
  });

  const walks = affected.map((a) => a.additionalWalkM).filter(isFiniteNumber);
  const weighted = affected.filter(
    (a) => isFiniteNumber(a.additionalWalkM) && isFiniteNumber(a.boardings)
  );
  const weightTotal = sum(weighted.map((a) => a.boardings));

  return {
    affectedStops: affected.sort(
      (a, b) => (b.boardings ?? 0) - (a.boardings ?? 0)
    ),
    totalAffectedBoardings: sum(
      affected.map((a) => a.boardings).filter(isFiniteNumber)
    ),
    meanAdditionalWalkM: walks.length ? round(mean(walks), 1) : null,
    maxAdditionalWalkM: walks.length ? round(Math.max(...walks), 1) : null,
    // Mean additional walk weighted by the passengers who face it — the figure
    // that reflects the aggregate inconvenience rather than the per-stop one.
    passengerWeightedMeanWalkM:
      weightTotal > 0
        ? round(
            sum(weighted.map((a) => a.additionalWalkM * a.boardings)) / weightTotal,
            1
          )
        : null,
    demandDataAvailable: Object.keys(demandByStopId).length > 0,
    isEuclidean: true,
  };
}

/** Export rows for stop catchments. */
export function accessibilityExportRows(result) {
  if (!result?.data?.catchments) return [];
  return result.data.catchments.map((c) => ({
    "Stop code": c.code ?? "",
    "Stop name": c.name ?? "",
    "Corridor side": c.corridorSide ?? "",
    "Road": c.roadName ?? "",
    "Longitude": c.centre?.[0] ?? "",
    "Latitude": c.centre?.[1] ?? "",
    "Catchment radius (m, straight-line)": c.radiusM,
    "Target walking distance (m)": c.requestedWalkingDistanceM,
    "Catchment area (m², straight-line)": c.areaM2,
    "Basis": "Euclidean — not a pedestrian-network walking distance",
  }));
}

/** Build a GeoJSON FeatureCollection of the catchments, for map or export. */
export function catchmentsToGeoJson(result) {
  if (!result?.data?.catchments) return { type: "FeatureCollection", features: [] };
  return {
    type: "FeatureCollection",
    features: result.data.catchments
      .filter((c) => c.geometry)
      .map((c) => ({
        type: "Feature",
        geometry: c.geometry,
        properties: {
          stopId: c.stopId,
          code: c.code,
          name: c.name,
          corridorSide: c.corridorSide,
          radiusM: c.radiusM,
          areaM2: c.areaM2,
          basis: "euclidean",
          note: "Straight-line catchment. Not a pedestrian-network walking area.",
        },
      })),
  };
}
