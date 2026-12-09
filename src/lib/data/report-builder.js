import "server-only";

/**
 * Report assembly.
 *
 * Builds report sections from real project data. Two rules govern everything
 * here, and they are the reason this module is not simply a template filler:
 *
 *   1. NO INVENTED FINDINGS. Narrative text is generated only where it is a
 *      direct restatement of a computed figure. Interpretation — what a
 *      finding means, what should be done about it — is left to the engineer,
 *      with an explicit prompt rather than a plausible-sounding paragraph.
 *
 *   2. CAVEATS TRAVEL. Every section carries the confidence, limitations and
 *      assumptions of the analysis behind it into the generated document.
 *
 * Sections the platform cannot derive (conclusions, recommendations) are
 * emitted as prompts telling the author what the section must cover, so the
 * structure is complete while the judgement remains human.
 */

import { CONFIDENCE, confidenceLabel } from "../engineering/index.js";
import { formatDistance, formatDuration, formatNumber } from "../engineering/units.js";
import { runAnalysis } from "./analysis-runner.js";
import {
  getGroupProgress,
  getInstruments,
  getIssueSummary,
  getObservationSummary,
  getRoutes,
  getScenarios,
  getStops,
} from "./queries.js";

/**
 * The sections a Traffix report can contain.
 *
 * `derivable` marks a section the platform can populate from data.
 * `authored` marks one that needs the engineer's judgement — these are
 * generated as a brief with the relevant figures attached, never as a
 * finished conclusion.
 */
export const REPORT_SECTIONS = [
  { key: "executive_summary", title: "Executive summary", authored: true, order: 10 },
  { key: "background", title: "Project background", derivable: true, order: 20 },
  { key: "objectives", title: "Study objectives", derivable: true, order: 30 },
  { key: "study_area", title: "Study area", derivable: true, order: 40 },
  { key: "methodology", title: "Methodology", derivable: true, order: 50 },
  { key: "survey_design", title: "Survey design", derivable: true, order: 60 },
  { key: "sampling", title: "Sampling and coverage", derivable: true, order: 70 },
  { key: "deployment", title: "Team deployment", derivable: true, order: 80 },
  { key: "fieldwork_progress", title: "Fieldwork execution", derivable: true, order: 90 },
  { key: "data_quality", title: "Data quality assessment", derivable: true, order: 100 },
  { key: "demand", title: "Passenger demand analysis", derivable: true, order: 110 },
  { key: "load_profile", title: "Passenger load profiles", derivable: true, order: 120 },
  { key: "od", title: "Origin-destination analysis", derivable: true, order: 130 },
  { key: "traffic", title: "Traffic analysis", derivable: true, order: 140 },
  { key: "speed_delay", title: "Speed and delay analysis", derivable: true, order: 150 },
  { key: "accessibility", title: "Accessibility analysis", derivable: true, order: 160 },
  { key: "route_performance", title: "Route performance", derivable: true, order: 170 },
  { key: "scenarios", title: "Scenario comparison", derivable: true, order: 180 },
  { key: "conclusions", title: "Conclusions", authored: true, order: 190 },
  { key: "recommendations", title: "Recommendations", authored: true, order: 200 },
  { key: "appendices", title: "Appendices", derivable: true, order: 210 },
];

/** Default section selection for a full technical report. */
export const DEFAULT_SECTION_KEYS = REPORT_SECTIONS.map((s) => s.key);

/**
 * Build the report content.
 *
 * @param {string} projectId
 * @param {object} project       the project record
 * @param {string[]} sectionKeys which sections to include
 * @param {object} [options]
 * @returns {Promise<{ sections: object[], warnings: string[] }>}
 */
