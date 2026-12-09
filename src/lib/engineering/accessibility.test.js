import { describe as group, expect, it } from "vitest";
import { analyseAccessibility, walkingPenalty } from "./accessibility.js";
import { CONFIDENCE } from "./result.js";
import { haversineM, lineLengthM, snapToLine, pointInPolygon } from "./geo.js";

/** Nyabugogo-area coordinates, roughly to scale for the corridor. */
function stop({
  id,
  lon,
  lat,
  code = null,
  side = null,
  seq = null,
  chainage = null,
  shelter = null,
  stepFree = null,
}) {
  return {
    id,
    code: code ?? id,
    name: `Stop ${id}`,
    corridor_side: side,
    road_name: side === "upper_road_dbl" ? "DBL" : "Lower road",
    has_shelter: shelter,
    is_accessible: stepFree,
    stop_sequence: seq,
    cumulative_distance_m: chainage,
    location: { type: "Point", coordinates: [lon, lat] },
  };
}

group("geo helpers", () => {
  it("computes a known great-circle distance", () => {
    // One degree of latitude is close to 111 km.
    const d = haversineM([30.0586, -1.9394], [30.0586, -2.9394]);
    expect(d).toBeGreaterThan(110_000);
    expect(d).toBeLessThan(112_000);
  });

  it("returns zero for identical points", () => {
    expect(haversineM([30, -2], [30, -2])).toBeCloseTo(0, 6);
  });

  it("refuses to measure between invalid coordinates", () => {
    expect(haversineM([NaN, -2], [30, -2])).toBeNull();
  });

  it("sums a polyline length", () => {
    const length = lineLengthM([
      [30.0, -1.9],
      [30.01, -1.9],
      [30.02, -1.9],
    ]);
    const single = haversineM([30.0, -1.9], [30.01, -1.9]);
    expect(length).toBeCloseTo(single * 2, 1);
  });

  it("snaps a point onto a line and reports its chainage", () => {
    const line = [
      [30.0, -1.9],
      [30.02, -1.9],
    ];
    // A point just north of the line's midpoint.
    const snapped = snapToLine([30.01, -1.8995], line);

    expect(snapped.offsetM).toBeGreaterThan(0);
    expect(snapped.offsetM).toBeLessThan(100);
    // Chainage should land near the halfway mark.
    const total = lineLengthM(line);
    expect(snapped.chainageM).toBeGreaterThan(total * 0.45);
    expect(snapped.chainageM).toBeLessThan(total * 0.55);
  });

  it("tests point containment in a polygon", () => {
    const square = [
      [
        [0, 0],
        [0, 2],
        [2, 2],
        [2, 0],
        [0, 0],
      ],
    ];
    expect(pointInPolygon([1, 1], square)).toBe(true);
    expect(pointInPolygon([3, 1], square)).toBe(false);
  });
});

