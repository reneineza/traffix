"use client";

/**
 * Client wrapper that loads the Leaflet map without server rendering.
 *
 * Leaflet reads `window` during module evaluation, so the map component cannot
 * be part of the server bundle. `dynamic(..., { ssr: false })` keeps it out,
 * and the placeholder below reserves the layout space so the page does not
 * shift when the map arrives.
 */

import dynamic from "next/dynamic";

const NetworkMap = dynamic(() => import("./network-map.js"), {
  ssr: false,
  loading: () => (
    <div className="flex size-full items-center justify-center rounded-panel bg-ink-100">
      <p className="text-data-sm text-ink-500">Loading map…</p>
    </div>
  ),
});

export function MapPanel(props) {
  return <NetworkMap {...props} />;
}

/**
 * Legend for the map.
 *
 * Kept as a sibling rather than an overlay so it can be read on a phone
 * without covering the map, and so the Euclidean-catchment caveat has room to
 * be stated in full rather than abbreviated into something misleading.
 */
export function MapLegend({
  showCatchments = false,
  catchmentRadiusM = null,
  showDemand = false,
  hasUnpositionedStops = false,
  className,
}) {
  return (
    <div className={className}>
      <h3 className="mb-2 text-data-xs font-semibold uppercase tracking-wide text-ink-600">
        Legend
      </h3>
      <ul className="space-y-1.5 text-data-xs text-ink-700">
        <li className="flex items-center gap-2">
          <span
            aria-hidden
            className="inline-block h-0.5 w-6 shrink-0 rounded"
            style={{ backgroundColor: "#2864a5" }}
          />
          Baseline alignment (solid)
        </li>
        <li className="flex items-center gap-2">
          <span
            aria-hidden
            className="inline-block h-0.5 w-6 shrink-0 rounded"
            style={{
              backgroundImage:
                "repeating-linear-gradient(to right, #2864a5 0 5px, transparent 5px 9px)",
            }}
          />
          Alternative or proposed alignment (dashed)
        </li>
        <li className="flex items-center gap-2">
          <span
            aria-hidden
            className="inline-block size-2.5 shrink-0 rounded-full border-2 border-white shadow"
            style={{ backgroundColor: "#2864a5" }}
          />
          Stop
        </li>

        {showDemand ? (
          <li className="flex items-center gap-2">
            <span className="flex shrink-0 items-end gap-0.5">
              <span
                aria-hidden
                className="inline-block size-1.5 rounded-full"
                style={{ backgroundColor: "#2864a5" }}
              />
              <span
                aria-hidden
                className="inline-block size-2.5 rounded-full"
                style={{ backgroundColor: "#2864a5" }}
              />
              <span
                aria-hidden
                className="inline-block size-4 rounded-full"
                style={{ backgroundColor: "#2864a5" }}
              />
            </span>
            Marker area proportional to observed boardings
          </li>
        ) : null}

        {hasUnpositionedStops ? (
          <li className="flex items-center gap-2">
            <span
              aria-hidden
              className="inline-block size-2.5 shrink-0 rounded-full border-2 border-dashed"
              style={{ backgroundColor: "#d89b36", borderColor: "#d89b36" }}
            />
            Placeholder position — not yet surveyed
          </li>
        ) : null}

        {showCatchments ? (
          <li className="flex items-start gap-2">
            <span
              aria-hidden
              className="mt-0.5 inline-block size-3 shrink-0 rounded-full border"
              style={{ backgroundColor: "rgba(54,134,107,0.12)", borderColor: "#36866b" }}
            />
            <span>
              Stop catchment, {catchmentRadiusM} m{" "}
              <strong className="font-semibold">straight-line</strong> radius
            </span>
          </li>
        ) : null}
      </ul>

      {showCatchments ? (
        <p className="mt-3 rounded-control border border-amber-200 bg-amber-50 px-2.5 py-2 text-data-xs leading-relaxed text-amber-900">
          Catchments are as-the-crow-flies radii, not pedestrian-network walking
          distances. The area actually reachable on foot is smaller, and
          substantially smaller where a grade separation, watercourse or absent
          crossing forces a detour.
        </p>
      ) : null}
    </div>
  );
}