export async function buildReport(projectId, project, sectionKeys, options = {}) {
  const sections = [];
  const warnings = [];
  const selected = new Set(sectionKeys);

  // Shared context, fetched once.
  const [routes, stops, instruments, progress, obsSummary, issueSummary, scenarios] =
    await Promise.all([
      getRoutes(projectId),
      getStops(projectId),
      getInstruments(projectId),
      getGroupProgress(projectId),
      getObservationSummary(projectId),
      getIssueSummary(projectId),
      getScenarios(projectId),
    ]);

  const ctx = {
    project,
    routes,
    stops,
    instruments,
    progress,
    obsSummary,
    issueSummary,
    scenarios,
    options,
  };

  const add = (key, builder) => {
    if (!selected.has(key)) return;
    const def = REPORT_SECTIONS.find((s) => s.key === key);
    const built = builder();
    if (built) sections.push({ key, heading: def.title, ...built });
  };

  /* --- Narrative sections drawn from project configuration --------------- */

  add("executive_summary", () => authoredBrief({
    prompt:
      "Summarise the study, the principal findings, and the recommendation in no more than one page. Write this last, once the analysis sections are settled.",
    checklist: [
      "What was studied, where, and over what period",
      "The headline demand figures and where demand concentrates",
      "The principal operational finding",
      "The recommendation, and the single most important reason for it",
      "Any material limitation a reader must know before acting on this report",
    ],
  }));

  add("background", () => {
    const academic = project.metadata?.academic;
    const parts = [];

    if (project.description) parts.push(project.description);

    if (academic?.moduleCode) {
      parts.push(
        `This study was carried out under ${academic.moduleCode} ${academic.moduleName ?? ""}, ${academic.programme ?? ""}, academic year ${academic.academicYear ?? ""}, semester ${academic.semester ?? ""}.`.replace(/\s+/g, " ").trim()
      );
    }

    if (project.client_name) {
      parts.push(`The study was undertaken for ${project.client_name}.`);
    }

    return parts.length > 0
      ? { body: parts.join("\n\n") }
      : authoredBrief({
          prompt: "Describe the background to this study: who commissioned it, and what question prompted it.",
        });
  });

  add("objectives", () => {
    if (!project.objectives?.length) {
      return authoredBrief({
        prompt: "State the study objectives. None are recorded against this project.",
      });
    }
    return {
      body: "The study set out to:",
      table: {
        head: ["#", "Objective"],
        rows: project.objectives.map((o, i) => [String(i + 1), o]),
      },
    };
  });

  add("study_area", () => {
    const keyPoints = project.metadata?.keyAccessPoints ?? [];
    const parts = [];

    if (project.study_area_name) {
      parts.push(`The study area is ${project.study_area_name}.`);
    }

    parts.push(
      `The transport network comprises ${formatNumber(routes.length)} route${routes.length === 1 ? "" : "s"} and ${formatNumber(stops.length)} stop${stops.length === 1 ? "" : "s"}.`
    );

    if (keyPoints.length > 0) {
      parts.push(
        `Passenger access is assessed with particular reference to ${listPhrase(keyPoints)}.`
      );
    }

    const unpositioned = stops.filter((s) => s.metadata?.needsPositioning).length;
    if (unpositioned > 0) {
      warnings.push(
        `${unpositioned} stop(s) still hold a placeholder position and are excluded from spatial analysis.`
      );
    }

    return {
      body: parts.join(" "),
      table: {
        head: ["Route", "Name", "Origin", "Destination", "Stops"],
        rows: routes.map((r) => [
          r.route_number,
          r.name,
          r.origin_name ?? "—",
          r.destination_name ?? "—",
          String(stops.filter((s) => s.route_ids?.includes(r.id)).length || "—"),
        ]),
      },
    };
  });

  add("methodology", () => {
    const types = [...new Set(instruments.map((i) => i.survey_type))];
    const parts = [
      `Data were collected using ${formatNumber(instruments.length)} survey instrument${instruments.length === 1 ? "" : "s"} covering ${listPhrase(types.map(humanType))}.`,
      "Observations were recorded on a mobile data collection application that stores each record on the device before upload, so that collection could continue without network connectivity. Each record carries a device-generated identifier which the server treats as an idempotency key, preventing duplicate submission when an upload is retried.",
      "The time at which an observation was made is recorded separately from the time it was uploaded.",
      "All submissions pass automatic quality checks on receipt. Records with unresolved errors are excluded from analysis; raw submitted values are never altered, and any correction is recorded against the original value with a stated reason.",
    ];

    return {
      body: parts.join("\n\n"),
      table: {
        head: ["Survey instrument", "Type", "Questions", "Published"],
        rows: instruments.map((i) => [
          i.title,
          humanType(i.survey_type),
          String(i.survey_questions?.length ?? 0),
          i.is_published ? "Yes" : "No",
        ]),
      },
    };
  });

  add("survey_design", () => {
    if (instruments.length === 0) {
      return authoredBrief({ prompt: "No survey instruments are configured for this project." });
    }

    const rows = [];
    for (const instrument of instruments) {
      for (const q of instrument.survey_questions ?? []) {
        rows.push([
          instrument.title,
          q.label,
          q.question_type,
          q.unit ?? "—",
          q.is_required ? "Required" : "Optional",
        ]);
      }
    }

    return {
      body: "The survey instruments collected the following fields. Required fields had to be completed before a record could be submitted.",
      table: {
        head: ["Instrument", "Field", "Type", "Unit", "Requirement"],
        rows,
      },
    };
  });

  add("sampling", () => {
    const parts = [];

    const periodsObserved = Object.keys(obsSummary.byType).length > 0;
    parts.push(
      `A total of ${formatNumber(obsSummary.total)} observation${obsSummary.total === 1 ? "" : "s"} were submitted, of which ${formatNumber(obsSummary.byStatus.validated ?? 0)} have been validated for analysis.`
    );

    // Stated plainly rather than dressed up as a sampling design.
    const observation = project.metadata?.observation;
    if (observation?.periodTimesConfigured === false) {
      parts.push(
        "The clock times defining each survey period were not configured in the platform, so period attribution rests on the period recorded against each fieldwork task rather than on the observation timestamp."
      );
      warnings.push("Survey period clock times were never configured for this project.");
    }

    parts.push(
      "No sampling expansion factors were applied unless explicitly recorded against individual observations. Where none were recorded, interview counts are reported as counts of interviews and not as estimates of total travel."
    );

    return {
      body: parts.join("\n\n"),
      table: {
        head: ["Survey type", "Observations submitted"],
        rows: Object.entries(obsSummary.byType).map(([type, count]) => [
          humanType(type),
          formatNumber(count),
        ]),
      },
    };
  });

  add("deployment", () => {
    if (progress.groups.length === 0) {
      return authoredBrief({ prompt: "No survey teams are configured for this project." });
    }

    return {
      body: `Fieldwork was carried out by ${formatNumber(progress.groups.length)} team${progress.groups.length === 1 ? "" : "s"}.`,
      table: {
        head: ["Team", "Route", "Members", "Planned size", "Tasks"],
        rows: progress.groups.map((g) => [
          g.label ?? g.name,
          g.routes.map((r) => r.route_number).join(", ") || "—",
          String(g.memberCount),
          g.plannedSize !== null ? String(g.plannedSize) : "—",
          String(g.taskCount),
        ]),
      },
    };
  });

  add("fieldwork_progress", () => {
    const totalSubmitted = progress.groups.reduce((a, g) => a + g.submittedCount, 0);
    const totalTasks = progress.groups.reduce((a, g) => a + g.taskCount, 0);
    const complete = progress.groups.reduce((a, g) => a + g.tasksComplete, 0);

    return {
      body: `${formatNumber(complete)} of ${formatNumber(totalTasks)} fieldwork tasks were completed, producing ${formatNumber(totalSubmitted)} submitted observations.`,
      table: {
        head: ["Team", "Tasks", "Complete", "Submitted", "Target"],
        rows: progress.groups.map((g) => [
          g.name,
          String(g.taskCount),
          String(g.tasksComplete),
          String(g.submittedCount),
          g.targetCount !== null ? String(g.targetCount) : "not set",
        ]),
      },
    };
  });

  add("data_quality", () => {
    const parts = [
      `Of ${formatNumber(obsSummary.total)} submitted observations, ${formatNumber(obsSummary.byStatus.validated ?? 0)} were validated, ${formatNumber(obsSummary.byStatus.corrected ?? 0)} were corrected, ${formatNumber(obsSummary.byStatus.rejected ?? 0)} were rejected and ${formatNumber(obsSummary.byStatus.raw ?? 0)} remain unreviewed.`,
    ];

    if (issueSummary.open > 0) {
      parts.push(
        `${formatNumber(issueSummary.open)} data quality issue${issueSummary.open === 1 ? "" : "s"} remain${issueSummary.open === 1 ? "s" : ""} open, of which ${formatNumber(issueSummary.errors)} are errors that exclude the affected records from analysis.`
      );
    } else {
      parts.push("No data quality issues remain open.");
    }

    if (obsSummary.offlineCount > 0) {
      parts.push(
        `${formatNumber(obsSummary.offlineCount)} observation${obsSummary.offlineCount === 1 ? " was" : "s were"} collected without network connectivity and uploaded subsequently.`
      );
    }

    const rows = Object.entries(issueSummary.byRule ?? {})
      .sort((a, b) => b[1] - a[1])
      .map(([rule, count]) => [rule, formatNumber(count)]);

    return {
      body: parts.join("\n\n"),
      table: rows.length > 0 ? { head: ["Quality rule", "Open issues"], rows } : null,
    };
  });

  /* --- Analysis sections -------------------------------------------------- */

  if (selected.has("demand")) {
    const result = await runAnalysis(projectId, "boarding_alighting", options);
    sections.push({
      key: "demand",
      heading: "Passenger demand analysis",
      ...demandSection(result),
      result,
    });
  }

  if (selected.has("load_profile")) {
    const result = await runAnalysis(projectId, "passenger_load", options);
    sections.push({
      key: "load_profile",
      heading: "Passenger load profiles",
      ...loadSection(result),
      result,
    });
  }

  if (selected.has("od")) {
    const result = await runAnalysis(projectId, "od_matrix", options);
    sections.push({
      key: "od",
      heading: "Origin-destination analysis",
      ...odSection(result),
      result,
    });
  }

  if (selected.has("traffic")) {
    const result = await runAnalysis(projectId, "traffic_volume", options);
    sections.push({
      key: "traffic",
      heading: "Traffic analysis",
      ...trafficSection(result),
      result,
    });
  }

  if (selected.has("speed_delay")) {
    const result = await runAnalysis(projectId, "speed_delay", options);
    sections.push({
      key: "speed_delay",
      heading: "Speed and delay analysis",
      ...speedSection(result),
      result,
    });
  }

  if (selected.has("accessibility")) {
    const result = await runAnalysis(projectId, "accessibility", options);
    sections.push({
      key: "accessibility",
      heading: "Accessibility analysis",
      ...accessibilitySection(result),
      result,
    });
  }

  if (selected.has("route_performance") && routes.length > 0) {
    const result = await runAnalysis(projectId, "route_performance", {
      ...options,
      routeIds: [routes[0].id],
    });
    sections.push({
      key: "route_performance",
      heading: `Route performance — Route ${routes[0].route_number}`,
      ...routePerformanceSection(result),
      result,
    });
  }

  add("scenarios", () => {
    if (scenarios.length < 2) {
      return {
        body: "Scenario comparison is not included: fewer than two scenarios are defined for this project. A comparison requires a baseline and at least one alternative.",
      };
    }
    return {
      body:
        "The scenarios below were evaluated against the same observation pool. Traffix reports which option leads on each individual metric and states the trade-offs between them; it does not nominate a preferred option, because the weighting between passenger access and operational efficiency is a policy judgement for the project team.",
      table: {
        head: ["Scenario", "Code", "Baseline", "Description"],
        rows: scenarios.map((s) => [
          s.name,
          s.code ?? "—",
          s.is_baseline ? "Yes" : "No",
          s.description ?? "—",
        ]),
      },
    };
  });

  add("conclusions", () => authoredBrief({
    prompt:
      "State what the evidence in this report shows. Confine this section to findings supported by the figures above; anything that goes further belongs in Recommendations, labelled as judgement.",
    checklist: [
      "The demand pattern observed, and where it concentrates",
      "How the alignments compared on journey time and on access",
      "What the data cannot settle, and why",
    ],
  }));

  add("recommendations", () => authoredBrief({
    prompt:
      "Set out prioritised, evidence-based recommendations and the steps to implement them. For each, cite the finding it rests on, and state the trade-off being accepted.",
    checklist: [
      "Each recommendation names the evidence supporting it",
      "Each states what is gained and what is given up",
      "Implementation steps are specific enough to act on",
      "Any recommendation resting on an assumption rather than a measurement says so",
    ],
  }));

  add("appendices", () => ({
    body:
      "The following material supports this report and is available from the Traffix project record: the validated observation dataset, the raw observation dataset with review status, the correction log, the survey instruments as configured, and the network definition as GeoJSON.",
    table: {
      head: ["Appendix", "Content"],
      rows: [
        ["A", "Validated observation dataset (CSV / XLSX)"],
        ["B", "Raw observation dataset including rejected records"],
        ["C", "Correction log — every change to a submitted value with its reason"],
        ["D", "Survey instruments and question definitions"],
        ["E", "Transport network — routes, alignments and stops (GeoJSON)"],
        ["F", "Analysis run records with method references and source observations"],
      ],
    },
  }));

  sections.sort(
    (a, b) =>
      (REPORT_SECTIONS.find((s) => s.key === a.key)?.order ?? 999) -
      (REPORT_SECTIONS.find((s) => s.key === b.key)?.order ?? 999)
  );

  return { sections, warnings };
}