group("analyseAccessibility", () => {
  const corridorStops = [
    stop({ id: "s1", lon: 30.0586, lat: -1.9394, side: "lower_road", seq: 1, chainage: 0 }),
    stop({ id: "s2", lon: 30.0636, lat: -1.9394, side: "lower_road", seq: 2, chainage: 550 }),
    stop({ id: "s3", lon: 30.0686, lat: -1.9394, side: "lower_road", seq: 3, chainage: 1100 }),
  ];

  it("always states that catchments are straight-line, not walking distances", () => {
    const result = analyseAccessibility({ stops: corridorStops });

    expect(result.data.catchmentBasis).toBe("euclidean");
    expect(result.data.networkDistanceAvailable).toBe(false);
    expect(result.limitations.join(" ")).toMatch(/straight-line/i);
    expect(result.limitations.join(" ")).toMatch(/not pedestrian-network walking distances/i);
  });

  it("is never reported as a measurement, because it approximates walking access", () => {
    const result = analyseAccessibility({ stops: corridorStops });
    expect(result.confidence).not.toBe(CONFIDENCE.MEASURED);
    expect(result.confidence).toBe(CONFIDENCE.ESTIMATED);
  });

  it("marks every catchment feature as Euclidean", () => {
    const result = analyseAccessibility({ stops: corridorStops });
    for (const c of result.data.catchments) {
      expect(c.isEuclidean).toBe(true);
      expect(c.networkDistanceAvailable).toBe(false);
    }
  });

  it("computes the catchment area from the radius", () => {
    const result = analyseAccessibility({ stops: [corridorStops[0]] }, { radiusM: 400 });
    // pi * 400^2 = 502,655 m^2
    expect(result.data.catchments[0].areaM2).toBeCloseTo(Math.PI * 400 ** 2, 0);
  });

  it("shrinks the radius when a circuity factor is supplied", () => {
    const result = analyseAccessibility(
      { stops: [corridorStops[0]] },
      {
        radiusM: 400,
        circuityFactor: 1.3,
        circuitySource: "Local street-pattern survey",
      }
    );

    // 400 m of walking corresponds to about 308 m straight-line at c = 1.3.
    expect(result.data.radiusM).toBeCloseTo(400 / 1.3, 1);
    expect(result.assumptions.circuityFactor.value).toBe(1.3);
    expect(result.assumptions.circuityFactor.source).toMatch(/street-pattern/i);
    expect(result.limitations.join(" ")).toMatch(/approximation of network distance/i);
  });

  it("says when no circuity factor was supplied", () => {
    const result = analyseAccessibility({ stops: [corridorStops[0]] });
    expect(result.data.circuityFactor).toBeNull();
    expect(result.limitations.join(" ")).toMatch(/no circuity factor/i);
  });

  it("measures stop spacing along the route from chainage", () => {
    const result = analyseAccessibility({ stops: corridorStops });
    expect(result.data.stopSpacing.pairs).toHaveLength(2);
    expect(result.data.stopSpacing.meanSpacingM).toBeCloseTo(550, 1);
  });

  it("withholds stop spacing when chainage is missing", () => {
    const noChainage = corridorStops.map((s) => ({ ...s, cumulative_distance_m: null }));
    const result = analyseAccessibility({ stops: noChainage });
    expect(result.data.stopSpacing.stats).toBeNull();
    expect(result.limitations.join(" ")).toMatch(/no measured chainage/i);
  });

  it("counts overlapping catchments so coverage is not double-claimed", () => {
    const result = analyseAccessibility({ stops: corridorStops }, { radiusM: 400 });
    // Stops are ~550 m apart, which is under 2 x 400 m, so they overlap.
    expect(result.data.coverage.overlappingPairs).toBeGreaterThan(0);
    expect(result.limitations.join(" ")).toMatch(/exceeds the actual area served/i);
  });

  it("excludes stops with no coordinates and says how many", () => {
    const result = analyseAccessibility({
      stops: [...corridorStops, { id: "s4", code: "s4", name: "Unlocated", location: null }],
    });
    expect(result.data.coverage.unlocatedStopCount).toBe(1);
    expect(result.limitations.join(" ")).toMatch(/no recorded coordinates/i);
  });

  it("returns insufficient when no stop has a location", () => {
    const result = analyseAccessibility({
      stops: [{ id: "x", code: "x", name: "No location", location: null }],
    });
    expect(result.confidence).toBe(CONFIDENCE.INSUFFICIENT);
  });

  it("compares corridor sides without ranking them", () => {
    const result = analyseAccessibility({
      stops: [
        stop({ id: "l1", lon: 30.0586, lat: -1.9394, side: "lower_road" }),
        stop({ id: "l2", lon: 30.0636, lat: -1.9394, side: "lower_road" }),
        stop({ id: "u1", lon: 30.0586, lat: -1.9370, side: "upper_road_dbl" }),
      ],
    });

    const sides = Object.fromEntries(
      result.data.byCorridorSide.map((c) => [c.corridorSide, c])
    );
    expect(sides.lower_road.stopCount).toBe(2);
    expect(sides.upper_road_dbl.stopCount).toBe(1);
    // Straight-line distance between the two roads, the walking penalty proxy.
    expect(sides.upper_road_dbl.meanDistanceToOtherSideM).toBeGreaterThan(0);
  });

  it("refuses population coverage without a cited population figure", () => {
    const result = analyseAccessibility({
      stops: corridorStops,
      zones: [
        {
          id: "z1",
          code: "Z1",
          name: "Muhima",
          population: 12000,
          population_source: null, // no citation
          centroid: { type: "Point", coordinates: [30.0586, -1.9394] },
        },
      ],
    });

    expect(result.data.population.reportable).toBe(false);
    expect(result.data.population.populationServed).toBeNull();
    expect(result.limitations.join(" ")).toMatch(/no population figure with a recorded source/i);
  });

  it("reports population coverage when the figure is cited", () => {
    const result = analyseAccessibility(
      {
        stops: corridorStops,
        zones: [
          {
            id: "z1",
            code: "Z1",
            name: "Served zone",
            population: 10000,
            population_source: "NISR 2022 Census",
            centroid: { type: "Point", coordinates: [30.0586, -1.9394] },
          },
          {
            id: "z2",
            code: "Z2",
            name: "Distant zone",
            population: 5000,
            population_source: "NISR 2022 Census",
            centroid: { type: "Point", coordinates: [30.2, -1.9394] },
          },
        ],
      },
      { radiusM: 400 }
    );

    const pop = result.data.population;
    expect(pop.reportable).toBe(true);
    expect(pop.populationServed).toBe(10000);
    expect(pop.populationTotal).toBe(15000);
    expect(pop.coverageShare).toBeCloseTo(10000 / 15000, 4);
    // The coarse-centroid caveat must travel with the figure.
    expect(pop.method).toMatch(/centroid/i);
  });

  it("summarises stop facilities and notes unknown provision", () => {
    const result = analyseAccessibility({
      stops: [
        stop({ id: "a", lon: 30.05, lat: -1.93, shelter: true, stepFree: true }),
        stop({ id: "b", lon: 30.06, lat: -1.93, shelter: false, stepFree: false }),
        stop({ id: "c", lon: 30.07, lat: -1.93 }), // unsurveyed
      ],
    });

    expect(result.data.facilities.withShelter).toBe(1);
    expect(result.data.facilities.stepFree).toBe(1);
    expect(result.data.facilities.unknown).toBe(1);
    expect(result.limitations.join(" ")).toMatch(/no recorded shelter/i);
  });
});

