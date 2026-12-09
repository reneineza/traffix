/**
 * Unit handling and formatting for Traffix engineering calculations.
 *
 * Conventions used throughout the engineering layer:
 *   - Distances are stored and computed in METRES.
 *   - Durations are stored and computed in SECONDS.
 *   - Speeds are reported in KILOMETRES PER HOUR.
 *   - Passenger counts are whole numbers of people.
 *
 * Presentation-level conversion (m -> km, s -> min) happens here so that no
 * calculation module carries a magic number, and so the same rounding rules
 * apply to the screen, to exports and to generated reports.
 */

export const SECONDS_PER_HOUR = 3600;
export const SECONDS_PER_MINUTE = 60;
export const METRES_PER_KILOMETRE = 1000;

/* -------------------------------------------------------------------------- */
/* Conversions                                                                */
/* -------------------------------------------------------------------------- */

/** Metres to kilometres. */
export function mToKm(metres) {
  if (!isFiniteNumber(metres)) return null;
  return metres / METRES_PER_KILOMETRE;
}

/** Kilometres to metres. */
export function kmToM(km) {
  if (!isFiniteNumber(km)) return null;
  return km * METRES_PER_KILOMETRE;
}

/** Seconds to minutes. */
export function sToMin(seconds) {
  if (!isFiniteNumber(seconds)) return null;
  return seconds / SECONDS_PER_MINUTE;
}

/** Minutes to seconds. */
export function minToS(minutes) {
  if (!isFiniteNumber(minutes)) return null;
  return minutes * SECONDS_PER_MINUTE;
}

/**
 * Average speed in km/h from a distance in metres and a duration in seconds.
 *
 *   v = (d / 1000) / (t / 3600)
 *
 * Returns null when either input is missing or the duration is not positive —
 * a speed is never invented from an incomplete observation.
 */
export function speedKph(distanceM, durationS) {
  if (!isFiniteNumber(distanceM) || !isFiniteNumber(durationS)) return null;
  if (durationS <= 0 || distanceM < 0) return null;
  return (distanceM / METRES_PER_KILOMETRE) / (durationS / SECONDS_PER_HOUR);
}

/**
 * Duration in seconds to cover a distance at a given speed.
 * Used only where a reference speed has been explicitly supplied by the user;
 * Traffix does not hold default free-flow speeds.
 */
export function travelTimeS(distanceM, kph) {
  if (!isFiniteNumber(distanceM) || !isFiniteNumber(kph) || kph <= 0) return null;
  return (distanceM / METRES_PER_KILOMETRE) / kph * SECONDS_PER_HOUR;
}

/**
 * Scale a count observed over `intervalMinutes` to an hourly rate.
 * A 15-minute count of 120 vehicles becomes 480 veh/h.
 */
export function toHourlyRate(count, intervalMinutes) {
  if (!isFiniteNumber(count) || !isFiniteNumber(intervalMinutes)) return null;
  if (intervalMinutes <= 0) return null;
  return count * (60 / intervalMinutes);
}

/* -------------------------------------------------------------------------- */
/* Numeric guards                                                             */
/* -------------------------------------------------------------------------- */

/** True for real, finite numbers only. Rejects NaN, Infinity, null, ''. */
export function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Coerce a value that may arrive from a form field or a JSON payload into a
 * number, or null when it is not interpretable. Empty strings become null
 * rather than 0, because "not answered" and "zero passengers" are different
 * facts and must not be conflated.
 */
export function toNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value ? 1 : 0;
  const parsed = Number(String(value).trim());
  return Number.isFinite(parsed) ? parsed : null;
}

/** Coerce to a non-negative integer, or null. */
export function toCount(value) {
  const n = toNumber(value);
  if (n === null) return null;
  if (n < 0) return null;
  return Math.round(n);
}

/* -------------------------------------------------------------------------- */
/* Rounding and formatting                                                    */
/* -------------------------------------------------------------------------- */