/* -------------------------------------------------------------------------- */
/* Analysis section builders                                                  */
/* -------------------------------------------------------------------------- */

function insufficientSection(result, what) {
  return {
    body: `${what} is not reported. ${result.limitations[0] ?? "Insufficient data."}`,
  };
}

function demandSection(result) {
  if (result.confidence === CONFIDENCE.INSUFFICIENT) {
    return insufficientSection(result, "Passenger demand analysis");
  }

  const { totals, byStop, byPeriod } = result.data;
  const top = byStop.slice().sort((a, b) => b.boardings - a.boardings)[0];

  const parts = [
    `A total of ${formatNumber(totals.boardings)} boardings and ${formatNumber(totals.alightings)} alightings were observed across ${formatNumber(totals.stopCount)} stops${totals.runCount ? ` on ${formatNumber(totals.runCount)} vehicle runs` : ""}.`,
  ];

  if (top) {
    parts.push(
      `The highest observed boarding activity was at ${top.stopName ?? top.stopCode}, with ${formatNumber(top.boardings)} boardings${top.boardingShare !== null ? ` — ${(top.boardingShare * 100).toFixed(1)}% of all boardings observed` : ""}.`
    );
  }

  if (byPeriod.length > 1) {
    const busiest = byPeriod.slice().sort((a, b) => b.boardings - a.boardings)[0];
    parts.push(
      `By survey period, the greatest observed demand was in the ${String(busiest.period ?? "unrecorded").replace(/_/g, " ")} period, with ${formatNumber(busiest.boardings)} boardings.`
    );
  }

  parts.push(
    `These figures are counts of observed passengers under the stated filters. They are not expanded to represent total corridor travel, as no sampling rate was recorded.`
  );

  return {
    body: parts.join("\n\n"),
    table: {
      head: ["Seq", "Stop", "Boardings", "Alightings", "Net", "Share"],
      rows: byStop.slice(0, 30).map((s) => [
        s.stopSequence !== null ? String(s.stopSequence) : "—",
        s.stopName ?? s.stopCode ?? "—",
        formatNumber(s.boardings),
        formatNumber(s.alightings),
        `${s.netFlow > 0 ? "+" : ""}${formatNumber(s.netFlow)}`,
        s.boardingShare !== null ? `${(s.boardingShare * 100).toFixed(1)}%` : "—",
      ]),
    },
  };
}

