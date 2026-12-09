"use client";

/**
 * Analysis filters.
 *
 * Filters live in the URL rather than component state, so a particular view
 * can be bookmarked, shared with a colleague, or cited in a report as the
 * exact selection a figure came from.
 */

import { useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

import { CATCHMENT_RADII_M } from "@/lib/engineering/accessibility.js";
import { humaniseEnum } from "@/lib/utils.js";
import {
  Label,
  Panel,
  PanelBody,
  PanelHeader,
  PanelTitle,
  Select,
} from "@/components/ui/index.js";

const DIRECTIONS = ["outbound", "inbound"];
const PERIODS = ["am_peak", "midday", "pm_peak", "off_peak", "evening", "full_day"];

export function AnalysisFilters({ projectId, kind, routes, current, className }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();

  const update = (changes) => {
    const next = new URLSearchParams(searchParams.toString());
    next.set("kind", kind);

    for (const [key, value] of Object.entries(changes)) {
      next.delete(key);
      if (value === null || value === undefined || value === "") continue;
      if (Array.isArray(value)) {
        for (const v of value) if (v) next.append(key, v);
      } else {
        next.set(key, String(value));
      }
    }

    startTransition(() => {
      router.replace(`/projects/${projectId}/analysis?${next.toString()}`, {
        scroll: false,
      });
    });
  };

  // Route performance is single-route by construction; the control reflects
  // that rather than offering a multi-select that would be rejected.
  const singleRouteOnly = kind === "route_performance";
  const showAccessibility = kind === "accessibility";
  const showSpeedReference = kind === "speed_delay";
  const showOdBasis = kind === "od_matrix";

  return (
    <Panel className={className} aria-busy={pending}>
      <PanelHeader>
        <PanelTitle>Filters</PanelTitle>
      </PanelHeader>
      <PanelBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {/* Route */}
        <div>
          <Label htmlFor="filter-route">Route</Label>
          <Select
            id="filter-route"
            className="mt-1.5"
            value={current.routeIds[0] ?? ""}
            onChange={(e) => update({ route: e.target.value || null })}
          >
            <option value="">
              {singleRouteOnly ? "Select a route" : "All routes"}
            </option>
            {routes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.route_number} — {r.name}
              </option>
            ))}
          </Select>
          {singleRouteOnly ? (
            <p className="mt-1 text-data-xs text-ink-500">
              Required: composite indicators describe one route.
            </p>
          ) : null}
        </div>

        {/* Direction */}
        <div>
          <Label htmlFor="filter-direction">Direction</Label>
          <Select
            id="filter-direction"
            className="mt-1.5"
            value={current.directions[0] ?? ""}
            onChange={(e) => update({ direction: e.target.value || null })}
          >
            <option value="">Both directions</option>
            {DIRECTIONS.map((d) => (
              <option key={d} value={d}>
                {humaniseEnum(d)}
              </option>
            ))}
          </Select>
        </div>

        {/* Period */}
        <div>
          <Label htmlFor="filter-period">Survey period</Label>
          <Select
            id="filter-period"
            className="mt-1.5"
            value={current.periods[0] ?? ""}
            onChange={(e) => update({ period: e.target.value || null })}
          >
            <option value="">All periods</option>
            {PERIODS.map((p) => (
              <option key={p} value={p}>
                {humaniseEnum(p)}
              </option>
            ))}
          </Select>
        </div>

        {/* Accessibility-specific */}
        {showAccessibility ? (
          <>
            <div>
              <Label
                htmlFor="filter-radius"
                hint="Straight-line radius, not a walking distance."
              >
                Catchment radius
              </Label>
              <Select
                id="filter-radius"
                className="mt-1.5"
                value={String(current.radiusM ?? 400)}
                onChange={(e) => update({ radius: e.target.value })}
              >
                {CATCHMENT_RADII_M.map((r) => (
                  <option key={r} value={r}>
                    {r} m
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label
                htmlFor="filter-circuity"
                hint="Ratio of walking-route length to straight-line distance. Leave blank to use the raw radius."
              >
                Circuity factor
              </Label>
              <Select
                id="filter-circuity"
                className="mt-1.5"
                value={current.circuityFactor ? String(current.circuityFactor) : ""}
                onChange={(e) => update({ circuity: e.target.value || null })}
              >
                <option value="">Not applied</option>
                <option value="1.2">1.2 — regular street grid</option>
                <option value="1.3">1.3 — typical urban</option>
                <option value="1.4">1.4 — irregular or hilly</option>
                <option value="1.6">1.6 — severe barriers</option>
              </Select>
              {current.circuityFactor ? (
                <p className="mt-1 text-data-xs text-amber-700">
                  Record the basis for this factor before using the figures in a
                  report.
                </p>
              ) : null}
            </div>
          </>
        ) : null}

        {/* Speed-delay reference speed */}
        {showSpeedReference ? (
          <div className="sm:col-span-2">
            <Label
              htmlFor="filter-refspeed"
              hint="Only supply a reference speed you can attribute — a posted limit, or an observed off-peak run. Traffix holds no defaults, and reference delay is not reported without one."
            >
              Reference speed for delay
            </Label>
            <Select
              id="filter-refspeed"
              className="mt-1.5"
              value={current.referenceSpeedKph ? String(current.referenceSpeedKph) : ""}
              onChange={(e) => update({ refSpeed: e.target.value || null })}
            >
              <option value="">Not supplied — observed delay only</option>
              <option value="20">20 km/h</option>
              <option value="30">30 km/h</option>
              <option value="40">40 km/h</option>
              <option value="50">50 km/h</option>
              <option value="60">60 km/h</option>
            </Select>
          </div>
        ) : null}

        {/* OD coding basis */}
        {showOdBasis ? (
          <>
            <div>
              <Label htmlFor="filter-basis">Coding basis</Label>
              <Select
                id="filter-basis"
                className="mt-1.5"
                value={current.odBasis}
                onChange={(e) => update({ basis: e.target.value })}
              >
                <option value="stop">Stops</option>
                <option value="zone">Analysis zones</option>
                <option value="label">Place names</option>
              </Select>
            </div>
            <div className="flex items-end">
              <label className="flex items-center gap-2 text-data-sm text-ink-700">
                <input
                  type="checkbox"
                  checked={current.applyWeights}
                  onChange={(e) => update({ weighted: e.target.checked ? "1" : null })}
                  className="size-4 accent-engineering-600"
                />
                Apply sampling weights
              </label>
            </div>
          </>
        ) : null}

        {/* Provisional data toggle */}
        <div className="flex items-end sm:col-span-2 lg:col-span-3">
          <label className="flex items-start gap-2 text-data-sm text-ink-700">
            <input
              type="checkbox"
              checked={current.provisional}
              onChange={(e) => update({ provisional: e.target.checked ? "1" : null })}
              className="mt-0.5 size-4 shrink-0 accent-engineering-600"
            />
            <span>
              Include unreviewed and flagged observations
              <span className="mt-0.5 block text-data-xs text-ink-500">
                Analyses use validated records by default. Including unreviewed
                data gives an early view during fieldwork; the result is then
                labelled provisional, and that label follows it into any report.
              </span>
            </span>
          </label>
        </div>
      </PanelBody>
    </Panel>
  );
}
