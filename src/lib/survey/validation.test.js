import { describe as group, expect, it } from "vitest";
import {
  SEVERITY,
  validateAnswer,
  validateCrossField,
  validateObservation,
} from "./validation.js";
import { checkInstrumentCoverage, instrumentFromTemplate } from "./schema.js";

const q = (overrides) => ({
  code: "boardings",
  label: "Passengers boarding",
  question_type: "integer",
  is_required: true,
  options: [],
  validation: {},
  ...overrides,
});

const codes = (findings) => findings.map((f) => f.code);

group("validateAnswer — required fields", () => {
  it("rejects a blank required answer", () => {
    expect(codes(validateAnswer(q(), ""))).toContain("MISSING_REQUIRED");
    expect(codes(validateAnswer(q(), null))).toContain("MISSING_REQUIRED");
    expect(codes(validateAnswer(q(), undefined))).toContain("MISSING_REQUIRED");
  });

  it("accepts zero as an answer to a required count", () => {
    // Zero passengers boarding is a real observation, not a missing answer.
    expect(validateAnswer(q(), 0)).toHaveLength(0);
  });

  it("allows a blank optional answer", () => {
    expect(validateAnswer(q({ is_required: false }), "")).toHaveLength(0);
  });

  it("treats an empty array as blank for multi-select", () => {
    const question = q({ question_type: "multi_select", options: [{ value: "a" }] });
    expect(codes(validateAnswer(question, []))).toContain("MISSING_REQUIRED");
  });
});

group("validateAnswer — numbers", () => {
  it("rejects non-numeric input", () => {
    expect(codes(validateAnswer(q(), "abc"))).toContain("NOT_A_NUMBER");
  });

  it("rejects a fractional passenger count", () => {
    expect(codes(validateAnswer(q(), 4.5))).toContain("NOT_AN_INTEGER");
  });

  it("rejects a value below the minimum as an error", () => {
    const question = q({ validation: { min: 0 } });
    const findings = validateAnswer(question, -3);
    expect(codes(findings)).toContain("BELOW_MINIMUM");
    expect(findings[0].severity).toBe(SEVERITY.ERROR);
  });

  it("treats a value above the maximum as a WARNING, not a block", () => {
    // A surveyor at an unusually busy stop must still be able to record what
    // they counted. The flag travels with the record for review.
    const question = q({ validation: { min: 0, max: 300 } });
    const findings = validateAnswer(question, 420);
    expect(codes(findings)).toContain("ABOVE_EXPECTED_MAXIMUM");
    expect(findings[0].severity).toBe(SEVERITY.WARNING);
  });

  it("accepts a decimal for a decimal question", () => {
    const question = q({ code: "distance_m", question_type: "decimal", validation: { min: 0 } });
    expect(validateAnswer(question, 1234.5)).toHaveLength(0);
  });
});

group("validateAnswer — other types", () => {
  it("restricts a single select to its options", () => {
    const question = q({
      code: "purpose",
      question_type: "single_select",
      options: [{ value: "work" }, { value: "school" }],
    });
    expect(validateAnswer(question, "work")).toHaveLength(0);
    expect(codes(validateAnswer(question, "shopping"))).toContain("VALUE_NOT_ALLOWED");
  });

  it("validates a time of day", () => {
    const question = q({ code: "t", question_type: "time" });
    expect(validateAnswer(question, "07:45")).toHaveLength(0);
    expect(codes(validateAnswer(question, "7.45pm"))).toContain("BAD_TIME");
  });

  it("requires a stop reference to be a real selection", () => {
    const question = q({ code: "s", question_type: "stop_reference" });
    expect(
      validateAnswer(question, "3f2504e0-4f89-41d3-9a0c-0305e82c3301")
    ).toHaveLength(0);
    expect(codes(validateAnswer(question, "Muhima"))).toContain("BAD_REFERENCE");
  });

  it("rejects out-of-range coordinates", () => {
    const question = q({ code: "g", question_type: "geopoint" });
    expect(validateAnswer(question, { lon: 30.05, lat: -1.94 })).toHaveLength(0);
    expect(codes(validateAnswer(question, { lon: 300, lat: -1.94 }))).toContain(
      "COORDS_OUT_OF_RANGE"
    );
  });

  it("enforces a maximum text length", () => {
    const question = q({ code: "n", question_type: "text", validation: { maxLength: 5 } });
    expect(codes(validateAnswer(question, "far too long"))).toContain("TOO_LONG");
  });

  it("ignores an invalid regex in the instrument configuration", () => {
    // A misconfigured pattern must not stop a surveyor submitting.
    const question = q({ code: "n", question_type: "text", validation: { pattern: "[" } });
    expect(validateAnswer(question, "anything")).toHaveLength(0);
  });
});

