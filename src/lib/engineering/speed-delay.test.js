import { describe as group, expect, it } from "vitest";
import { analyseSpeedDelay } from "./speed-delay.js";
import { CONFIDENCE } from "./result.js";

function seg({
  seq,
  timeS,
  distM = null,
  distSource = "odometer",
  run = "RUN-1",
  direction = "outbound",
  status = "validated",
  stoppedS = null,
  signalS = null,
  congestionS = null,
  segmentLengthM = null,
  alignmentId = "align-lower",
  alignmentName = "Lower road",
  period = "am_peak",
}) {
  return {
    id: `obs-${run}-${seq}`,
    observation_id: `obs-${run}-${seq}`,
    status,
    period,
    observed_date: "2026-03-04",
    route_id: "route-102",
    route_number: "102",
    alignment_id: alignmentId,
    alignment_name: alignmentName,
    segment_id: `seg-${seq}`,
    segment_code: `SEG-${seq}`,
    segment_name: `Segment ${seq}`,
    segment_length_m: segmentLengthM,
    direction,
    payload: {
      route_id: "route-102",
      alignment_id: alignmentId,
      segment_id: `seg-${seq}`,
      direction,
      run_ref: run,
      segment_sequence: seq,
      travel_time_s: timeS,
      distance_m: distM,
      distance_source: distM === null ? null : distSource,
      stopped_time_s: stoppedS,
      signal_delay_s: signalS,
      congestion_delay_s: congestionS,
    },
  };
}