group("walkingPenalty", () => {
  const retained = [
    stop({ id: "r1", lon: 30.0586, lat: -1.9394 }),
    stop({ id: "r2", lon: 30.0686, lat: -1.9394 }),
  ];

  it("finds the nearest retained stop for each dropped stop", () => {
    const dropped = [stop({ id: "d1", lon: 30.0596, lat: -1.9394 })];
    const penalty = walkingPenalty(dropped, retained);

    expect(penalty.affectedStops[0].nearestRetainedStopId).toBe("r1");
    expect(penalty.affectedStops[0].additionalWalkM).toBeGreaterThan(0);
    expect(penalty.isEuclidean).toBe(true);
  });

  it("weights the mean additional walk by the passengers affected", () => {
    const dropped = [
      stop({ id: "d1", lon: 30.0591, lat: -1.9394 }), // close, heavy demand
      stop({ id: "d2", lon: 30.0640, lat: -1.9394 }), // far, light demand
    ];
    const demand = { d1: 100, d2: 10 };

    const penalty = walkingPenalty(dropped, retained, demand);

    expect(penalty.totalAffectedBoardings).toBe(110);
    expect(penalty.demandDataAvailable).toBe(true);
    // Weighted mean must sit below the unweighted mean, because the stop with
    // the longer walk carries far fewer passengers.
    expect(penalty.passengerWeightedMeanWalkM).toBeLessThan(penalty.meanAdditionalWalkM);
  });

  it("reports no weighted figure when demand data are absent", () => {
    const penalty = walkingPenalty(
      [stop({ id: "d1", lon: 30.0596, lat: -1.9394 })],
      retained
    );
    expect(penalty.passengerWeightedMeanWalkM).toBeNull();
    expect(penalty.demandDataAvailable).toBe(false);
  });

  it("handles a scenario that serves no stop at all", () => {
    const penalty = walkingPenalty([stop({ id: "d1", lon: 30.05, lat: -1.93 })], []);
    expect(penalty.affectedStops[0].additionalWalkM).toBeNull();
    expect(penalty.affectedStops[0].note).toMatch(/no alternative stop/i);
  });

  it("returns an empty penalty when nothing is dropped", () => {
    const penalty = walkingPenalty([], retained);
    expect(penalty.affectedStops).toHaveLength(0);
    expect(penalty.meanAdditionalWalkM).toBeNull();
  });
});
