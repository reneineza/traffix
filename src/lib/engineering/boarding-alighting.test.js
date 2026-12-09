import { describe as group, expect, it } from "vitest";
import { analyseBoardingAlighting } from "./boarding-alighting.js";
import { CONFIDENCE } from "./result.js";

function row({
  seq,
  b,
  a,
  stop = null,
  run = "RUN-1",
  direction = "outbound",
  period = "am_peak",
  status = "validated",
  routeId = "route-102",
  routeNumber = "102",
  dwell = null,
}) {
  const stopId = stop ?? `stop-${seq}`;
  return {
    id: `obs-${run}-${seq}`,
    observation_id: `obs-${run}-${seq}`,
    status,
    period,
    observed_date: "2026-03-04",
    route_id: routeId,
    route_number: routeNumber,
    stop_id: stopId,
    stop_code: `S${seq}`,
    stop_name: `Stop ${seq}`,
    direction,
    payload: {
      route_id: routeId,
      stop_id: stopId,
      stop_sequence: seq,
      direction,
      boardings: b,
      alightings: a,
      run_ref: run,
      dwell_seconds: dwell,
    },
  };
}

group("analyseBoardingAlighting", () => {
  it("sums boardings and alightings across the pool", () => {
    const result = analyseBoardingAlighting([
      row({ seq: 1, b: 10, a: 0 }),
      row({ seq: 2, b: 5, a: 3 }),
      row({ seq: 3, b: 0, a: 12 }),
    ]);

    expect(result.data.totals.boardings).toBe(15);
    expect(result.data.totals.alightings).toBe(15);
    expect(result.data.totals.netResidual).toBe(0);
    expect(result.data.totals.stopCount).toBe(3);
    expect(result.confidence).toBe(CONFIDENCE.MEASURED);
  });

  it("aggregates repeated observations of the same stop", () => {
    // The same stop counted on two separate runs.
    const result = analyseBoardingAlighting([
      row({ seq: 1, b: 10, a: 2, run: "RUN-A" }),
      row({ seq: 1, b: 14, a: 4, run: "RUN-B" }),
    ]);

    const stop = result.data.byStop[0];
    expect(stop.boardings).toBe(24);
    expect(stop.alightings).toBe(6);
    expect(stop.observationCount).toBe(2);
    expect(stop.runCount).toBe(2);
    // Demand per vehicle, which is the figure a capacity discussion needs.
    expect(stop.boardingsPerRun).toBeCloseTo(12, 4);
  });

  it("orders the stop profile by route sequence", () => {
    const result = analyseBoardingAlighting([
      row({ seq: 3, b: 1, a: 9 }),
      row({ seq: 1, b: 10, a: 0 }),
      row({ seq: 2, b: 4, a: 6 }),
    ]);
    expect(result.data.byStop.map((s) => s.stopSequence)).toEqual([1, 2, 3]);
  });

  it("computes the net flow per stop", () => {
    const result = analyseBoardingAlighting([row({ seq: 1, b: 12, a: 3 })]);
    expect(result.data.byStop[0].netFlow).toBe(9);
  });

  it("warns when boardings and alightings do not balance", () => {
    // 40 board but only 5 alight: stops were clearly missed.
    const result = analyseBoardingAlighting([
      row({ seq: 1, b: 40, a: 0 }),
      row({ seq: 2, b: 0, a: 5 }),
    ]);
    expect(result.limitations.join(" ")).toMatch(/should approximately balance/i);
  });

  it("does not warn when the residual is small", () => {
    const result = analyseBoardingAlighting([
      row({ seq: 1, b: 100, a: 0 }),
      row({ seq: 2, b: 0, a: 98 }),
    ]);
    expect(result.limitations.join(" ")).not.toMatch(/should approximately balance/i);
  });

  it("excludes a row with a missing count instead of treating it as zero", () => {
    const missing = row({ seq: 2, b: null, a: 4 });
    const result = analyseBoardingAlighting([row({ seq: 1, b: 10, a: 0 }), missing]);

    expect(result.data.totals.boardings).toBe(10);
    expect(result.data.totals.observationCount).toBe(1);
    expect(result.limitations.join(" ")).toMatch(/not counted as zero/i);
    expect(result.confidence).toBe(CONFIDENCE.PARTIAL);
  });

  it("groups demand by period, direction and route", () => {
    const result = analyseBoardingAlighting([
      row({ seq: 1, b: 10, a: 0, period: "am_peak", direction: "outbound" }),
      row({ seq: 1, b: 4, a: 0, period: "pm_peak", direction: "outbound" }),
      row({ seq: 1, b: 2, a: 0, period: "am_peak", direction: "inbound" }),
    ]);

    const byPeriod = Object.fromEntries(
      result.data.byPeriod.map((p) => [p.period, p.boardings])
    );
    expect(byPeriod.am_peak).toBe(12);
    expect(byPeriod.pm_peak).toBe(4);

    const byDirection = Object.fromEntries(
      result.data.byDirection.map((d) => [d.direction, d.boardings])
    );
    expect(byDirection.outbound).toBe(14);
    expect(byDirection.inbound).toBe(2);
  });

  it("builds the route x direction x period cells the study compares", () => {
    const result = analyseBoardingAlighting([
      row({ seq: 1, b: 10, a: 0, period: "am_peak", direction: "outbound" }),
      row({ seq: 2, b: 6, a: 0, period: "am_peak", direction: "outbound" }),
      row({ seq: 1, b: 3, a: 0, period: "off_peak", direction: "outbound" }),
    ]);

    const cells = result.data.byRouteDirectionPeriod;
    const am = cells.find((c) => c.period === "am_peak");
    expect(am.boardings).toBe(16);
    expect(am.direction).toBe("outbound");
    expect(am.routeNumber).toBe("102");
  });

  it("notes observations with no survey period", () => {
    const result = analyseBoardingAlighting([
      row({ seq: 1, b: 10, a: 0, period: null }),
    ]);
    expect(result.limitations.join(" ")).toMatch(/no survey period/i);
  });

  it("reports the busiest stops by boardings", () => {
    const result = analyseBoardingAlighting([
      row({ seq: 1, b: 5, a: 0 }),
      row({ seq: 2, b: 30, a: 0 }),
      row({ seq: 3, b: 12, a: 0 }),
    ]);
    expect(result.data.busiestByBoardings[0].stopSequence).toBe(2);
    expect(result.data.busiestByBoardings[0].boardings).toBe(30);
  });

  it("computes each stop's share of total boardings", () => {
    const result = analyseBoardingAlighting([
      row({ seq: 1, b: 25, a: 0 }),
      row({ seq: 2, b: 75, a: 0 }),
    ]);
    const shares = result.data.byStop.map((s) => s.boardingShare);
    expect(shares[0]).toBeCloseTo(0.25, 4);
    expect(shares[1]).toBeCloseTo(0.75, 4);
  });

  it("averages dwell time where it was recorded", () => {
    const result = analyseBoardingAlighting([
      row({ seq: 1, b: 10, a: 0, dwell: 20, run: "RUN-A" }),
      row({ seq: 1, b: 10, a: 0, dwell: 40, run: "RUN-B" }),
    ]);
    expect(result.data.byStop[0].meanDwellSeconds).toBeCloseTo(30, 4);
  });

  it("returns insufficient for an empty pool and records the exclusions", () => {
    const result = analyseBoardingAlighting([row({ seq: 1, b: 10, a: 0, status: "rejected" })]);
    expect(result.confidence).toBe(CONFIDENCE.INSUFFICIENT);
    expect(result.provenance.excludedCount).toBe(1);
    expect(result.provenance.excludedReasons["status:rejected"]).toBe(1);
  });
});