group("analyseSpeedDelay", () => {
  it("computes journey speed from distance and time", () => {
    const result = analyseSpeedDelay([seg({ seq: 1, timeS: 120, distM: 1000 })]);
    // 1000 m in 120 s = 30 km/h
    expect(result.data.traversals[0].journeySpeedKph).toBeCloseTo(30, 2);
  });

  it("derives run speed from summed totals, not the mean of segment speeds", () => {
    // Segment A: 3000 m in 300 s  -> 36 km/h
    // Segment B:  200 m in 200 s  ->  3.6 km/h
    // The mean of those two speeds is 19.8 km/h, which describes no journey.
    // Correct run speed: 3200 m / 500 s = 23.04 km/h
    const result = analyseSpeedDelay([
      seg({ seq: 1, timeS: 300, distM: 3000 }),
      seg({ seq: 2, timeS: 200, distM: 200 }),
    ]);

    const run = result.data.runs[0];
    expect(run.totalDistanceM).toBeCloseTo(3200, 2);
    expect(run.totalJourneyTimeS).toBeCloseTo(500, 2);
    expect(run.averageJourneySpeedKph).toBeCloseTo(23.04, 2);
  });

  it("sums segment travel times into the journey time", () => {
    const result = analyseSpeedDelay([
      seg({ seq: 1, timeS: 240, distM: 1500 }),
      seg({ seq: 2, timeS: 360, distM: 2000 }),
      seg({ seq: 3, timeS: 180, distM: 900 }),
    ]);
    expect(result.data.runs[0].totalJourneyTimeS).toBeCloseTo(780, 2);
    expect(result.data.totals.meanJourneyTimeS).toBeCloseTo(780, 2);
  });

  it("does NOT report reference delay without a supplied reference speed", () => {
    const result = analyseSpeedDelay([seg({ seq: 1, timeS: 300, distM: 1000 })]);

    expect(result.data.traversals[0].referenceDelayS).toBeNull();
    expect(result.data.referenceSpeedKph).toBeNull();
    expect(result.limitations.join(" ")).toMatch(
      /does not hold default free-flow speeds/i
    );
  });

  it("computes reference delay when a reference speed is supplied", () => {
    // At 30 km/h, 1000 m takes 120 s. Observed 300 s -> 180 s of delay.
    const result = analyseSpeedDelay([seg({ seq: 1, timeS: 300, distM: 1000 })], {
      referenceSpeedKph: 30,
      referenceSpeedSource: "Observed off-peak run on the same segment",
    });

    expect(result.data.traversals[0].referenceDelayS).toBeCloseTo(180, 1);
    expect(result.assumptions.referenceSpeedKph.value).toBe(30);
    expect(result.assumptions.referenceSpeedKph.source).toMatch(/off-peak/i);
    // The figure depends on an assumption, so it is an estimate.
    expect(result.confidence).toBe(CONFIDENCE.ESTIMATED);
  });

  it("warns when a reference speed is supplied without a source", () => {
    const result = analyseSpeedDelay([seg({ seq: 1, timeS: 300, distM: 1000 })], {
      referenceSpeedKph: 30,
    });
    expect(result.limitations.join(" ")).toMatch(/without a source/i);
  });

  it("falls back to segment geometry and labels the distance as estimated", () => {
    const result = analyseSpeedDelay([
      seg({ seq: 1, timeS: 120, distM: null, segmentLengthM: 1000 }),
    ]);

    const t = result.data.traversals[0];
    expect(t.distanceM).toBeCloseTo(1000, 2);
    expect(t.distanceSource).toBe("segment_geometry");
    expect(t.distanceIsMeasured).toBe(false);
    expect(result.confidence).toBe(CONFIDENCE.ESTIMATED);
    expect(result.limitations.join(" ")).toMatch(/mapped route geometry/i);
  });

  it("reports travel time but no speed when no distance is available", () => {
    const result = analyseSpeedDelay([seg({ seq: 1, timeS: 240, distM: null })]);

    expect(result.data.traversals[0].travelTimeS).toBe(240);
    expect(result.data.traversals[0].journeySpeedKph).toBeNull();
    expect(result.limitations.join(" ")).toMatch(
      /neither a measured distance nor a segment geometry/i
    );
  });

  it("uses recorded stopped time as the observed delay", () => {
    const result = analyseSpeedDelay([
      seg({ seq: 1, timeS: 300, distM: 1000, stoppedS: 90 }),
    ]);
    expect(result.data.traversals[0].observedDelayS).toBeCloseTo(90, 2);
    expect(result.data.runs[0].stoppedTimeShare).toBeCloseTo(0.3, 3);
  });

  it("sums itemised causes when stopped time was not recorded", () => {
    const result = analyseSpeedDelay([
      seg({ seq: 1, timeS: 300, distM: 1000, signalS: 40, congestionS: 50 }),
    ]);
    expect(result.data.traversals[0].observedDelayS).toBeCloseTo(90, 2);
  });

  it("returns null observed delay when nothing was recorded", () => {
    // "No delay recorded" must not silently become "no delay occurred".
    const result = analyseSpeedDelay([seg({ seq: 1, timeS: 300, distM: 1000 })]);
    expect(result.data.traversals[0].observedDelayS).toBeNull();
  });

  it("splits delay by cause with shares", () => {
    const result = analyseSpeedDelay([
      seg({ seq: 1, timeS: 300, distM: 1000, signalS: 30, congestionS: 70 }),
    ]);
    const byCause = Object.fromEntries(
      result.data.delayBreakdown.map((d) => [d.cause, d])
    );
    expect(byCause.signal.seconds).toBeCloseTo(30, 2);
    expect(byCause.congestion.share).toBeCloseTo(0.7, 4);
  });

  it("compares alignments, which is the lower-road vs DBL question", () => {
    const result = analyseSpeedDelay([
      seg({
        seq: 1,
        timeS: 600,
        distM: 4000,
        run: "L1",
        alignmentId: "align-lower",
        alignmentName: "Lower road",
      }),
      seg({
        seq: 1,
        timeS: 420,
        distM: 3600,
        run: "U1",
        alignmentId: "align-dbl",
        alignmentName: "Upper road (DBL)",
      }),
    ]);

    const byAlignment = Object.fromEntries(
      result.data.byAlignment.map((a) => [a.alignmentName, a])
    );
    expect(byAlignment["Lower road"].meanJourneyTimeS).toBeCloseTo(600, 1);
    expect(byAlignment["Upper road (DBL)"].meanJourneyTimeS).toBeCloseTo(420, 1);
    // 4000 m / 600 s = 24 km/h ; 3600 m / 420 s = 30.86 km/h
    expect(byAlignment["Lower road"].meanJourneySpeedKph).toBeCloseTo(24, 1);
    expect(byAlignment["Upper road (DBL)"].meanJourneySpeedKph).toBeCloseTo(30.86, 1);
  });

  it("reports travel-time reliability per segment", () => {
    const result = analyseSpeedDelay([
      seg({ seq: 1, timeS: 100, distM: 1000, run: "R1" }),
      seg({ seq: 1, timeS: 300, distM: 1000, run: "R2" }),
    ]);
    const s = result.data.bySegment[0];
    expect(s.runCount).toBe(2);
    expect(s.meanTravelTimeS).toBeCloseTo(200, 2);
    // A high coefficient of variation means unpredictable travel time.
    expect(s.reliabilityCv).toBeGreaterThan(0.5);
  });

  it("reports the 85th-percentile journey time a schedule must allow", () => {
    const result = analyseSpeedDelay([
      seg({ seq: 1, timeS: 300, distM: 2000, run: "R1" }),
      seg({ seq: 1, timeS: 400, distM: 2000, run: "R2" }),
      seg({ seq: 1, timeS: 500, distM: 2000, run: "R3" }),
      seg({ seq: 1, timeS: 900, distM: 2000, run: "R4" }),
    ]);
    expect(result.data.totals.p85JourneyTimeS).toBeGreaterThan(
      result.data.totals.meanJourneyTimeS
    );
  });

  it("cautions when journey times rest on very few runs", () => {
    const result = analyseSpeedDelay([seg({ seq: 1, timeS: 300, distM: 2000 })]);
    expect(result.limitations.join(" ")).toMatch(/rest on 1 run/i);
    expect(result.confidence).not.toBe(CONFIDENCE.MEASURED);
  });

  it("returns insufficient for an empty pool", () => {
    const result = analyseSpeedDelay([]);
    expect(result.confidence).toBe(CONFIDENCE.INSUFFICIENT);
  });
});