/** Round to `dp` decimal places, returning a number (not a string). */
export function round(value, dp = 2) {
  if (!isFiniteNumber(value)) return null;
  const factor = 10 ** dp;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Format a number for display with thousands separators and fixed precision.
 * Returns the `fallback` string for missing values so that "no data" is always
 * visually distinct from zero.
 */
export function formatNumber(value, { dp = 0, fallback = "—" } = {}) {
  if (!isFiniteNumber(value)) return fallback;
  return value.toLocaleString("en-GB", {
    minimumFractionDigits: dp,
    maximumFractionDigits: dp,
  });
}

/** Format a distance, switching from metres to kilometres above 1 km. */
export function formatDistance(metres, { fallback = "—" } = {}) {
  if (!isFiniteNumber(metres)) return fallback;
  if (Math.abs(metres) < METRES_PER_KILOMETRE) {
    return `${formatNumber(round(metres, 0), { dp: 0 })} m`;
  }
  return `${formatNumber(round(mToKm(metres), 2), { dp: 2 })} km`;
}

/** Format a duration in seconds as m:ss, or h:mm:ss beyond an hour. */
export function formatDuration(seconds, { fallback = "—" } = {}) {
  if (!isFiniteNumber(seconds)) return fallback;
  const total = Math.round(Math.abs(seconds));
  const sign = seconds < 0 ? "-" : "";
  const h = Math.floor(total / SECONDS_PER_HOUR);
  const m = Math.floor((total % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const s = total % SECONDS_PER_MINUTE;
  if (h > 0) {
    return `${sign}${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${sign}${m}:${String(s).padStart(2, "0")}`;
}

/** Format a duration in seconds as decimal minutes, e.g. "4.3 min". */
export function formatMinutes(seconds, { dp = 1, fallback = "—" } = {}) {
  if (!isFiniteNumber(seconds)) return fallback;
  return `${formatNumber(round(sToMin(seconds), dp), { dp })} min`;
}

/** Format a speed. */
export function formatSpeed(kph, { dp = 1, fallback = "—" } = {}) {
  if (!isFiniteNumber(kph)) return fallback;
  return `${formatNumber(round(kph, dp), { dp })} km/h`;
}

/** Format a proportion (0..1) as a percentage. */
export function formatPercent(fraction, { dp = 1, fallback = "—" } = {}) {
  if (!isFiniteNumber(fraction)) return fallback;
  return `${formatNumber(round(fraction * 100, dp), { dp })}%`;
}

/* -------------------------------------------------------------------------- */
/* Descriptive statistics                                                     */
/* -------------------------------------------------------------------------- */

/** Arithmetic mean of the finite values in `values`. Null when none. */
export function mean(values) {
  const clean = values.filter(isFiniteNumber);
  if (clean.length === 0) return null;
  return clean.reduce((a, b) => a + b, 0) / clean.length;
}

/** Sum of the finite values. Returns 0 for an empty set. */
export function sum(values) {
  return values.filter(isFiniteNumber).reduce((a, b) => a + b, 0);
}

/** Median of the finite values. Null when none. */
export function median(values) {
  const clean = values.filter(isFiniteNumber).sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 === 0 ? (clean[mid - 1] + clean[mid]) / 2 : clean[mid];
}

/** Minimum of the finite values. Null when none. */
export function min(values) {
  const clean = values.filter(isFiniteNumber);
  return clean.length ? Math.min(...clean) : null;
}

/** Maximum of the finite values. Null when none. */
export function max(values) {
  const clean = values.filter(isFiniteNumber);
  return clean.length ? Math.max(...clean) : null;
}

/**
 * Sample standard deviation (n-1 denominator, Bessel-corrected).
 * Requires at least two observations; returns null otherwise, because a single
 * observation carries no information about spread.
 */
export function stdDev(values) {
  const clean = values.filter(isFiniteNumber);
  if (clean.length < 2) return null;
  const m = mean(clean);
  const variance =
    clean.reduce((acc, v) => acc + (v - m) ** 2, 0) / (clean.length - 1);
  return Math.sqrt(variance);
}

/**
 * Coefficient of variation: standard deviation as a fraction of the mean.
 * A useful reliability indicator for travel-time runs.
 */
export function coefficientOfVariation(values) {
  const m = mean(values);
  const sd = stdDev(values);
  if (m === null || sd === null || m === 0) return null;
  return sd / m;
}

/**
 * Linear-interpolated percentile (the "R-7" method used by Excel's
 * PERCENTILE.INC and NumPy's default). `p` is a fraction in [0, 1].
 */
export function percentile(values, p) {
  const clean = values.filter(isFiniteNumber).sort((a, b) => a - b);
  if (clean.length === 0) return null;
  if (!isFiniteNumber(p) || p < 0 || p > 1) return null;
  if (clean.length === 1) return clean[0];
  const index = p * (clean.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return clean[lower];
  return clean[lower] + (index - lower) * (clean[upper] - clean[lower]);
}

/**
 * Descriptive summary of a sample, used by every analysis module so that
 * reported statistics are consistent across the platform.
 */
export function describe(values) {
  const clean = values.filter(isFiniteNumber);
  return {
    n: clean.length,
    sum: clean.length ? sum(clean) : null,
    mean: mean(clean),
    median: median(clean),
    min: min(clean),
    max: max(clean),
    stdDev: stdDev(clean),
    cv: coefficientOfVariation(clean),
    p15: percentile(clean, 0.15),
    p85: percentile(clean, 0.85),
  };
}
