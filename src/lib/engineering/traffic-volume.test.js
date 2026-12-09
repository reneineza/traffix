import { describe as group, expect, it } from "vitest";
import { analyseTrafficVolume, findPeakHour } from "./traffic-volume.js";
import { CONFIDENCE } from "./result.js";

/** Build a 15-minute count interval starting at the given UTC time. */
function interval({
  start,
  total,
  minutes = 15,
  classes = null,
  direction = "outbound",
  status = "validated",
  segmentId = "seg-1",
}) {
  return {
    id: `obs-${start}`,
    observation_id: `obs-${start}`,
    status,
    period: "am_peak",
    observed_date: "2026-03-04",
    segment_id: segmentId,
    segment_code: "SEG-1",
    segment_name: "Rwandex to Nyabugogo",
    direction,
    payload: {
      segment_id: segmentId,
      direction,
      interval_start: start,
      interval_minutes: minutes,
      total_vehicles: total,
      class_counts: classes ?? {},
    },
  };
}

group("findPeakHour", () => {
  it("sums four consecutive 15-minute intervals into the peak hour", () => {
    const intervals = [
      { intervalStart: "2026-03-04T07:00:00Z", intervalMinutes: 15, totalVehicles: 100 },
      { intervalStart: "2026-03-04T07:15:00Z", intervalMinutes: 15, totalVehicles: 150 },
      { intervalStart: "2026-03-04T07:30:00Z", intervalMinutes: 15, totalVehicles: 120 },
      { intervalStart: "2026-03-04T07:45:00Z", intervalMinutes: 15, totalVehicles: 110 },
    ];

    const peak = findPeakHour(intervals);
    expect(peak.volume).toBe(480);
    expect(peak.intervalCount).toBe(4);
    expect(peak.peakSubInterval).toBe(150);
    // PHF = 480 / (4 * 150) = 0.8
    expect(peak.peakHourFactor).toBeCloseTo(0.8, 3);
  });

  it("picks the busiest moving window, not the first", () => {
    const intervals = [
      { intervalStart: "2026-03-04T07:00:00Z", intervalMinutes: 15, totalVehicles: 50 },
      { intervalStart: "2026-03-04T07:15:00Z", intervalMinutes: 15, totalVehicles: 60 },
      { intervalStart: "2026-03-04T07:30:00Z", intervalMinutes: 15, totalVehicles: 200 },
      { intervalStart: "2026-03-04T07:45:00Z", intervalMinutes: 15, totalVehicles: 210 },
      { intervalStart: "2026-03-04T08:00:00Z", intervalMinutes: 15, totalVehicles: 220 },
      { intervalStart: "2026-03-04T08:15:00Z", intervalMinutes: 15, totalVehicles: 230 },
    ];

    const peak = findPeakHour(intervals);
    // Busiest hour is 07:30-08:30 = 200+210+220+230 = 860
    expect(peak.volume).toBe(860);
    expect(peak.startTime).toBe("2026-03-04T07:30:00Z");
  });

  it("refuses to report a peak hour across a gap in counting", () => {
    // 07:00-07:15 then a jump to 07:45: the hour was not counted continuously.
    const intervals = [
      { intervalStart: "2026-03-04T07:00:00Z", intervalMinutes: 15, totalVehicles: 100 },
      { intervalStart: "2026-03-04T07:45:00Z", intervalMinutes: 15, totalVehicles: 150 },
      { intervalStart: "2026-03-04T08:00:00Z", intervalMinutes: 15, totalVehicles: 120 },
    ];

    expect(findPeakHour(intervals)).toBeNull();
  });

  it("handles a single 60-minute interval", () => {
    const peak = findPeakHour([
      { intervalStart: "2026-03-04T07:00:00Z", intervalMinutes: 60, totalVehicles: 500 },
    ]);
    expect(peak.volume).toBe(500);
    expect(peak.intervalCount).toBe(1);
    // With one sub-interval, PHF is 1 by construction.
    expect(peak.peakHourFactor).toBeCloseTo(1, 6);
  });

  it("returns null when no window reaches a full hour", () => {
    expect(
      findPeakHour([
        { intervalStart: "2026-03-04T07:00:00Z", intervalMinutes: 15, totalVehicles: 100 },
        { intervalStart: "2026-03-04T07:15:00Z", intervalMinutes: 15, totalVehicles: 100 },
      ])
    ).toBeNull();
  });
});

