import { describe as group, expect, it } from "vitest";
import { buildScenarioMetrics, compareScenarios } from "./scenario.js";
import { CONFIDENCE } from "./result.js";

/**
 * Build a scenario metric set directly, bypassing the analysis modules so the
 * comparison logic is tested in isolation.
 */
function scenario({
  id,
  name,
  isBaseline = false,
  lengthM = null,
  journeyTimeS = null,
  speedKph = null,
  stopsServed = null,
  stopsDropped = null,
  boardingsServed = null,
  boardingsLost = null,
  totalBoardings = null,
  walkM = null,
  maxWalkM = null,
  assumptions = {},
  confidence = CONFIDENCE.MEASURED,
}) {
  return buildScenarioMetrics({
    record: { id, name, is_baseline: isBaseline, assumptions },
    routeResult: {
      confidence,
      assumptions: {},
      limitations: [],
      data: {
        indicators: {
          routeLengthM: { value: lengthM, available: lengthM !== null },
          meanJourneyTimeS: { value: journeyTimeS, available: journeyTimeS !== null },
          commercialSpeedKph: { value: speedKph, available: speedKph !== null },
          totalObservedDelayS: { value: null, available: false },
        },
      },
    },
    penalty: {
      passengerWeightedMeanWalkM: walkM,
      maxAdditionalWalkM: maxWalkM,
    },
    counts: { stopsServed, stopsDropped, boardingsServed, boardingsLost, totalBoardings },
  });
}

group("buildScenarioMetrics", () => {
  it("derives the share of observed demand retained", () => {
    const s = scenario({
      id: "a",
      name: "Alternative",
      boardingsServed: 750,
      totalBoardings: 1000,
    });
    expect(s.metrics.demandCoverageShare).toBeCloseTo(0.75, 4);
  });

  it("leaves demand coverage null when the total is unknown", () => {
    const s = scenario({ id: "a", name: "A", boardingsServed: 750 });
    expect(s.metrics.demandCoverageShare).toBeNull();
  });

  it("reads the transfer penalty only from a stated assumption", () => {
    const without = scenario({ id: "a", name: "A" });
    expect(without.metrics.transferPenaltyMin).toBeNull();

    const with_ = scenario({
      id: "b",
      name: "B",
      assumptions: { transfer_penalty_min: 5 },
    });
    expect(with_.metrics.transferPenaltyMin).toBe(5);
  });
});

