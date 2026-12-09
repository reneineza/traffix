/**
 * Shared result envelope for every Traffix engineering calculation.
 *
 * Product rule this file enforces
 * -------------------------------
 * An incomplete calculation must never be presented as a complete measurement.
 * Rather than leaving each analysis module to remember that, every module
 * returns an `AnalysisResult` built here, which carries:
 *
 *   confidence   how far the numbers can be trusted
 *   limitations  machine-detected caveats, in plain English
 *   assumptions  values that were supplied rather than observed
 *   provenance   the observation ids behind the result, and what was excluded
 *   methodRef    module identifier + version, so a stored result stays readable
 *                after the methodology changes
 *
 * The UI and the report generator both read these fields; nothing is allowed
 * to render a metric without the qualifier that came with it.
 */

/**
 * Confidence levels, in descending order of strength.
 *
 *  measured      — derived entirely from validated field observations
 *  partial       — some required inputs were absent, so scope is reduced
 *                  (e.g. 3 of 12 stops had no count)
 *  estimated     — depends on a stated assumption rather than an observation
 *                  (e.g. distance taken from route geometry, not an odometer)
 *  insufficient  — not enough data to report a defensible value at all
 */
export const CONFIDENCE = {
  MEASURED: "measured",
  PARTIAL: "partial",
  ESTIMATED: "estimated",
  INSUFFICIENT: "insufficient",
};

const CONFIDENCE_RANK = {
  [CONFIDENCE.MEASURED]: 3,
  [CONFIDENCE.PARTIAL]: 2,
  [CONFIDENCE.ESTIMATED]: 1,
  [CONFIDENCE.INSUFFICIENT]: 0,
};

/**
 * Combine several confidence levels, taking the weakest. A result is only as
 * trustworthy as its least trustworthy input.
 */
export function weakestConfidence(...levels) {
  const valid = levels.filter((l) => l in CONFIDENCE_RANK);
  if (valid.length === 0) return CONFIDENCE.INSUFFICIENT;
  return valid.reduce((worst, current) =>
    CONFIDENCE_RANK[current] < CONFIDENCE_RANK[worst] ? current : worst
  );
}

/** True when the level is strong enough to publish without a caveat banner. */
export function isReportable(level) {
  return level === CONFIDENCE.MEASURED || level === CONFIDENCE.PARTIAL;
}

export function confidenceLabel(level) {
  switch (level) {
    case CONFIDENCE.MEASURED:
      return "Measured";
    case CONFIDENCE.PARTIAL:
      return "Partial data";
    case CONFIDENCE.ESTIMATED:
      return "Estimated";
    case CONFIDENCE.INSUFFICIENT:
      return "Insufficient data";
    default:
      return "Unknown";
  }
}

/**
 * Build an analysis result.
 *
 * @param {object}   spec
 * @param {string}   spec.methodRef      e.g. 'passenger_load@1.0.0'
 * @param {string}   spec.kind           analysis_kind enum value
 * @param {object}   spec.data           the computed payload (module-specific)
 * @param {string}  [spec.confidence]
 * @param {string[]}[spec.limitations]   plain-English caveats
 * @param {object}  [spec.assumptions]   { name: { value, unit, source } }
 * @param {object}  [spec.provenance]    { observationIds, includedCount, excludedCount, excludedReasons }
 * @param {object}  [spec.filters]       the filter set applied to the pool
 */
export function makeResult({
  methodRef,
  kind,
  data,
  confidence = CONFIDENCE.MEASURED,
  limitations = [],
  assumptions = {},
  provenance = {},
  filters = {},
}) {
  if (!methodRef) {
    throw new Error("makeResult: methodRef is required for traceability");
  }
  return {
    methodRef,
    kind,
    data,
    confidence,
    limitations: [...limitations],
    assumptions: { ...assumptions },
    provenance: {
      observationIds: [],
      includedCount: 0,
      excludedCount: 0,
      excludedReasons: {},
      ...provenance,
    },
    filters: { ...filters },
    computedAt: new Date().toISOString(),
  };
}

/**
 * Result shorthand for "we cannot answer this question with the data present".
 * Returning this rather than zeroes is deliberate: a chart of zeroes reads as a
 * finding, whereas this renders as an explicit empty state.
 */
export function insufficientResult({
  methodRef,
  kind,
  reason,
  filters = {},
  data = null,
  provenance = {},
}) {
  // Provenance is carried even here. "Nothing could be computed" is itself a
  // finding, and the reviewer needs to see what was set aside and why —
  // typically that every observation was still awaiting review.
  return makeResult({
    methodRef,
    kind,
    data,
    confidence: CONFIDENCE.INSUFFICIENT,
    limitations: [reason],
    filters,
    provenance,
  });
}

/**
 * Record an assumption on a result. Every assumption needs a source so a
 * reader can judge it; `source` defaults to a marker that makes an
 * undocumented assumption visible rather than invisible.
 */
export function withAssumption(result, name, { value, unit = null, source = "Supplied by user; no source recorded" }) {
  return {
    ...result,
    assumptions: {
      ...result.assumptions,
      [name]: { value, unit, source },
    },
  };
}

/** Append a limitation, keeping the list free of duplicates. */
export function withLimitation(result, text) {
  if (!text || result.limitations.includes(text)) return result;
  return { ...result, limitations: [...result.limitations, text] };
}

/**
 * Observation statuses that an analysis may draw on.
 *
 * Only `validated` and `corrected` records are admitted by default: a raw
 * submission has not been reviewed, and a flagged one has an open quality
 * issue. Callers may widen this (for a provisional look at incoming data)
 * but the result then carries a limitation saying so.
 */
export const ANALYSIS_READY_STATUSES = ["validated", "corrected"];
export const PROVISIONAL_STATUSES = ["validated", "corrected", "raw", "flagged"];

/**
 * Split an observation pool into the rows an analysis may use and the rows it
 * must set aside, with the reason for each exclusion. The returned
 * `provenance` block is what gets written to `analysis_runs`.
 */
export function partitionObservations(observations, { statuses = ANALYSIS_READY_STATUSES } = {}) {
  const included = [];
  const excludedReasons = {};
  let excludedCount = 0;

  for (const obs of observations) {
    const status = obs.status ?? "raw";
    if (!statuses.includes(status)) {
      const key = `status:${status}`;
      excludedReasons[key] = (excludedReasons[key] ?? 0) + 1;
      excludedCount += 1;
      continue;
    }
    included.push(obs);
  }

  return {
    included,
    provenance: {
      observationIds: included.map((o) => o.observation_id ?? o.id).filter(Boolean),
      includedCount: included.length,
      excludedCount,
      excludedReasons,
    },
  };
}

/**
 * Standard limitation text for a provisional analysis, so the wording is
 * identical everywhere it appears.
 */
export function provisionalLimitation(rawCount, flaggedCount) {
  const parts = [];
  if (rawCount > 0) parts.push(`${rawCount} unreviewed`);
  if (flaggedCount > 0) parts.push(`${flaggedCount} with open quality issues`);
  if (parts.length === 0) return null;
  return `This analysis includes ${parts.join(" and ")} observation(s). Figures are provisional until the data review is complete.`;
}