function loadSection(result) {
  if (result.confidence === CONFIDENCE.INSUFFICIENT) {
    return insufficientSection(result, "Passenger load profile analysis");
  }

  const { peak, runCount, absoluteRunCount, initialLoadBasisCounts, aggregateProfile } =
    result.data;

  const parts = [
    `Load profiles were constructed for ${formatNumber(runCount)} vehicle run${runCount === 1 ? "" : "s"} using the continuity relation L(i) = L(i-1) + B(i) − A(i).`,
  ];

  parts.push(
    `The initial on-board load was directly measured on ${initialLoadBasisCounts.observed} run(s) and inferred as zero on ${initialLoadBasisCounts.terminusInferred} run(s) that began at a route terminus. On ${initialLoadBasisCounts.unknown} run(s) it could not be established.`
  );

  if (peak.isLowerBound) {
    parts.push(
      `No run has an established initial load, so no absolute peak load can be reported. The highest computed value is ${formatNumber(peak.lowerBoundPeakLoad)} passengers, which is a LOWER BOUND: actual loads are higher by the unknown number of passengers already aboard when observation began. This figure must not be used to size vehicle capacity.`
    );
  } else if (peak.observedPeakLoad !== null) {
    parts.push(
      `The observed peak load was ${formatNumber(peak.observedPeakLoad)} passengers${peak.peakStop ? `, occurring at ${peak.peakStop.stopName ?? peak.peakStop.stopCode}` : ""}.${peak.loadFactorAtPeak !== null ? ` This represents ${(peak.loadFactorAtPeak * 100).toFixed(0)}% of the recorded vehicle capacity.` : ""}`
    );
    if (absoluteRunCount < runCount) {
      parts.push(
        `This figure is drawn from the ${absoluteRunCount} run(s) with an established initial load. Runs with an unknown initial load are excluded from the absolute profile.`
      );
    }
  }

  return {
    body: parts.join("\n\n"),
    table:
      aggregateProfile.length > 0
        ? {
            head: ["Seq", "Stop", "Mean boardings", "Mean alightings", "Mean load", "Max load"],
            rows: aggregateProfile.map((p) => [
              String(p.stopSequence),
              p.stopName ?? p.stopCode ?? "—",
              formatNumber(p.meanBoardings, { dp: 1 }),
              formatNumber(p.meanAlightings, { dp: 1 }),
              formatNumber(p.meanLoad, { dp: 1 }),
              formatNumber(p.maxLoad),
            ]),
          }
        : null,
  };
}