group("compareScenarios", () => {
  it("requires at least two scenarios", () => {
    const one = compareScenarios([scenario({ id: "a", name: "Baseline", isBaseline: true })]);
    expect(one.confidence).toBe(CONFIDENCE.INSUFFICIENT);
    expect(one.limitations.join(" ")).toMatch(/at least one alternative/i);

    const none = compareScenarios([]);
    expect(none.confidence).toBe(CONFIDENCE.INSUFFICIENT);
  });

  it("computes deltas against the baseline", () => {
    const result = compareScenarios([
      scenario({ id: "base", name: "Lower road", isBaseline: true, journeyTimeS: 900 }),
      scenario({ id: "alt", name: "Upper road (DBL)", journeyTimeS: 720 }),
    ]);

    const row = result.data.rows.find((r) => r.key === "meanJourneyTimeS");
    const alt = row.values.find((v) => v.name === "Upper road (DBL)");

    expect(row.baselineValue).toBe(900);
    expect(alt.delta).toBeCloseTo(-180, 2);
    expect(alt.deltaShare).toBeCloseTo(-0.2, 4);
    // Journey time is better when lower, so a reduction is an improvement.
    expect(alt.isImprovement).toBe(true);
  });

  it("gets the direction of benefit right for higher-is-better metrics", () => {
    const result = compareScenarios([
      scenario({ id: "base", name: "Base", isBaseline: true, boardingsServed: 1000, totalBoardings: 1000 }),
      scenario({ id: "alt", name: "Alt", boardingsServed: 800, totalBoardings: 1000 }),
    ]);

    const row = result.data.rows.find((r) => r.key === "demandCoverageShare");
    const alt = row.values.find((v) => v.name === "Alt");
    // Retaining less demand is a worsening.
    expect(alt.isImprovement).toBe(false);
  });

  it("assigns no direction of benefit to a context-dependent metric", () => {
    const result = compareScenarios([
      scenario({ id: "base", name: "Base", isBaseline: true, lengthM: 8000 }),
      scenario({ id: "alt", name: "Alt", lengthM: 7000 }),
    ]);

    const row = result.data.rows.find((r) => r.key === "routeLengthM");
    expect(row.betterWhen).toBe("context");
    const alt = row.values.find((v) => v.name === "Alt");
    expect(alt.isImprovement).toBeNull();
    expect(row.leader).toBeNull();
  });

  it("never nominates an overall best scenario", () => {
    const result = compareScenarios([
      scenario({
        id: "base",
        name: "Lower road",
        isBaseline: true,
        journeyTimeS: 900,
        boardingsServed: 1000,
        totalBoardings: 1000,
      }),
      scenario({
        id: "alt",
        name: "Upper road (DBL)",
        journeyTimeS: 700,
        boardingsServed: 700,
        totalBoardings: 1000,
      }),
    ]);

    expect(result.data.recommendation).toBeNull();
    expect(result.data.recommendationNote).toMatch(/does not nominate a preferred scenario/i);
  });

  it("surfaces the access-versus-operations trade-off by name", () => {
    // The alternative is quicker but serves less demand: exactly the corridor
    // question the study has to answer.
    const result = compareScenarios([
      scenario({
        id: "base",
        name: "Lower road",
        isBaseline: true,
        journeyTimeS: 900,
        boardingsServed: 1000,
        totalBoardings: 1000,
      }),
      scenario({
        id: "alt",
        name: "Upper road (DBL)",
        journeyTimeS: 700,
        boardingsServed: 700,
        totalBoardings: 1000,
      }),
    ]);

    const tension = result.data.accessOperationsTension;
    expect(tension).not.toBeNull();
    expect(tension.accessLeader).toBe("Lower road");
    expect(tension.operationsLeader).toBe("Upper road (DBL)");
    expect(tension.statement).toMatch(/central trade-off/i);
    expect(tension.statement).toMatch(/policy position/i);
  });

  it("reports no tension when one scenario leads on both axes", () => {
    const result = compareScenarios([
      scenario({
        id: "base",
        name: "Base",
        isBaseline: true,
        journeyTimeS: 900,
        boardingsServed: 700,
        totalBoardings: 1000,
      }),
      scenario({
        id: "alt",
        name: "Strictly better",
        journeyTimeS: 700,
        boardingsServed: 900,
        totalBoardings: 1000,
      }),
    ]);
    expect(result.data.accessOperationsTension).toBeNull();
  });

  it("lists which scenario leads on each individual metric", () => {
    const result = compareScenarios([
      scenario({ id: "base", name: "Base", isBaseline: true, journeyTimeS: 900, stopsServed: 12 }),
      scenario({ id: "alt", name: "Alt", journeyTimeS: 700, stopsServed: 9 }),
    ]);

    const leaders = Object.fromEntries(
      result.data.metricLeaders.map((l) => [l.name, l.metrics.map((m) => m.key)])
    );
    expect(leaders.Alt).toContain("meanJourneyTimeS");
    expect(leaders.Base).toContain("stopsServed");
  });

  it("states the trade-off in plain language when leaders differ", () => {
    const result = compareScenarios([
      scenario({ id: "base", name: "Base", isBaseline: true, journeyTimeS: 900, stopsServed: 12 }),
      scenario({ id: "alt", name: "Alt", journeyTimeS: 700, stopsServed: 9 }),
    ]);

    expect(result.data.tradeOffs.length).toBeGreaterThan(0);
    expect(result.data.tradeOffs[0].statement).toMatch(/different objectives/i);
  });

  it("declares no leader where the values are equal", () => {
    const result = compareScenarios([
      scenario({ id: "base", name: "Base", isBaseline: true, journeyTimeS: 800 }),
      scenario({ id: "alt", name: "Alt", journeyTimeS: 800 }),
    ]);
    const row = result.data.rows.find((r) => r.key === "meanJourneyTimeS");
    expect(row.leader).toBeNull();
  });

  it("flags metrics available for some scenarios but not all", () => {
    const result = compareScenarios([
      scenario({ id: "base", name: "Base", isBaseline: true, journeyTimeS: 900 }),
      scenario({ id: "alt", name: "Alt", journeyTimeS: null }),
    ]);

    expect(result.limitations.join(" ")).toMatch(/available for some scenarios but not all/i);
    expect(result.confidence).toBe(CONFIDENCE.PARTIAL);
  });

  it("warns when no scenario is marked as the baseline", () => {
    const result = compareScenarios([
      scenario({ id: "a", name: "A", journeyTimeS: 800 }),
      scenario({ id: "b", name: "B", journeyTimeS: 700 }),
    ]);
    expect(result.limitations.join(" ")).toMatch(/no scenario is marked as the baseline/i);
    expect(result.data.baseline.name).toBe("A");
  });

  it("flags scenarios resting on divergent assumptions", () => {
    const result = compareScenarios([
      scenario({
        id: "base",
        name: "Base",
        isBaseline: true,
        journeyTimeS: 900,
        assumptions: { walking_speed_kmh: { value: 4.8, source: "Survey" } },
      }),
      scenario({
        id: "alt",
        name: "Alt",
        journeyTimeS: 700,
        assumptions: { walking_speed_kmh: { value: 5.5, source: "Assumed" } },
      }),
    ]);

    expect(result.limitations.join(" ")).toMatch(/do not share the same assumptions/i);
    expect(result.confidence).toBe(CONFIDENCE.PARTIAL);
  });

  it("does not flag assumptions that agree", () => {
    const shared = { walking_speed_kmh: { value: 4.8, source: "Survey" } };
    const result = compareScenarios([
      scenario({ id: "base", name: "Base", isBaseline: true, journeyTimeS: 900, assumptions: shared }),
      scenario({ id: "alt", name: "Alt", journeyTimeS: 700, assumptions: shared }),
    ]);
    expect(result.limitations.join(" ")).not.toMatch(/do not share the same assumptions/i);
  });

  it("inherits the weakest confidence of its scenarios", () => {
    const result = compareScenarios([
      scenario({ id: "base", name: "Base", isBaseline: true, journeyTimeS: 900 }),
      scenario({
        id: "alt",
        name: "Alt",
        journeyTimeS: 700,
        confidence: CONFIDENCE.ESTIMATED,
      }),
    ]);
    expect(result.confidence).toBe(CONFIDENCE.ESTIMATED);
  });
});