group("validateCrossField — boarding and alighting", () => {
  it("rejects an observed load smaller than the boardings", () => {
    const findings = validateCrossField("boarding_alighting", {
      boardings: 12,
      alightings: 0,
      observedLoad: 5,
      stopSequence: 2,
    });
    expect(codes(findings)).toContain("LOAD_BELOW_BOARDINGS");
  });

  it("rejects more alightings than passengers on board", () => {
    const findings = validateCrossField("boarding_alighting", {
      boardings: 0,
      alightings: 12,
      arrivingLoad: 5,
      stopSequence: 2,
    });
    expect(codes(findings)).toContain("ALIGHTINGS_EXCEED_LOAD");
  });

  it("rejects a departure before the arrival", () => {
    const findings = validateCrossField("boarding_alighting", {
      boardings: 1,
      alightings: 0,
      arrivalTime: "08:10",
      departureTime: "08:05",
      stopSequence: 2,
    });
    expect(codes(findings)).toContain("DEPARTURE_BEFORE_ARRIVAL");
  });

  it("prompts for the initial load at the terminus, without blocking", () => {
    const findings = validateCrossField("boarding_alighting", {
      boardings: 10,
      alightings: 0,
      stopSequence: 1,
    });
    const f = findings.find((x) => x.code === "INITIAL_LOAD_NOT_RECORDED");
    expect(f).toBeDefined();
    expect(f.severity).toBe(SEVERITY.WARNING);
    expect(f.message).toMatch(/first stop on the route/i);
  });

  it("explains the consequence when a run starts mid-route", () => {
    const findings = validateCrossField(
      "boarding_alighting",
      { boardings: 6, alightings: 2, stopSequence: 5 },
      { isFirstStopOfRun: true }
    );
    const f = findings.find((x) => x.code === "INITIAL_LOAD_NOT_RECORDED");
    expect(f.message).toMatch(/relative to the start of your observation/i);
  });

  it("does not prompt for the initial load at a later stop of a run", () => {
    const findings = validateCrossField(
      "boarding_alighting",
      { boardings: 6, alightings: 2, stopSequence: 5 },
      { isFirstStopOfRun: false }
    );
    expect(codes(findings)).not.toContain("INITIAL_LOAD_NOT_RECORDED");
  });

  it("rejects a stop that is not on the route", () => {
    const findings = validateCrossField(
      "boarding_alighting",
      { boardings: 1, alightings: 0, stopId: "stop-x", stopSequence: 2 },
      { routeStopIds: ["stop-a", "stop-b"] }
    );
    expect(codes(findings)).toContain("STOP_NOT_ON_ROUTE");
  });
});

group("validateCrossField — speed and delay", () => {
  it("rejects time components exceeding the total", () => {
    const findings = validateCrossField("speed_delay", {
      travelTimeS: 100,
      runningTimeS: 80,
      stoppedTimeS: 40,
      distanceM: 500,
    });
    expect(codes(findings)).toContain("TIME_COMPONENTS_EXCEED_TOTAL");
  });

  it("rejects itemised delays exceeding the total travel time", () => {
    const findings = validateCrossField("speed_delay", {
      travelTimeS: 100,
      signalDelayS: 60,
      congestionDelayS: 60,
      distanceM: 500,
    });
    expect(codes(findings)).toContain("DELAY_EXCEEDS_TRAVEL_TIME");
  });

  it("rejects a physically implausible speed", () => {
    // 5 km in 60 s would be 300 km/h.
    const findings = validateCrossField("speed_delay", {
      travelTimeS: 60,
      distanceM: 5000,
    });
    const f = findings.find((x) => x.code === "SPEED_IMPLAUSIBLE_HIGH");
    expect(f.severity).toBe(SEVERITY.ERROR);
  });

  it("warns, but allows, a very low implied speed", () => {
    const findings = validateCrossField("speed_delay", {
      travelTimeS: 3600,
      distanceM: 200,
    });
    const f = findings.find((x) => x.code === "SPEED_IMPLAUSIBLE_LOW");
    expect(f.severity).toBe(SEVERITY.WARNING);
  });

  it("warns that a missing distance will make the speed an estimate", () => {
    const findings = validateCrossField("speed_delay", { travelTimeS: 300 });
    const f = findings.find((x) => x.code === "DISTANCE_MISSING");
    expect(f.severity).toBe(SEVERITY.WARNING);
    expect(f.message).toMatch(/estimate/i);
  });

  it("accepts a consistent run", () => {
    const findings = validateCrossField("speed_delay", {
      travelTimeS: 300,
      runningTimeS: 220,
      stoppedTimeS: 80,
      distanceM: 1500,
      signalDelayS: 50,
      congestionDelayS: 30,
    });
    expect(findings.filter((f) => f.severity === SEVERITY.ERROR)).toHaveLength(0);
  });
});

