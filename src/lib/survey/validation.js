/**
 * Survey answer validation.
 *
 * This module runs in three places with identical behaviour:
 *   1. In the field form, as the surveyor types (immediate feedback).
 *   2. Before an observation enters the offline queue (so a record that cannot
 *      possibly be accepted is caught while the surveyor is still standing at
 *      the stop, rather than failing silently hours later).
 *   3. On the server, in `submit_observation` and `run_observation_checks`.
 *
 * Sharing one implementation is what keeps those three in agreement. The
 * database rules in the `submission_rpc` migration are the authority; they mirror
 * them so the surveyor is not sent away with a record that will be rejected.
 *
 * ERRORS vs WARNINGS
 * ------------------
 * An `error` blocks submission: the record is incomplete or internally
 * contradictory in a way that would corrupt an analysis.
 *
 * A `warning` does not block submission. It flags a value that is unusual but
 * could be real. A surveyor watching an unusually busy stop must be able to
 * record what they actually saw; the warning travels with the record for a
 * reviewer to consider. Blocking on a warning would push people into entering
 * a plausible-looking fiction, which is worse than an outlier.
 */

import { toNumber } from "../engineering/units.js";
import { isQuestionVisible, orderQuestions } from "./schema.js";

export const SEVERITY = {
  ERROR: "error",
  WARNING: "warning",
};

/** A single validation finding. */
function finding(severity, code, fieldPath, message, details = {}) {
  return { severity, code, fieldPath, message, details };
}

/* -------------------------------------------------------------------------- */
/* Per-question validation                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Validate one answer against its question definition.
 *
 * @param {object} question  a survey_questions row
 * @param {*}      value     the submitted answer
 * @returns {object[]} findings
 */