function odSection(result) {
  if (result.confidence === CONFIDENCE.INSUFFICIENT) {
    return insufficientSection(result, "Origin-destination analysis");
  }

  const { totals, topMovements, weighted, basis, tripCharacteristics } = result.data;

  const parts = [
    `${formatNumber(totals.interviews)} passenger interview${totals.interviews === 1 ? "" : "s"} were coded to ${basis === "stop" ? "surveyed stops" : basis === "zone" ? "analysis zones" : "reported place names"}, producing ${formatNumber(totals.cellCount)} distinct origin-destination pairs across ${formatNumber(totals.originCount)} origins and ${formatNumber(totals.destinationCount)} destinations.`,
  ];

  if (!weighted) {
    parts.push(
      "The matrix reports interview counts. It is not expanded to represent total corridor travel, as no sampling rate was recorded for this survey."
    );
  }

  if (totals.uncoded > 0) {
    parts.push(
      `${formatNumber(totals.uncoded)} interview(s) could not be coded on this basis and are excluded from the matrix.`
    );
  }

  if (tripCharacteristics.accessWalkM.n > 0) {
    parts.push(
      `Reported access walking distance averaged ${formatNumber(tripCharacteristics.accessWalkM.mean, { dp: 0 })} m, with an 85th percentile of ${formatNumber(tripCharacteristics.accessWalkM.p85, { dp: 0 })} m across ${tripCharacteristics.accessWalkM.n} responses.`
    );
  }

  return {
    body: parts.join("\n\n"),
    table: {
      head: ["Origin", "Destination", weighted ? "Trips" : "Interviews", "Share"],
      rows: topMovements.map((c) => [
        c.originLabel,
        c.destinationLabel,
        formatNumber(c.trips, { dp: weighted ? 1 : 0 }),
        c.share !== null ? `${(c.share * 100).toFixed(1)}%` : "—",
      ]),
    },
  };
}