group("validateCrossField — origin and destination", () => {
  it("requires an origin in some codeable form", () => {
    const findings = validateCrossField("passenger_od", {
      destinationLabel: "Nyabugogo",
    });
    expect(codes(findings)).toContain("OD_ORIGIN_UNCODED");
  });

  it("accepts a place name when no stop reference is available", () => {
    const findings = validateCrossField("passenger_od", {
      originLabel: "Kanogo",
      destinationLabel: "Nyabugogo",
    });
    expect(findings.filter((f) => f.severity === SEVERITY.ERROR)).toHaveLength(0);
  });

  it("warns when origin and destination are the same stop", () => {
    const findings = validateCrossField("passenger_od", {
      originStopId: "s1",
      destinationStopId: "s1",
    });
    const f = findings.find((x) => x.code === "OD_SAME_ORIGIN_DESTINATION");
    expect(f.severity).toBe(SEVERITY.WARNING);
  });
});

group("validateCrossField — traffic volume", () => {
  it("requires the interval length", () => {
    const findings = validateCrossField("traffic_volume", {
      classCounts: { car: 10 },
    });
    expect(codes(findings)).toContain("INTERVAL_MISSING");
  });

  it("warns when the class counts disagree with the declared total", () => {
    const findings = validateCrossField("traffic_volume", {
      intervalMinutes: 15,
      classCounts: { car: 40, minibus: 30 },
      totalVehicles: 100,
    });
    const f = findings.find((x) => x.code === "CLASS_SUM_MISMATCH");
    expect(f.severity).toBe(SEVERITY.WARNING);
  });

  it("requires an explicit zero rather than an empty count", () => {
    const findings = validateCrossField("traffic_volume", {
      intervalMinutes: 15,
      classCounts: {},
    });
    expect(codes(findings)).toContain("NO_COUNT_RECORDED");
  });

  it("accepts an explicit zero total", () => {
    const findings = validateCrossField("traffic_volume", {
      intervalMinutes: 15,
      classCounts: {},
      totalVehicles: 0,
    });
    expect(codes(findings)).not.toContain("NO_COUNT_RECORDED");
  });
});

group("validateObservation", () => {
  const questions = [
    q({ code: "boardings", maps_to: "boardings", validation: { min: 0, max: 300 } }),
    q({ code: "alightings", maps_to: "alightings", validation: { min: 0, max: 300 } }),
    q({ code: "run_ref", label: "Run reference", question_type: "text", maps_to: "run_ref" }),
  ];

  const base = {
    clientUuid: "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
    instrumentId: "7f2504e0-4f89-41d3-9a0c-0305e82c3302",
    surveyType: "boarding_alighting",
    observedAt: new Date().toISOString(),
    answers: {},
    payload: { boardings: 10, alightings: 2, runRef: "R102-AM-01", stopSequence: 2 },
  };

  it("accepts a complete, consistent observation", () => {
    const result = validateObservation(base, questions);
    expect(result.ok).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it("blocks an observation with no client identifier", () => {
    const result = validateObservation({ ...base, clientUuid: null }, questions);
    expect(result.ok).toBe(false);
    expect(codes(result.errors)).toContain("MISSING_CLIENT_UUID");
  });

  it("blocks an observation with no timestamp", () => {
    const result = validateObservation({ ...base, observedAt: null }, questions);
    expect(result.ok).toBe(false);
    expect(codes(result.errors)).toContain("MISSING_TIMESTAMP");
  });

  it("warns about a future timestamp without blocking", () => {
    const future = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString();
    const result = validateObservation({ ...base, observedAt: future }, questions);
    expect(result.ok).toBe(true);
    expect(codes(result.warnings)).toContain("TIMESTAMP_IN_FUTURE");
  });

  it("reads values for mapped questions out of the typed payload", () => {
    const result = validateObservation(
      { ...base, payload: { ...base.payload, boardings: null } },
      questions
    );
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.fieldPath === "answers.boardings")).toBe(true);
  });

  it("skips a hidden conditional question", () => {
    const conditional = [
      q({ code: "mode", question_type: "single_select", options: [{ value: "walk" }, { value: "moto" }] }),
      q({
        code: "walk_distance",
        label: "Walking distance",
        question_type: "decimal",
        is_required: true,
        visible_when: { questionCode: "mode", equals: "walk" },
      }),
    ];

    // Mode is 'moto', so the walking-distance question is not shown and must
    // not be treated as a missing required answer.
    const result = validateObservation(
      { ...base, surveyType: "custom", answers: { mode: "moto" }, payload: {} },
      conditional
    );
    expect(result.ok).toBe(true);
  });

  it("enforces a conditional question when it is visible", () => {
    const conditional = [
      q({ code: "mode", question_type: "single_select", options: [{ value: "walk" }, { value: "moto" }] }),
      q({
        code: "walk_distance",
        label: "Walking distance",
        question_type: "decimal",
        is_required: true,
        visible_when: { questionCode: "mode", equals: "walk" },
      }),
    ];

    const result = validateObservation(
      { ...base, surveyType: "custom", answers: { mode: "walk" }, payload: {} },
      conditional
    );
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.fieldPath === "answers.walk_distance")).toBe(true);
  });

  it("separates errors from warnings", () => {
    const result = validateObservation(
      {
        ...base,
        payload: { ...base.payload, boardings: 500, stopSequence: 1 },
      },
      questions
    );
    // 500 exceeds the expected maximum (warning) and the terminus prompt fires,
    // but neither blocks submission.
    expect(result.ok).toBe(true);
    expect(result.warnings.length).toBeGreaterThanOrEqual(2);
  });
});