export function validateAnswer(question, value) {
  const out = [];
  const code = question.code;
  const path = `answers.${code}`;
  const label = question.label ?? code;
  const type = question.question_type ?? question.questionType;
  const rules = question.validation ?? {};
  const required = question.is_required ?? question.isRequired ?? false;

  const isBlank =
    value === null ||
    value === undefined ||
    value === "" ||
    (Array.isArray(value) && value.length === 0);

  if (isBlank) {
    if (required) {
      out.push(
        finding(
          SEVERITY.ERROR,
          "MISSING_REQUIRED",
          path,
          `"${label}" is required.`,
          { questionCode: code }
        )
      );
    }
    // Nothing further to check on an empty optional answer. Note that a blank
    // is NOT coerced to zero: "not answered" and "zero" are different facts.
    return out;
  }

  switch (type) {
    case "integer":
    case "counter": {
      const n = toNumber(value);
      if (n === null) {
        out.push(
          finding(SEVERITY.ERROR, "NOT_A_NUMBER", path, `"${label}" must be a number.`)
        );
        break;
      }
      if (!Number.isInteger(n)) {
        out.push(
          finding(
            SEVERITY.ERROR,
            "NOT_AN_INTEGER",
            path,
            `"${label}" must be a whole number.`,
            { value: n }
          )
        );
      }
      out.push(...rangeFindings(n, rules, path, label));
      break;
    }

    case "decimal":
    case "duration_seconds": {
      const n = toNumber(value);
      if (n === null) {
        out.push(
          finding(SEVERITY.ERROR, "NOT_A_NUMBER", path, `"${label}" must be a number.`)
        );
        break;
      }
      out.push(...rangeFindings(n, rules, path, label));
      break;
    }

    case "text":
    case "long_text": {
      const s = String(value);
      if (rules.maxLength && s.length > rules.maxLength) {
        out.push(
          finding(
            SEVERITY.ERROR,
            "TOO_LONG",
            path,
            `"${label}" must be ${rules.maxLength} characters or fewer.`
          )
        );
      }
      if (rules.pattern) {
        try {
          if (!new RegExp(rules.pattern).test(s)) {
            out.push(
              finding(
                SEVERITY.ERROR,
                "PATTERN_MISMATCH",
                path,
                `"${label}" is not in the expected format.`
              )
            );
          }
        } catch {
          // An invalid pattern in the instrument configuration must not block a
          // field submission; the configuration error is the manager's to fix.
        }
      }
      break;
    }

    case "single_select": {
      const allowed = (question.options ?? []).map((o) => String(o.value));
      if (allowed.length > 0 && !allowed.includes(String(value))) {
        out.push(
          finding(
            SEVERITY.ERROR,
            "VALUE_NOT_ALLOWED",
            path,
            `"${String(value)}" is not one of the permitted answers for "${label}".`,
            { allowed }
          )
        );
      }
      break;
    }

    case "multi_select": {
      const allowed = (question.options ?? []).map((o) => String(o.value));
      const values = Array.isArray(value) ? value : [value];
      const bad = values.filter((v) => allowed.length > 0 && !allowed.includes(String(v)));
      if (bad.length > 0) {
        out.push(
          finding(
            SEVERITY.ERROR,
            "VALUE_NOT_ALLOWED",
            path,
            `Some answers to "${label}" are not permitted: ${bad.join(", ")}.`,
            { allowed, rejected: bad }
          )
        );
      }
      break;
    }

    case "boolean": {
      if (typeof value !== "boolean" && !["true", "false", "0", "1"].includes(String(value))) {
        out.push(
          finding(SEVERITY.ERROR, "NOT_A_BOOLEAN", path, `"${label}" must be yes or no.`)
        );
      }
      break;
    }

    case "time": {
      if (!/^\d{2}:\d{2}(:\d{2})?$/.test(String(value))) {
        out.push(
          finding(SEVERITY.ERROR, "BAD_TIME", path, `"${label}" must be a time, e.g. 07:45.`)
        );
      }
      break;
    }

    case "date":
    case "datetime": {
      if (Number.isNaN(new Date(value).getTime())) {
        out.push(
          finding(SEVERITY.ERROR, "BAD_DATE", path, `"${label}" is not a valid date.`)
        );
      }
      break;
    }

    case "stop_reference":
    case "zone_reference": {
      if (!isUuid(String(value))) {
        out.push(
          finding(
            SEVERITY.ERROR,
            "BAD_REFERENCE",
            path,
            `"${label}" must be a selection from the list.`
          )
        );
      }
      break;
    }

    case "geopoint": {
      const point = typeof value === "object" ? value : null;
      const lon = toNumber(point?.lon ?? point?.longitude);
      const lat = toNumber(point?.lat ?? point?.latitude);
      if (lon === null || lat === null) {
        out.push(
          finding(SEVERITY.ERROR, "BAD_COORDS", path, `"${label}" has no usable coordinates.`)
        );
      } else if (lon < -180 || lon > 180 || lat < -90 || lat > 90) {
        out.push(
          finding(
            SEVERITY.ERROR,
            "COORDS_OUT_OF_RANGE",
            path,
            `"${label}" is outside the valid range of longitude and latitude.`,
            { lon, lat }
          )
        );
      }
      break;
    }

    default:
      break;
  }

  return out;
}