group("analyseTrafficVolume", () => {
  it("converts counts into hourly flow rates", () => {
    const result = analyseTrafficVolume([
      interval({ start: "2026-03-04T07:00:00Z", total: 120 }),
    ]);
    // 120 vehicles in 15 min = 480 veh/h
    expect(result.data.intervals[0].hourlyFlow).toBeCloseTo(480, 3);
  });

  it("reports composition shares from the class breakdown", () => {
    const result = analyseTrafficVolume([
      interval({
        start: "2026-03-04T07:00:00Z",
        total: 100,
        classes: { car: 40, minibus: 30, motorcycle: 20, truck: 10 },
      }),
    ]);

    const byClass = Object.fromEntries(
      result.data.composition.map((c) => [c.vehicleClass, c])
    );
    expect(byClass.car.count).toBe(40);
    expect(byClass.car.share).toBeCloseTo(0.4, 4);
    expect(byClass.truck.share).toBeCloseTo(0.1, 4);
  });

  it("flags a declared total that disagrees with the class sum", () => {
    // A full 60-minute interval, so the partial-hour rule does not also fire
    // and the mismatch is the only thing affecting confidence.
    const result = analyseTrafficVolume([
      interval({
        start: "2026-03-04T07:00:00Z",
        minutes: 60,
        total: 100,
        classes: { car: 40, minibus: 30 }, // sums to 70, not 100
      }),
    ]);
    expect(result.limitations.join(" ")).toMatch(/differs from the sum/i);
    expect(result.confidence).toBe(CONFIDENCE.PARTIAL);
  });

  it("downgrades to estimated when a count covers less than a full hour", () => {
    // A lone 15-minute count cannot state an hourly volume, only imply one.
    const result = analyseTrafficVolume([
      interval({ start: "2026-03-04T07:00:00Z", total: 100 }),
    ]);
    expect(result.confidence).toBe(CONFIDENCE.ESTIMATED);
  });

  it("marks a partially counted hour as scaled rather than counted", () => {
    const result = analyseTrafficVolume([
      interval({ start: "2026-03-04T07:00:00Z", total: 100 }),
      interval({ start: "2026-03-04T07:15:00Z", total: 100 }),
    ]);

    const hour = result.data.hourlyProfile[0];
    expect(hour.isComplete).toBe(false);
    expect(hour.volume).toBeNull();
    expect(hour.scaledVolume).toBeCloseTo(400, 3);
    expect(result.confidence).toBe(CONFIDENCE.ESTIMATED);
    expect(result.limitations.join(" ")).toMatch(/scaled/i);
  });

  it("reports a complete hour as a count", () => {
    const result = analyseTrafficVolume([
      interval({ start: "2026-03-04T07:00:00Z", total: 100 }),
      interval({ start: "2026-03-04T07:15:00Z", total: 110 }),
      interval({ start: "2026-03-04T07:30:00Z", total: 120 }),
      interval({ start: "2026-03-04T07:45:00Z", total: 130 }),
    ]);

    const hour = result.data.hourlyProfile[0];
    expect(hour.isComplete).toBe(true);
    expect(hour.volume).toBe(460);
    expect(result.confidence).toBe(CONFIDENCE.MEASURED);
  });

  it("computes the directional split", () => {
    const result = analyseTrafficVolume([
      interval({ start: "2026-03-04T07:00:00Z", total: 300, direction: "outbound" }),
      interval({ start: "2026-03-04T07:00:00Z", total: 100, direction: "inbound" }),
    ]);

    expect(result.data.directionalSplit.heavierDirection).toBe("outbound");
    expect(result.data.directionalSplit.heavierShare).toBeCloseTo(0.75, 4);
  });

  it("returns insufficient when no interval length is recorded", () => {
    const bad = interval({ start: "2026-03-04T07:00:00Z", total: 100 });
    bad.payload.interval_minutes = null;

    const result = analyseTrafficVolume([bad]);
    expect(result.confidence).toBe(CONFIDENCE.INSUFFICIENT);
    expect(result.limitations.join(" ")).toMatch(/counting interval/i);
  });

  it("notes the absence of any vehicle classification", () => {
    const result = analyseTrafficVolume([
      interval({ start: "2026-03-04T07:00:00Z", total: 100 }),
    ]);
    expect(result.limitations.join(" ")).toMatch(/no vehicle classification/i);
    expect(result.data.composition).toHaveLength(0);
  });
});