function trafficSection(result) {
  if (result.confidence === CONFIDENCE.INSUFFICIENT) {
    return insufficientSection(result, "Traffic volume analysis");
  }

  const { totals, peakHour, composition, directionalSplit } = result.data;

  const parts = [
    `${formatNumber(totals.totalVehicles)} vehicles were counted over ${formatNumber(totals.observedMinutes)} minutes of observation across ${formatNumber(totals.intervalCount)} counting intervals.`,
  ];

  if (peakHour) {
    parts.push(
      `The peak hour commenced at ${new Date(peakHour.startTime).toISOString().slice(11, 16)} with a volume of ${formatNumber(peakHour.volume)} vehicles. The peak hour factor is ${peakHour.peakHourFactor?.toFixed(2) ?? "—"}, derived from a busiest ${peakHour.subIntervalMinutes}-minute interval of ${formatNumber(peakHour.peakSubInterval)} vehicles.`
    );
  } else {
    parts.push(
      "No peak hour is reported: the counting intervals do not form a continuous 60-minute block."
    );
  }

  if (directionalSplit) {
    parts.push(
      `The directional split favours the ${String(directionalSplit.heavierDirection).replace(/_/g, " ")} direction, which carries ${(directionalSplit.heavierShare * 100).toFixed(0)}% of counted traffic.`
    );
  }

  return {
    body: parts.join("\n\n"),
    table:
      composition.length > 0
        ? {
            head: ["Vehicle class", "Count", "Share"],
            rows: composition.map((c) => [
              c.vehicleClass,
              formatNumber(c.count),
              c.share !== null ? `${(c.share * 100).toFixed(1)}%` : "—",
            ]),
          }
        : null,
  };
}

