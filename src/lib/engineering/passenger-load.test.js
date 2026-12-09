import { describe as group, expect, it } from "vitest";
import {
  INITIAL_LOAD_BASIS,
  analysePassengerLoad,
  buildRunProfile,
} from "./passenger-load.js";
import { CONFIDENCE } from "./result.js";

/**
 * Fixture builder. Produces a boarding/alighting row in the joined shape the
 * analysis receives from Supabase.
 */
function row({
  seq,
  b,
  a,
  run = "RUN-1",
  direction = "outbound",
  status = "validated",
  arrivingLoad = null,
  observedLoad = null,
  chainage = null,
  stopCode = null,
  id = null,
}) {
  return {
    id: id ?? `obs-${run}-${seq}`,
    observation_id: id ?? `obs-${run}-${seq}`,
    status,
    period: "am_peak",
    observed_date: "2026-03-04",
    route_id: "route-102",
    route_number: "102",
    stop_id: `stop-${seq}`,
    stop_code: stopCode ?? `S${seq}`,
    stop_name: `Stop ${seq}`,
    cumulative_distance_m: chainage,
    payload: {
      route_id: "route-102",
      stop_id: `stop-${seq}`,
      stop_sequence: seq,
      direction,
      boardings: b,
      alightings: a,
      arriving_load: arrivingLoad,
      observed_load: observedLoad,
      run_ref: run,
    },
  };
}

group("buildRunProfile — the L(i) recurrence", () => {
  it("applies L(i) = L(i-1) + B(i) - A(i) from a terminus start", () => {
    // A textbook ride check beginning at the terminus.
    //  seq 1: +10 -0  -> 10
    //  seq 2: +5  -2  -> 13
    //  seq 3: +0  -6  -> 7
    //  seq 4: +2  -9  -> 0
    const rows = [
      row({ seq: 1, b: 10, a: 0 }),
      row({ seq: 2, b: 5, a: 2 }),
      row({ seq: 3, b: 0, a: 6 }),
      row({ seq: 4, b: 2, a: 9 }),
    ].map((r) => normalise(r));

    const profile = buildRunProfile(rows);

    expect(profile.points.map((p) => p.load)).toEqual([10, 13, 7, 0]);
    expect(profile.initialLoad).toBe(0);
    expect(profile.initialLoadBasis).toBe(INITIAL_LOAD_BASIS.TERMINUS);
    expect(profile.isRelative).toBe(false);
    expect(profile.peakLoad).toBe(13);
    expect(profile.peakStop.stopSequence).toBe(2);
    expect(profile.totalBoardings).toBe(17);
    expect(profile.totalAlightings).toBe(17);
  });

  it("uses a recorded arriving load as L(0) instead of assuming zero", () => {
    // The vehicle arrived at the first observed stop already carrying 8.
    const rows = [
      row({ seq: 3, b: 4, a: 1, arrivingLoad: 8 }),
      row({ seq: 4, b: 2, a: 5 }),
    ].map(normalise);

    const profile = buildRunProfile(rows);

    // 8 + 4 - 1 = 11 ; 11 + 2 - 5 = 8
    expect(profile.points.map((p) => p.load)).toEqual([11, 8]);
    expect(profile.initialLoad).toBe(8);
    expect(profile.initialLoadBasis).toBe(INITIAL_LOAD_BASIS.OBSERVED);
    expect(profile.isRelative).toBe(false);
    expect(profile.peakLoad).toBe(11);
  });

  it("does NOT assume an empty vehicle for a mid-route start", () => {
    // This is the central product rule: starting at sequence 5 with no
    // arriving load means L(0) is unknown, so the profile is relative.
    const rows = [
      row({ seq: 5, b: 6, a: 2 }),
      row({ seq: 6, b: 1, a: 4 }),
    ].map(normalise);

    const profile = buildRunProfile(rows);

    expect(profile.initialLoadBasis).toBe(INITIAL_LOAD_BASIS.UNKNOWN);
    expect(profile.isRelative).toBe(true);
    expect(profile.issues.join(" ")).toMatch(/RELATIVE/i);
    expect(profile.issues.join(" ")).toMatch(/lower bound/i);
  });

  it("retains a negative load rather than clipping it to zero", () => {
    // 10 alight from a vehicle that only loaded 3: physically impossible, and
    // the inconsistency must stay visible rather than being hidden by a clamp.
    const rows = [
      row({ seq: 1, b: 3, a: 0 }),
      row({ seq: 2, b: 0, a: 10 }),
    ].map(normalise);

    const profile = buildRunProfile(rows);

    expect(profile.points[1].load).toBe(-7);
    expect(profile.hasNegativeLoad).toBe(true);
    expect(profile.issues.join(" ")).toMatch(/below zero/i);
  });

  it("reports the discrepancy against a directly observed load", () => {
    const rows = [
      row({ seq: 1, b: 10, a: 0, observedLoad: 10 }),
      row({ seq: 2, b: 5, a: 0, observedLoad: 21 }), // computed 15, observed 21
    ].map(normalise);

    const profile = buildRunProfile(rows);

    expect(profile.points[0].loadDiscrepancy).toBe(0);
    expect(profile.points[1].loadDiscrepancy).toBe(6);
    expect(profile.issues.join(" ")).toMatch(/missed/i);
  });

  it("orders stops by sequence regardless of input order", () => {
    const rows = [
      row({ seq: 3, b: 0, a: 6 }),
      row({ seq: 1, b: 10, a: 0 }),
      row({ seq: 2, b: 5, a: 2 }),
    ].map(normalise);

    const profile = buildRunProfile(rows);
    expect(profile.points.map((p) => p.stopSequence)).toEqual([1, 2, 3]);
    expect(profile.points.map((p) => p.load)).toEqual([10, 13, 7]);
  });

  it("sets aside stop events with no sequence", () => {
    const withoutSeq = normalise(row({ seq: 2, b: 4, a: 1 }));
    withoutSeq.stopSequence = null;

    const profile = buildRunProfile([
      normalise(row({ seq: 1, b: 10, a: 0 })),
      withoutSeq,
    ]);

    expect(profile.points).toHaveLength(1);
    expect(profile.issues.join(" ")).toMatch(/no stop sequence/i);
  });

  it("computes load factors only when capacity is known", () => {
    const rows = [row({ seq: 1, b: 15, a: 0 })].map(normalise);

    const withCapacity = buildRunProfile(rows, { vehicleCapacity: 30 });
    expect(withCapacity.points[0].loadFactor).toBeCloseTo(0.5, 6);
    expect(withCapacity.points[0].isOverCapacity).toBe(false);

    const withoutCapacity = buildRunProfile(rows);
    expect(withoutCapacity.points[0].loadFactor).toBeNull();
    expect(withoutCapacity.points[0].isOverCapacity).toBeNull();
  });

  it("flags an over-capacity section", () => {
    const rows = [row({ seq: 1, b: 40, a: 0 })].map(normalise);
    const profile = buildRunProfile(rows, { vehicleCapacity: 30 });
    expect(profile.points[0].isOverCapacity).toBe(true);
    expect(profile.points[0].loadFactor).toBeCloseTo(1.333, 3);
  });

  it("computes passenger-kilometres when chainage is available", () => {
    // Load 10 over the 2 km to the next stop, then load 4 over the next 1 km.
    const rows = [
      row({ seq: 1, b: 10, a: 0, chainage: 0 }),
      row({ seq: 2, b: 0, a: 6, chainage: 2000 }),
      row({ seq: 3, b: 0, a: 4, chainage: 3000 }),
    ].map(normalise);

    const profile = buildRunProfile(rows);
    // 10 pax * 2 km + 4 pax * 1 km = 24 passenger-km
    expect(profile.passengerKm).toBeCloseTo(24, 6);
  });

  it("withholds passenger-kilometres when chainage is incomplete", () => {
    const rows = [
      row({ seq: 1, b: 10, a: 0, chainage: 0 }),
      row({ seq: 2, b: 0, a: 6, chainage: null }),
    ].map(normalise);

    expect(buildRunProfile(rows).passengerKm).toBeNull();
  });
});

