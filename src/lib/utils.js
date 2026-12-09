import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * Compose class names, resolving Tailwind conflicts so that a class passed by
 * a caller reliably overrides the component default rather than depending on
 * stylesheet order.
 */
export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

/** Format an ISO date as a short, unambiguous date. */
export function formatDate(value, { fallback = "—" } = {}) {
  if (!value) return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Format an ISO timestamp as date and time. */
export function formatDateTime(value, { fallback = "—" } = {}) {
  if (!value) return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Format a time-only value, accepting both 'HH:MM:SS' and a full timestamp. */
export function formatTime(value, { fallback = "—" } = {}) {
  if (!value) return fallback;
  if (/^\d{2}:\d{2}/.test(String(value))) return String(value).slice(0, 5);
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/**
 * Relative time, for sync status and activity feeds ("3 minutes ago").
 * Falls back to an absolute date beyond a week, where relative wording stops
 * being useful.
 */
export function formatRelative(value, { fallback = "—" } = {}) {
  if (!value) return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;

  const diffMs = Date.now() - d.getTime();
  const future = diffMs < 0;
  const abs = Math.abs(diffMs);

  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (abs < 45_000) return future ? "in a moment" : "just now";
  if (abs < hour) {
    const n = Math.round(abs / minute);
    return future ? `in ${n} min` : `${n} min ago`;
  }
  if (abs < day) {
    const n = Math.round(abs / hour);
    return future ? `in ${n} h` : `${n} h ago`;
  }
  if (abs < 7 * day) {
    const n = Math.round(abs / day);
    return future ? `in ${n} day${n === 1 ? "" : "s"}` : `${n} day${n === 1 ? "" : "s"} ago`;
  }
  return formatDate(value);
}

/** Turn an enum value into a readable label ('am_peak' -> 'AM peak'). */
export function humaniseEnum(value, { fallback = "—" } = {}) {
  if (!value) return fallback;
  const special = {
    am_peak: "AM peak",
    pm_peak: "PM peak",
    off_peak: "Off-peak",
    full_day: "Full day",
    od_matrix: "OD matrix",
    passenger_od: "Passenger OD",
    boarding_alighting: "Boarding / alighting",
    speed_delay: "Speed / delay",
    traffic_volume: "Traffic volume",
    classified_count: "Classified count",
    turning_movement: "Turning movements",
    stop_observation: "Stop observation",
    travel_behaviour: "Travel behaviour",
    route_performance: "Route performance",
    scenario_comparison: "Scenario comparison",
    passenger_load: "Passenger load",
    upper_road_dbl: "Upper road (DBL)",
    lower_road: "Lower road",
    project_manager: "Project manager",
    org_admin: "Organisation admin",
    org_member: "Organisation member",
    platform_admin: "Platform admin",
  };
  if (special[value]) return special[value];
  return String(value)
    .replace(/_/g, " ")
    .replace(/^./, (c) => c.toUpperCase());
}

/** Pluralise a noun against a count ("1 stop", "3 stops"). */
export function pluralise(count, singular, plural = null) {
  const n = Number(count) || 0;
  const word = n === 1 ? singular : (plural ?? `${singular}s`);
  return `${n.toLocaleString("en-GB")} ${word}`;
}

/** Truncate to a maximum length, with an ellipsis. */
export function truncate(text, max = 80) {
  if (!text) return "";
  const s = String(text);
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

/** Deterministic colour for a key, used for group and route chips. */
export function colourForKey(key, palette = CHART_SERIES) {
  const s = String(key ?? "");
  let hash = 0;
  for (let i = 0; i < s.length; i += 1) {
    hash = (hash * 31 + s.charCodeAt(i)) | 0;
  }
  return palette[Math.abs(hash) % palette.length];
}

/** Chart series palette, matching the design tokens in globals.css. */
export const CHART_SERIES = [
  "#2864a5",
  "#36866b",
  "#d89b36",
  "#6d87ac",
  "#a33227",
  "#57a68c",
  "#8ec0ea",
  "#955c1f",
];

/** Build a query string, dropping empty values. */
export function buildQuery(params = {}) {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    if (Array.isArray(value)) {
      for (const v of value) if (v !== null && v !== undefined && v !== "") sp.append(key, v);
    } else {
      sp.set(key, String(value));
    }
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

/** Group an array into a Map by a key function. */
export function groupBy(items, keyFn) {
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}

/** Sum a numeric field across rows. */
export function sumBy(items, accessor) {
  return items.reduce((acc, item) => {
    const v = Number(typeof accessor === "function" ? accessor(item) : item[accessor]);
    return acc + (Number.isFinite(v) ? v : 0);
  }, 0);
}