function speedSection(result) {
  if (result.confidence === CONFIDENCE.INSUFFICIENT) {
    return insufficientSection(result, "Speed and delay analysis");
  }

  const { totals, bySegment, byAlignment, referenceSpeedKph } = result.data;

  const parts = [
    `${formatNumber(totals.runCount)} end-to-end travel-time run${totals.runCount === 1 ? "" : "s"} were recorded over ${formatNumber(totals.segmentCount)} segments.`,
  ];

  if (totals.meanJourneyTimeS !== null) {
    parts.push(
      `Mean journey time was ${formatDuration(totals.meanJourneyTimeS)}, with an 85th percentile of ${formatDuration(totals.p85JourneyTimeS)}. Mean journey speed, computed from total distance over total time, was ${formatNumber(totals.meanJourneySpeedKph, { dp: 1 })} km/h.`
    );
  }

  if (totals.totalObservedDelayS > 0) {
    parts.push(
      `Total observed stopped time across all runs was ${formatDuration(totals.totalObservedDelayS)}.`
    );
  }

  if (!referenceSpeedKph) {
    parts.push(
      "Delay relative to free-flow conditions is not reported. That calculation requires a reference speed, and none was supplied with an attributable source. Only directly observed stopped time and itemised delay causes are presented."
    );
  }

  const alignmentRows = byAlignment.filter((a) => a.alignmentId);
  if (alignmentRows.length > 1) {
    parts.push(
      "Journey times by alignment are compared below. This is the operational component of the alignment comparison; the access component is addressed in the accessibility analysis."
    );
  }

  return {
    body: parts.join("\n\n"),
    table:
      alignmentRows.length > 1
        ? {
            head: ["Alignment", "Runs", "Mean journey time", "85th percentile", "Mean speed"],
            rows: alignmentRows.map((a) => [
              a.alignmentName ?? "—",
              String(a.runCount),
              a.meanJourneyTimeS !== null ? formatDuration(a.meanJourneyTimeS) : "—",
              a.p85JourneyTimeS !== null ? formatDuration(a.p85JourneyTimeS) : "—",
              a.meanJourneySpeedKph !== null
                ? `${formatNumber(a.meanJourneySpeedKph, { dp: 1 })} km/h`
                : "—",
            ]),
          }
        : {
            head: ["Segment", "Runs", "Mean travel time", "Mean speed"],
            rows: bySegment.slice(0, 25).map((s) => [
              s.segmentName ?? s.segmentCode ?? "—",
              String(s.runCount),
              formatDuration(s.meanTravelTimeS),
              s.meanJourneySpeedKph !== null
                ? `${formatNumber(s.meanJourneySpeedKph, { dp: 1 })} km/h`
                : "—",
            ]),
          },
  };
}