group("analysePassengerLoad", () => {
  it("returns insufficient when no observations are supplied", () => {
    const result = analysePassengerLoad([]);
    expect(result.confidence).toBe(CONFIDENCE.INSUFFICIENT);
    expect(result.data).toBeNull();
    expect(result.methodRef).toBe("passenger_load@1.0.0");
  });

  it("excludes unreviewed observations by default", () => {
    const result = analysePassengerLoad([
      row({ seq: 1, b: 10, a: 0, status: "raw" }),
      row({ seq: 2, b: 5, a: 2, status: "raw" }),
    ]);
    // Both rows are raw, so the admitted pool is empty.
    expect(result.confidence).toBe(CONFIDENCE.INSUFFICIENT);
    expect(result.provenance.excludedCount).toBe(2);
    expect(result.provenance.excludedReasons["status:raw"]).toBe(2);
  });

  it("admits raw observations when asked, and says the figures are provisional", () => {
    const result = analysePassengerLoad(
      [row({ seq: 1, b: 10, a: 0, status: "raw" }), row({ seq: 2, b: 5, a: 2, status: "raw" })],
      { statuses: ["validated", "corrected", "raw", "flagged"] }
    );
    expect(result.confidence).toBe(CONFIDENCE.PARTIAL);
    expect(result.limitations.join(" ")).toMatch(/provisional/i);
  });

  it("refuses to build a profile without a run reference", () => {
    const noRun = [row({ seq: 1, b: 10, a: 0 }), row({ seq: 2, b: 5, a: 2 })].map((r) => {
      r.payload.run_ref = null;
      return r;
    });

    const result = analysePassengerLoad(noRun);
    expect(result.confidence).toBe(CONFIDENCE.INSUFFICIENT);
    expect(result.limitations.join(" ")).toMatch(/run reference/i);
  });

  it("keeps separate vehicle runs as separate profiles", () => {
    const result = analysePassengerLoad([
      row({ seq: 1, b: 10, a: 0, run: "RUN-A" }),
      row({ seq: 2, b: 2, a: 3, run: "RUN-A" }),
      row({ seq: 1, b: 20, a: 0, run: "RUN-B" }),
      row({ seq: 2, b: 1, a: 8, run: "RUN-B" }),
    ]);

    expect(result.data.runCount).toBe(2);
    const byRef = Object.fromEntries(result.data.runs.map((r) => [r.runRef, r]));
    expect(byRef["RUN-A"].peakLoad).toBe(10);
    expect(byRef["RUN-B"].peakLoad).toBe(20);
  });

  it("averages only absolute runs into the aggregate profile", () => {
    const result = analysePassengerLoad([
      // Absolute run from the terminus.
      row({ seq: 1, b: 10, a: 0, run: "RUN-A" }),
      row({ seq: 2, b: 0, a: 4, run: "RUN-A" }),
      // Relative run: starts mid-route with no arriving load.
      row({ seq: 5, b: 7, a: 1, run: "RUN-B" }),
    ]);

    expect(result.data.absoluteRunCount).toBe(1);
    expect(result.data.relativeRunCount).toBe(1);
    // The aggregate contains only RUN-A's two sequences.
    expect(result.data.aggregateProfile.map((p) => p.stopSequence)).toEqual([1, 2]);
    expect(result.confidence).toBe(CONFIDENCE.ESTIMATED);
    expect(result.limitations.join(" ")).toMatch(/relative to the start of observation/i);
  });

  it("records the terminus inference as an explicit assumption", () => {
    const result = analysePassengerLoad([
      row({ seq: 1, b: 10, a: 0 }),
      row({ seq: 2, b: 0, a: 10 }),
    ]);

    expect(result.assumptions.initialLoadAtTerminus).toBeDefined();
    expect(result.assumptions.initialLoadAtTerminus.value).toBe(0);
    expect(result.assumptions.initialLoadAtTerminus.source).toMatch(/terminus/i);
    expect(result.confidence).toBe(CONFIDENCE.MEASURED);
  });

  it("reports the peak as a lower bound when every run is relative", () => {
    const result = analysePassengerLoad([
      row({ seq: 4, b: 9, a: 0, run: "RUN-A" }),
      row({ seq: 5, b: 3, a: 2, run: "RUN-A" }),
    ]);

    expect(result.data.peak.observedPeakLoad).toBeNull();
    expect(result.data.peak.isLowerBound).toBe(true);
    expect(result.data.peak.lowerBoundPeakLoad).toBe(10);
  });

  it("notes the absence of vehicle capacity instead of inventing one", () => {
    const result = analysePassengerLoad([row({ seq: 1, b: 10, a: 0 })]);
    expect(result.limitations.join(" ")).toMatch(/no vehicle capacity/i);
    expect(result.data.peak.loadFactorAtPeak).toBeNull();
  });

  it("reports the load factor at peak when capacity is supplied", () => {
    const result = analysePassengerLoad(
      [row({ seq: 1, b: 24, a: 0 }), row({ seq: 2, b: 0, a: 24 })],
      { vehicleCapacity: 30 }
    );
    expect(result.data.peak.observedPeakLoad).toBe(24);
    expect(result.data.peak.loadFactorAtPeak).toBeCloseTo(0.8, 6);
    expect(result.assumptions.vehicleCapacity.value).toBe(30);
  });

  it("carries provenance of the observations it used", () => {
    const result = analysePassengerLoad([
      row({ seq: 1, b: 10, a: 0, id: "o1" }),
      row({ seq: 2, b: 0, a: 10, id: "o2" }),
    ]);
    expect(result.provenance.includedCount).toBe(2);
    expect(result.provenance.observationIds).toEqual(["o1", "o2"]);
  });
});

/** Mirror the module's internal normalisation for direct buildRunProfile tests. */
function normalise(r) {
  const p = r.payload;
  return {
    observationId: r.observation_id,
    status: r.status,
    routeId: p.route_id,
    routeNumber: r.route_number,
    stopId: p.stop_id,
    stopCode: r.stop_code,
    stopName: r.stop_name,
    stopSequence: p.stop_sequence,
    direction: p.direction,
    period: r.period,
    observedDate: r.observed_date,
    boardings: p.boardings,
    alightings: p.alightings,
    observedLoad: p.observed_load ?? null,
    arrivingLoad: p.arriving_load ?? null,
    runRef: p.run_ref,
    vehicleRef: p.vehicle_ref ?? null,
    cumulativeDistanceM: r.cumulative_distance_m ?? null,
  };
}