group("instrument templates", () => {
  it("instantiates a boarding and alighting instrument", () => {
    const built = instrumentFromTemplate("boarding_alighting", {
      projectId: "p1",
      createdBy: "u1",
    });

    expect(built.instrument.survey_type).toBe("boarding_alighting");
    expect(built.instrument.is_published).toBe(false);
    expect(built.questions.length).toBeGreaterThan(5);
    const mapped = built.questions.map((q) => q.maps_to);
    expect(mapped).toContain("boardings");
    expect(mapped).toContain("alightings");
    expect(mapped).toContain("run_ref");
  });

  it("includes an arriving-load question so L(0) can be established", () => {
    const built = instrumentFromTemplate("boarding_alighting", { projectId: "p1" });
    const arriving = built.questions.find((q) => q.maps_to === "arriving_load");
    expect(arriving).toBeDefined();
    expect(arriving.help_text).toMatch(/first stop/i);
  });

  it("returns null for an unknown survey type", () => {
    expect(instrumentFromTemplate("not_a_type", { projectId: "p1" })).toBeNull();
  });

  it("confirms the boarding template supports both demand analyses", () => {
    const built = instrumentFromTemplate("boarding_alighting", { projectId: "p1" });
    const coverage = checkInstrumentCoverage("boarding_alighting", built.questions);

    expect(coverage.warnings).toHaveLength(0);
    const supported = coverage.analyses.filter((a) => a.supported).map((a) => a.analysisKind);
    expect(supported).toContain("boarding_alighting");
    expect(supported).toContain("passenger_load");
  });

  it("warns at design time when a required input is missing", () => {
    // Drop the run reference: a load profile then becomes impossible.
    const built = instrumentFromTemplate("boarding_alighting", { projectId: "p1" });
    const withoutRunRef = built.questions.filter((q) => q.maps_to !== "run_ref");

    const coverage = checkInstrumentCoverage("boarding_alighting", withoutRunRef);
    const loadWarning = coverage.warnings.find((w) => w.analysisKind === "passenger_load");

    expect(loadWarning).toBeDefined();
    expect(loadWarning.missing).toContain("run_ref");
    expect(loadWarning.message).toMatch(/cannot support/i);
  });

  it("confirms the speed-delay template supports its analysis", () => {
    const built = instrumentFromTemplate("speed_delay", { projectId: "p1" });
    const coverage = checkInstrumentCoverage("speed_delay", built.questions);
    expect(coverage.warnings).toHaveLength(0);
  });

  it("confirms the OD template supports matrix analysis", () => {
    const built = instrumentFromTemplate("passenger_od", { projectId: "p1" });
    const coverage = checkInstrumentCoverage("passenger_od", built.questions);
    const odAnalysis = coverage.analyses.find((a) => a.analysisKind === "od_matrix");
    expect(odAnalysis.supported).toBe(true);
  });
});
