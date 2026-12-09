"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Download } from "lucide-react";

import { MapLegend, MapPanel } from "@/components/map/map-panel.js";
import { exportGeoJson, networkToGeoJson } from "@/lib/export/index.js";
import { CATCHMENT_RADII_M } from "@/lib/engineering/accessibility.js";
import { formatDistance } from "@/lib/engineering/units.js";
import { humaniseEnum } from "@/lib/utils.js";
import {
  Alert,
  Button,
  DescriptionRow,
  Label,
  Panel,
  PanelBody,
  PanelDescription,
  PanelHeader,
  PanelTitle,
  Select,
} from "@/components/ui/index.js";

export function GisWorkspace({
  projectId,
  mapConfig,
  routes,
  stops,
  alignments,
  zones,
  segments,
  selectedRouteId,
  radiusM,
  showDemand,
  showCatchments,
  demandByStopId,
  demandUnavailableReason,
  unpositionedCount,
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [selectedStopId, setSelectedStopId] = useState(null);

  const update = (changes) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === undefined || value === "") next.delete(key);
      else next.set(key, String(value));
    }
    router.replace(`/projects/${projectId}/gis?${next.toString()}`, { scroll: false });
  };

  // Narrow the rendered features to the selected route, so a corridor with
  // several routes stays legible.
  const visibleAlignments = selectedRouteId
    ? alignments.filter((a) => a.route_id === selectedRouteId)
    : alignments;

  const selectedStop = stops.find((s) => s.id === selectedStopId) ?? null;
  const selectedRoute = routes.find((r) => r.id === selectedRouteId) ?? null;

  const handleExport = () => {
    exportGeoJson({
      featureCollection: networkToGeoJson({
        stops,
        alignments: visibleAlignments,
        zones,
      }),
      filename: selectedRoute
        ? `route-${selectedRoute.route_number}-network`
        : "project-network",
    });
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
      {/* Map */}
      <div className="space-y-4">
        <Panel>
          <PanelBody className="p-3">
            <MapPanel
              mapConfig={mapConfig}
              stops={stops}
              alignments={visibleAlignments}
              zones={zones}
              segments={segments}
              selectedRouteId={selectedRouteId}
              selectedStopId={selectedStopId}
              onSelectStop={setSelectedStopId}
              onSelectRoute={(id) => update({ route: id })}
              demandByStopId={showDemand ? demandByStopId : null}
              catchments={showCatchments}
              catchmentRadiusM={showCatchments ? radiusM : null}
              height="34rem"
            />
          </PanelBody>
        </Panel>

        {demandUnavailableReason ? (
          <Alert tone="info" title="Demand overlay unavailable">
            {demandUnavailableReason}
          </Alert>
        ) : null}

        {/* Selected feature */}
        {selectedStop ? (
          <Panel>
            <PanelHeader
              actions={
                <Button variant="ghost" size="sm" onClick={() => setSelectedStopId(null)}>
                  Clear
                </Button>
              }
            >
              <PanelTitle>{selectedStop.name}</PanelTitle>
              <PanelDescription>
                <span className="font-mono">{selectedStop.code}</span> ·{" "}
                {humaniseEnum(selectedStop.kind)}
              </PanelDescription>
            </PanelHeader>
            <PanelBody>
              {selectedStop.metadata?.needsPositioning ? (
                <Alert tone="warning" className="mb-3">
                  This stop still holds the placeholder position created with
                  the project template. Move it to its surveyed location before
                  relying on it in analysis.
                </Alert>
              ) : null}

              <dl className="divide-y divide-border-subtle">
                <DescriptionRow label="Road">{selectedStop.road_name ?? "—"}</DescriptionRow>
                <DescriptionRow label="Corridor side">
                  {selectedStop.corridor_side
                    ? humaniseEnum(selectedStop.corridor_side)
                    : "—"}
                </DescriptionRow>
                <DescriptionRow label="Coordinates">
                  {Number(selectedStop.lat).toFixed(5)},{" "}
                  {Number(selectedStop.lon).toFixed(5)}
                </DescriptionRow>
                {showDemand && demandByStopId?.[selectedStop.id] !== undefined ? (
                  <DescriptionRow label="Observed boardings">
                    {demandByStopId[selectedStop.id]}
                  </DescriptionRow>
                ) : null}
                <DescriptionRow label="Shelter">
                  {triState(selectedStop.has_shelter)}
                </DescriptionRow>
                <DescriptionRow label="Seating">
                  {triState(selectedStop.has_seating)}
                </DescriptionRow>
                <DescriptionRow label="Step-free access">
                  {triState(selectedStop.is_accessible)}
                </DescriptionRow>
              </dl>
            </PanelBody>
          </Panel>
        ) : null}
      </div>

      {/* Controls */}
      <div className="space-y-4">
        <Panel>
          <PanelHeader>
            <PanelTitle>Layers</PanelTitle>
          </PanelHeader>
          <PanelBody className="space-y-4">
            <div>
              <Label htmlFor="gis-route">Route</Label>
              <Select
                id="gis-route"
                className="mt-1.5"
                value={selectedRouteId ?? ""}
                onChange={(e) => update({ route: e.target.value })}
              >
                <option value="">All routes</option>
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.route_number} — {r.name}
                  </option>
                ))}
              </Select>
            </div>

            <label className="flex items-start gap-2 text-data-sm text-ink-700">
              <input
                type="checkbox"
                checked={showDemand}
                onChange={(e) => update({ demand: e.target.checked ? "1" : null })}
                className="mt-0.5 size-4 shrink-0 accent-engineering-600"
              />
              <span>
                Observed demand
                <span className="mt-0.5 block text-data-xs text-ink-500">
                  Marker area proportional to boardings from validated
                  observations.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2 text-data-sm text-ink-700">
              <input
                type="checkbox"
                checked={showCatchments}
                onChange={(e) => update({ catchments: e.target.checked ? "1" : null })}
                className="mt-0.5 size-4 shrink-0 accent-engineering-600"
              />
              <span>
                Stop catchments
                <span className="mt-0.5 block text-data-xs text-ink-500">
                  Straight-line radii, not walking distances.
                </span>
              </span>
            </label>

            {showCatchments ? (
              <div>
                <Label htmlFor="gis-radius">Catchment radius</Label>
                <Select
                  id="gis-radius"
                  className="mt-1.5"
                  value={String(radiusM)}
                  onChange={(e) => update({ radius: e.target.value })}
                >
                  {CATCHMENT_RADII_M.map((r) => (
                    <option key={r} value={r}>
                      {r} m
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}
          </PanelBody>
        </Panel>

        <Panel>
          <PanelBody>
            <MapLegend
              showCatchments={showCatchments}
              catchmentRadiusM={radiusM}
              showDemand={showDemand}
              hasUnpositionedStops={unpositionedCount > 0}
            />
          </PanelBody>
        </Panel>

        {/* Counts */}
        <Panel>
          <PanelHeader>
            <PanelTitle>In view</PanelTitle>
          </PanelHeader>
          <PanelBody>
            <dl className="divide-y divide-border-subtle">
              <DescriptionRow label="Routes">
                {selectedRouteId ? 1 : routes.length}
              </DescriptionRow>
              <DescriptionRow label="Alignments">
                {visibleAlignments.length}
              </DescriptionRow>
              <DescriptionRow label="Alignments with geometry">
                {visibleAlignments.filter((a) => a.path).length}
              </DescriptionRow>
              <DescriptionRow label="Stops">{stops.length}</DescriptionRow>
              {unpositionedCount > 0 ? (
                <DescriptionRow label="Awaiting position">
                  <span className="text-amber-700">{unpositionedCount}</span>
                </DescriptionRow>
              ) : null}
              <DescriptionRow label="Zones">{zones.length}</DescriptionRow>
              <DescriptionRow label="Total alignment length">
                {formatDistance(
                  visibleAlignments.reduce(
                    (acc, a) => acc + (Number(a.length_m) || 0),
                    0
                  )
                )}
              </DescriptionRow>
            </dl>
          </PanelBody>
        </Panel>

        <Button variant="secondary" className="w-full" onClick={handleExport}>
          <Download className="size-4" aria-hidden />
          Export GeoJSON
        </Button>
      </div>
    </div>
  );
}

function triState(value) {
  if (value === true) return "Yes";
  if (value === false) return "No";
  return <span className="text-ink-400">Not surveyed</span>;
}