function rangeFindings(n, rules, path, label) {
  const out = [];
  if (rules.min !== undefined && n < rules.min) {
    out.push(
      finding(
        SEVERITY.ERROR,
        "BELOW_MINIMUM",
        path,
        `"${label}" cannot be less than ${rules.min}.`,
        { value: n, min: rules.min }
      )
    );
  }
  if (rules.max !== undefined && n > rules.max) {
    // Above a configured maximum is a WARNING, not an error: the limit is a
    // plausibility guide, and a surveyor must be able to record a genuine
    // surge. The record carries the flag for review.
    out.push(
      finding(
        SEVERITY.WARNING,
        "ABOVE_EXPECTED_MAXIMUM",
        path,
        `"${label}" is higher than the expected maximum of ${rules.max}. Please confirm this is what you counted.`,
        { value: n, max: rules.max }
      )
    );
  }
  return out;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isUuid(s) {
  return UUID_RE.test(s);
}

/* -------------------------------------------------------------------------- */
/* Cross-field rules                                                          */
/* -------------------------------------------------------------------------- */

/**
 * Rules that involve more than one field, by survey type. These mirror the
 * server checks in `run_observation_checks`.
 *
 * @param {string} surveyType
 * @param {object} payload   the typed payload (camelCase keys)
 * @param {object} context   { routeStops, firstStopSequence, ... }
 */
export function validateCrossField(surveyType, payload = {}, context = {}) {
  const out = [];

  if (surveyType === "boarding_alighting") {
    const boardings = toNumber(payload.boardings);
    const alightings = toNumber(payload.alightings);
    const observedLoad = toNumber(payload.observedLoad);
    const arrivingLoad = toNumber(payload.arrivingLoad);

    // A directly observed load cannot be smaller than the number who boarded.
    if (observedLoad !== null && boardings !== null && observedLoad < boardings) {
      out.push(
        finding(
          SEVERITY.ERROR,
          "LOAD_BELOW_BOARDINGS",
          "payload.observedLoad",
          `You recorded ${observedLoad} passengers on board but ${boardings} boarding here. The load after the stop cannot be less than the number who just boarded.`,
          { observedLoad, boardings }
        )
      );
    }

    // Cannot alight more passengers than arrived.
    if (arrivingLoad !== null && alightings !== null && alightings > arrivingLoad) {
      out.push(
        finding(
          SEVERITY.ERROR,
          "ALIGHTINGS_EXCEED_LOAD",
          "payload.alightings",
          `You recorded ${alightings} passengers alighting but only ${arrivingLoad} on board when the vehicle arrived.`,
          { alightings, arrivingLoad }
        )
      );
    }

    // Departure must follow arrival.
    if (payload.arrivalTime && payload.departureTime) {
      if (String(payload.departureTime) < String(payload.arrivalTime)) {
        out.push(
          finding(
            SEVERITY.ERROR,
            "DEPARTURE_BEFORE_ARRIVAL",
            "payload.departureTime",
            "The departure time is earlier than the arrival time."
          )
        );
      }
    }

    // Prompt for the initial load at the first stop of a run. This is a
    // warning, not an error: a surveyor who genuinely does not know must still
    // be able to submit, and the load analysis will then report a relative
    // profile rather than a false absolute one.
    const seq = toNumber(payload.stopSequence);
    if (seq !== null && arrivingLoad === null) {
      const isFirstOfRun = context.isFirstStopOfRun ?? seq === 1;
      if (isFirstOfRun) {
        out.push(
          finding(
            SEVERITY.WARNING,
            "INITIAL_LOAD_NOT_RECORDED",
            "payload.arrivingLoad",
            seq === 1
              ? "This is the first stop on the route. Recording how many passengers were already on board (0 for an empty vehicle at the terminus) lets the load profile be calculated in absolute terms."
              : `This is the first stop of your run but stop ${seq} on the route, so the vehicle may already have passengers. Without an arriving-load count, the load profile for this run can only be reported relative to the start of your observation.`,
            { stopSequence: seq }
          )
        );
      }
    }

    // Stop must be on the route in this direction.
    if (context.routeStopIds && payload.stopId) {
      if (!context.routeStopIds.includes(payload.stopId)) {
        out.push(
          finding(
            SEVERITY.ERROR,
            "STOP_NOT_ON_ROUTE",
            "payload.stopId",
            "The selected stop is not part of this route in the direction on your task."
          )
        );
      }
    }
  }

  if (surveyType === "speed_delay") {
    const travel = toNumber(payload.travelTimeS);
    const running = toNumber(payload.runningTimeS);
    const stopped = toNumber(payload.stoppedTimeS);
    const distance = toNumber(payload.distanceM);

    if (travel !== null && travel <= 0) {
      out.push(
        finding(
          SEVERITY.ERROR,
          "TRAVEL_TIME_NOT_POSITIVE",
          "payload.travelTimeS",
          "The travel time over the segment must be greater than zero."
        )
      );
    }

    // Stopped + running cannot exceed the total.
    if (travel !== null && running !== null && stopped !== null) {
      if (running + stopped > travel + 1) {
        out.push(
          finding(
            SEVERITY.ERROR,
            "TIME_COMPONENTS_EXCEED_TOTAL",
            "payload.travelTimeS",
            `Running time (${running} s) plus stopped time (${stopped} s) is more than the total travel time (${travel} s).`,
            { running, stopped, travel }
          )
        );
      }
    }

    // Itemised delays cannot exceed the total travel time.
    const delaySum =
      (toNumber(payload.signalDelayS) ?? 0) +
      (toNumber(payload.congestionDelayS) ?? 0) +
      (toNumber(payload.boardingDelayS) ?? 0) +
      (toNumber(payload.otherDelayS) ?? 0);
    if (travel !== null && delaySum > travel + 1) {
      out.push(
        finding(
          SEVERITY.ERROR,
          "DELAY_EXCEEDS_TRAVEL_TIME",
          "payload.travelTimeS",
          `The delays you have itemised add up to ${delaySum} s, which is more than the ${travel} s total travel time.`,
          { delaySum, travel }
        )
      );
    }

    // Implied speed sanity check.
    if (travel !== null && distance !== null && travel > 0) {
      const kph = distance / 1000 / (travel / 3600);
      if (kph > 120) {
        out.push(
          finding(
            SEVERITY.ERROR,
            "SPEED_IMPLAUSIBLE_HIGH",
            "payload.distanceM",
            `The distance and time you entered imply an average speed of ${kph.toFixed(0)} km/h, which is not plausible. Please check both values.`,
            { impliedSpeedKph: kph }
          )
        );
      } else if (kph < 1) {
        out.push(
          finding(
            SEVERITY.WARNING,
            "SPEED_IMPLAUSIBLE_LOW",
            "payload.travelTimeS",
            `The distance and time imply an average speed of ${kph.toFixed(1)} km/h. Confirm the vehicle was held for an extended period.`,
            { impliedSpeedKph: kph }
          )
        );
      }
    }

    if (distance === null) {
      out.push(
        finding(
          SEVERITY.WARNING,
          "DISTANCE_MISSING",
          "payload.distanceM",
          "No odometer distance was recorded. The mapped route distance will be used instead, and the speed will be reported as an estimate."
        )
      );
    }
  }

  if (surveyType === "passenger_od" || surveyType === "travel_behaviour") {
    const hasOrigin =
      payload.originStopId || payload.originZoneId || trimmed(payload.originLabel);
    const hasDestination =
      payload.destinationStopId ||
      payload.destinationZoneId ||
      trimmed(payload.destinationLabel);

    if (!hasOrigin) {
      out.push(
        finding(
          SEVERITY.ERROR,
          "OD_ORIGIN_UNCODED",
          "payload.originLabel",
          "Record where the trip started, either as a stop or as a place name."
        )
      );
    }
    if (!hasDestination) {
      out.push(
        finding(
          SEVERITY.ERROR,
          "OD_DESTINATION_UNCODED",
          "payload.destinationLabel",
          "Record where the trip is going, either as a stop or as a place name."
        )
      );
    }
    if (
      payload.originStopId &&
      payload.originStopId === payload.destinationStopId
    ) {
      out.push(
        finding(
          SEVERITY.WARNING,
          "OD_SAME_ORIGIN_DESTINATION",
          "payload.destinationStopId",
          "The origin and destination are the same stop. Confirm this is correct."
        )
      );
    }
  }

  if (
    surveyType === "traffic_volume" ||
    surveyType === "classified_count" ||
    surveyType === "turning_movement"
  ) {
    const intervalMinutes = toNumber(payload.intervalMinutes);
    if (intervalMinutes === null || intervalMinutes <= 0) {
      out.push(
        finding(
          SEVERITY.ERROR,
          "INTERVAL_MISSING",
          "payload.intervalMinutes",
          "The counting interval length is required. Without it the count cannot be converted into a flow rate."
        )
      );
    }

    const classCounts = payload.classCounts ?? {};
    const classSum = Object.values(classCounts)
      .map(toNumber)
      .filter((n) => n !== null)
      .reduce((a, b) => a + b, 0);
    const declared = toNumber(payload.totalVehicles);

    if (declared !== null && Object.keys(classCounts).length > 0) {
      if (Math.abs(declared - classSum) > 0) {
        out.push(
          finding(
            SEVERITY.WARNING,
            "CLASS_SUM_MISMATCH",
            "payload.totalVehicles",
            `The class counts add up to ${classSum} but the total entered is ${declared}.`,
            { classSum, declared }
          )
        );
      }
    }

    if (declared === null && classSum === 0) {
      out.push(
        finding(
          SEVERITY.ERROR,
          "NO_COUNT_RECORDED",
          "payload.classCounts",
          "No vehicles have been counted for this interval. Enter 0 explicitly if no vehicles passed."
        )
      );
    }
  }

  return out;
}

function trimmed(v) {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

/* -------------------------------------------------------------------------- */
/* Whole-observation validation                                               */
/* -------------------------------------------------------------------------- */

/**
 * Validate a complete observation before it is queued or submitted.
 *
 * @param {object}   observation
 * @param {string}   observation.surveyType
 * @param {object}   observation.answers    generic answers, keyed by question code
 * @param {object}   observation.payload    typed payload
 * @param {string}   observation.observedAt ISO timestamp
 * @param {object[]} questions              the instrument's question rows
 * @param {object}   context
 * @returns {{ ok: boolean, errors: object[], warnings: object[], findings: object[] }}
 */
export function validateObservation(observation, questions = [], context = {}) {
  const findings = [];
  const answers = observation.answers ?? {};

  // --- Per-question ------------------------------------------------------
  // Hidden questions are skipped: a conditional question that is not shown
  // cannot be required.
  for (const question of orderQuestions(questions)) {
    if (!isQuestionVisible(question, answers)) continue;

    const mapsTo = question.maps_to ?? question.mapsTo;
    const value = mapsTo
      ? valueForMappedQuestion(question, observation)
      : answers[question.code];

    findings.push(...validateAnswer(question, value));
  }

  // --- Observation envelope ---------------------------------------------
  if (!observation.observedAt) {
    findings.push(
      finding(
        SEVERITY.ERROR,
        "MISSING_TIMESTAMP",
        "observedAt",
        "The observation has no recorded time."
      )
    );
  } else {
    const t = new Date(observation.observedAt).getTime();
    if (Number.isNaN(t)) {
      findings.push(
        finding(
          SEVERITY.ERROR,
          "BAD_TIMESTAMP",
          "observedAt",
          "The observation time is not a valid date and time."
        )
      );
    } else if (t > Date.now() + 2 * 60 * 60 * 1000) {
      findings.push(
        finding(
          SEVERITY.WARNING,
          "TIMESTAMP_IN_FUTURE",
          "observedAt",
          "The observation time is in the future. Check the date and time on this device."
        )
      );
    }
  }

  if (!observation.clientUuid) {
    findings.push(
      finding(
        SEVERITY.ERROR,
        "MISSING_CLIENT_UUID",
        "clientUuid",
        "The record has no client identifier, so it cannot be submitted safely."
      )
    );
  }

  if (!observation.instrumentId) {
    findings.push(
      finding(
        SEVERITY.ERROR,
        "MISSING_INSTRUMENT",
        "instrumentId",
        "The record is not linked to a survey instrument."
      )
    );
  }

  // --- Cross-field -------------------------------------------------------
  findings.push(
    ...validateCrossField(observation.surveyType, observation.payload ?? {}, context)
  );

  const errors = findings.filter((f) => f.severity === SEVERITY.ERROR);
  const warnings = findings.filter((f) => f.severity === SEVERITY.WARNING);

  return {
    // Warnings never block: a surveyor must be able to record what they saw.
    ok: errors.length === 0,
    errors,
    warnings,
    findings,
  };
}

/**
 * Read the value a mapped question refers to out of the typed payload.
 * Mapped questions carry a `maps_to` key whose payload key is derived from
 * MAPPED_FIELDS; this resolves the camelCase payload key from it.
 */
function valueForMappedQuestion(question, observation) {
  const mapsTo = question.maps_to ?? question.mapsTo;
  if (!mapsTo) return undefined;
  const payload = observation.payload ?? {};
  // Try the snake_case key, then the camelCase equivalent.
  if (mapsTo in payload) return payload[mapsTo];
  const camel = mapsTo.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
  return payload[camel];
}

/**
 * Group findings by field path, for inline display next to form controls.
 */
export function findingsByField(findings = []) {
  const map = {};
  for (const f of findings) {
    const key = f.fieldPath ?? "_general";
    if (!map[key]) map[key] = [];
    map[key].push(f);
  }
  return map;
}

/** One-line summary for a submission toast or the queue list. */
export function summariseFindings(result) {
  if (result.ok && result.warnings.length === 0) return "Ready to submit";
  if (!result.ok) {
    return result.errors.length === 1
      ? result.errors[0].message
      : `${result.errors.length} problems need fixing before this can be submitted`;
  }
  return result.warnings.length === 1
    ? result.warnings[0].message
    : `${result.warnings.length} values to confirm`;
}