function accessibilitySection(result) {
  if (result.confidence === CONFIDENCE.INSUFFICIENT) {
    return insufficientSection(result, "Accessibility analysis");
  }

  const { radiusM, coverage, stopSpacing, population, byCorridorSide } = result.data;

  const parts = [
    `Stop catchments were assessed at a ${formatNumber(radiusM, { dp: 0 })} m radius around ${formatNumber(coverage.stopCount)} stops.`,
    "IMPORTANT: these catchments are straight-line (Euclidean) radii, not pedestrian-network walking distances. The area genuinely reachable on foot is smaller, and substantially smaller where terrain, watercourses or the absence of a crossing force a detour. No routable pedestrian network was available for this study area.",
  ];

  if (stopSpacing.meanSpacingM !== null) {
    parts.push(
      `Mean spacing between consecutive stops along the route is ${formatDistance(stopSpacing.meanSpacingM)}, ranging from ${formatDistance(stopSpacing.minSpacingM)} to ${formatDistance(stopSpacing.maxSpacingM)}.`
    );
  }

  if (population.reportable) {
    parts.push(
      `${formatNumber(population.populationServed)} people reside in zones whose centroid falls within a stop catchment, representing ${population.coverageShare !== null ? `${(population.coverageShare * 100).toFixed(0)}%` : "an unknown proportion"} of the population in zones with a cited figure. ${population.method}`
    );
  } else {
    parts.push(
      "Population coverage is not reported: no analysis zone carries a population figure together with a source citation."
    );
  }

  return {
    body: parts.join("\n\n"),
    table:
      byCorridorSide.length > 1
        ? {
            head: [
              "Corridor side",
              "Stops",
              "With shelter",
              "Step-free",
              "Mean distance to other side",
            ],
            rows: byCorridorSide.map((c) => [
              String(c.corridorSide).replace(/_/g, " "),
              String(c.stopCount),
              String(c.stopsWithShelter),
              String(c.stopsStepFree),
              c.meanDistanceToOtherSideM !== null
                ? formatDistance(c.meanDistanceToOtherSideM)
                : "—",
            ]),
          }
        : null,
  };
}

function routePerformanceSection(result) {
  if (result.confidence === CONFIDENCE.INSUFFICIENT) {
    return insufficientSection(result, "Route performance analysis");
  }

  const { route, indicators, indicatorAvailability } = result.data;

  const rows = Object.entries(indicators)
    .filter(([, ind]) => ind.available)
    .map(([key, ind]) => [
      key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()),
      typeof ind.value === "number" ? formatNumber(ind.value, { dp: 2 }) : String(ind.value),
      ind.unit,
      ind.basis,
    ]);

  return {
    body: `Performance indicators for Route ${route.routeNumber} (${route.name}). ${indicatorAvailability.available} of ${indicatorAvailability.total} indicators could be computed from the data collected. No composite score is reported: the indicators measure different things, and weighting them against one another is a policy judgement rather than a calculation.`,
    table: { head: ["Indicator", "Value", "Unit", "Basis"], rows },
  };
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * An authored section: a brief for the engineer, not a generated conclusion.
 *
 * Traffix will not write a finding or a recommendation. What it provides is
 * the structure and a checklist of what the section must cover.
 */
function authoredBrief({ prompt, checklist = [] }) {
  const lines = [
    `[TO BE WRITTEN BY THE AUTHOR]`,
    "",
    prompt,
  ];

  if (checklist.length > 0) {
    lines.push("", "This section should cover:");
    for (const item of checklist) lines.push(`  • ${item}`);
  }

  lines.push(
    "",
    "Traffix does not generate findings or recommendations. The figures in this report are computed from the field data; their interpretation is the engineer's."
  );

  return { body: lines.join("\n"), authored: true };
}

function humanType(type) {
  return String(type)
    .replace(/_/g, " ")
    .replace(/^./, (c) => c.toUpperCase());
}

function listPhrase(items) {
  const list = items.filter(Boolean);
  if (list.length === 0) return "none";
  if (list.length === 1) return list[0];
  if (list.length === 2) return `${list[0]} and ${list[1]}`;
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}
