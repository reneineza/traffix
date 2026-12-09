"use client";

/**
 * Interactive network map.
 *
 * Leaflet touches `window` on import, so this component is loaded dynamically
 * with SSR disabled by its wrapper (`map-panel.js`).
 *
 * Layers rendered, in draw order:
 *   study area boundary → zone boundaries → stop catchments →
 *   route alignments → road segments → stops
 *
 * Stops are drawn last so they stay clickable above the lines.
 */

import { useEffect, useMemo, useRef } from "react";
import {
  Circle,
  GeoJSON,
  LayersControl,
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  Tooltip,
  useMap,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

import { lineCoords, parseGeometry } from "@/lib/engineering/geo.js";
import { formatDistance, formatNumber } from "@/lib/engineering/units.js";
import { CHART_SERIES, colourForKey } from "@/lib/utils.js";

/* -------------------------------------------------------------------------- */
/* Marker icons                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Stop markers are drawn as divIcons rather than image pins.
 *
 * It keeps the map free of extra asset requests, lets a marker carry a colour
 * and a label, and — importantly — lets an unpositioned stop be drawn
 * distinctly, so a placeholder position can never be mistaken for a surveyed
 * one.
 */
function stopIcon({ colour = "#2864a5", size = 11, needsPositioning = false, label = null }) {
  const ring = needsPositioning ? "#d89b36" : "#ffffff";
  const dash = needsPositioning
    ? "border-style:dashed;border-width:2px;"
    : "border-style:solid;border-width:2px;";

  return L.divIcon({
    className: "traffix-div-icon",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<span style="
      display:block;width:${size}px;height:${size}px;border-radius:9999px;
      background:${colour};border-color:${ring};${dash}
      box-shadow:0 1px 3px rgba(20,36,58,0.35);
      "${label ? ` title="${escapeHtml(label)}"` : ""}></span>`,
  });
}

function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
}

/* -------------------------------------------------------------------------- */
/* Fit to content                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Fit the viewport to the supplied bounds once, after the layers mount.
 *
 * Deliberately one-shot: refitting on every data change would yank the map
 * away from wherever the user had panned to.
 */
function FitBounds({ bounds }) {
  const map = useMap();
  const done = useRef(false);

  useEffect(() => {
    if (done.current || !bounds || bounds.length !== 2) return;
    const [[s, w], [n, e]] = bounds;
    if (![s, w, n, e].every(Number.isFinite)) return;
    // A single point gives a degenerate box; fall back to centring on it.
    if (s === n && w === e) {
      map.setView([s, w], 15);
    } else {
      map.fitBounds(bounds, { padding: [32, 32], maxZoom: 16 });
    }
    done.current = true;
  }, [bounds, map]);

  return null;
}

/* -------------------------------------------------------------------------- */
/* Map                                                                        */
/* -------------------------------------------------------------------------- */

export default function NetworkMap({
  mapConfig,
  stops = [],
  alignments = [],
  zones = [],
  segments = [],
  studyArea = null,
  catchments = null,
  catchmentRadiusM = null,
  demandByStopId = null,
  selectedRouteId = null,
  selectedStopId = null,
  onSelectStop = null,
  onSelectRoute = null,
  height = "32rem",
  className,
}) {
  // No mount flag is needed: this component is loaded through
  // `dynamic(..., { ssr: false })`, so it only ever renders in the browser
  // with the container already laid out.

  /* --- Colour per route, stable across renders -------------------------- */
  const routeColours = useMemo(() => {
    const ids = [...new Set(alignments.map((a) => a.route_id))];
    const map = new Map();
    ids.forEach((id, i) => map.set(id, CHART_SERIES[i % CHART_SERIES.length]));
    return map;
  }, [alignments]);

  /* --- Parsed geometry --------------------------------------------------- */
  const alignmentLines = useMemo(
    () =>
      alignments
        .map((a) => {
          const coords = lineCoords(a.path);
          if (!coords || coords.length < 2) return null;
          return {
            ...a,
            // GeoJSON is [lon, lat]; Leaflet wants [lat, lon].
            positions: coords.map(([lon, lat]) => [lat, lon]),
            colour: routeColours.get(a.route_id) ?? "#2864a5",
          };
        })
        .filter(Boolean),
    [alignments, routeColours]
  );

  const segmentLines = useMemo(
    () =>
      segments
        .map((s) => {
          const coords = lineCoords(s.path);
          if (!coords || coords.length < 2) return null;
          return { ...s, positions: coords.map(([lon, lat]) => [lat, lon]) };
        })
        .filter(Boolean),
    [segments]
  );

  const locatedStops = useMemo(
    () =>
      stops.filter(
        (s) => Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lon))
      ),
    [stops]
  );

  /* --- Demand scaling for proportional markers -------------------------- */
  const maxDemand = useMemo(() => {
    if (!demandByStopId) return 0;
    return Math.max(0, ...Object.values(demandByStopId).map((v) => Number(v) || 0));
  }, [demandByStopId]);

  /* --- Bounds ------------------------------------------------------------ */
  const bounds = useMemo(() => {
    const points = [];
    for (const s of locatedStops) points.push([Number(s.lat), Number(s.lon)]);
    for (const line of alignmentLines) points.push(...line.positions);

    if (points.length === 0) return null;

    let minLat = Infinity;
    let minLon = Infinity;
    let maxLat = -Infinity;
    let maxLon = -Infinity;
    for (const [lat, lon] of points) {
      if (lat < minLat) minLat = lat;
      if (lon < minLon) minLon = lon;
      if (lat > maxLat) maxLat = lat;
      if (lon > maxLon) maxLon = lon;
    }
    return [
      [minLat, minLon],
      [maxLat, maxLon],
    ];
  }, [locatedStops, alignmentLines]);

  return (
    <div className={className} style={{ height }}>
      <MapContainer
        center={mapConfig.defaultCentre}
        zoom={mapConfig.defaultZoom}
        scrollWheelZoom
        className="size-full rounded-panel"
      >
        <TileLayer
          url={mapConfig.tileUrl}
          attribution={mapConfig.attribution}
          subdomains={mapConfig.subdomains}
          maxZoom={mapConfig.maxZoom}
        />

        <FitBounds bounds={bounds} />

        <LayersControl position="topright">
          {/* Study area */}
          {studyArea ? (
            <LayersControl.Overlay checked name="Study area">
              <GeoJSON
                data={parseGeometry(studyArea)}
                style={{
                  color: "#14243a",
                  weight: 1.5,
                  fillColor: "#14243a",
                  fillOpacity: 0.04,
                  dashArray: "4 3",
                }}
              />
            </LayersControl.Overlay>
          ) : null}

          {/* Zones */}
          {zones.filter((z) => z.boundary).length > 0 ? (
            <LayersControl.Overlay name="Analysis zones">
              <GeoJSON
                data={{
                  type: "FeatureCollection",
                  features: zones
                    .filter((z) => z.boundary)
                    .map((z) => ({
                      type: "Feature",
                      geometry: parseGeometry(z.boundary),
                      properties: {
                        code: z.code,
                        name: z.name,
                        population: z.population,
                        populationSource: z.population_source,
                      },
                    })),
                }}
                style={{
                  color: "#6d87ac",
                  weight: 1,
                  fillColor: "#6d87ac",
                  fillOpacity: 0.08,
                }}
                onEachFeature={(feature, layer) => {
                  const p = feature.properties ?? {};
                  layer.bindPopup(
                    `<div style="padding:8px 10px">
                       <strong>${escapeHtml(p.name ?? "Zone")}</strong>
                       <div style="font-size:11px;color:#6b7280">${escapeHtml(p.code ?? "")}</div>
                       ${
                         p.population
                           ? `<div style="margin-top:4px;font-size:12px">Population: ${formatNumber(
                               Number(p.population)
                             )}</div>
                              <div style="font-size:10px;color:#6b7280">${escapeHtml(
                                p.populationSource ?? "No source recorded"
                              )}</div>`
                           : `<div style="margin-top:4px;font-size:11px;color:#6b7280">No population figure recorded</div>`
                       }
                     </div>`
                  );
                }}
              />
            </LayersControl.Overlay>
          ) : null}

          {/* Catchments. Labelled as straight-line everywhere they appear. */}
          {catchments && catchmentRadiusM ? (
            <LayersControl.Overlay checked name={`Stop catchments (${catchmentRadiusM} m, straight-line)`}>
              <>
                {locatedStops.map((s) => (
                  <Circle
                    key={`catchment-${s.id}`}
                    center={[Number(s.lat), Number(s.lon)]}
                    radius={catchmentRadiusM}
                    pathOptions={{
                      color: "#36866b",
                      weight: 1,
                      fillColor: "#36866b",
                      fillOpacity: 0.07,
                    }}
                  >
                    <Tooltip>
                      {s.name} — {catchmentRadiusM} m straight-line catchment.
                      Not a walking distance.
                    </Tooltip>
                  </Circle>
                ))}
              </>
            </LayersControl.Overlay>
          ) : null}

          {/* Road segments */}
          {segmentLines.length > 0 ? (
            <LayersControl.Overlay name="Road segments">
              <>
                {segmentLines.map((s) => (
                  <Polyline
                    key={`segment-${s.id}`}
                    positions={s.positions}
                    pathOptions={{
                      color: "#6b7280",
                      weight: 3,
                      opacity: 0.6,
                      dashArray: "6 4",
                    }}
                  >
                    <Popup>
                      <div className="px-3 py-2">
                        <p className="text-data-sm font-semibold text-navy-900">{s.name}</p>
                        <p className="font-mono text-data-xs text-ink-500">{s.code}</p>
                        <dl className="mt-1.5 space-y-0.5 text-data-xs">
                          <Row label="Length">{formatDistance(Number(s.length_m))}</Row>
                          {s.lanes ? <Row label="Lanes">{s.lanes}</Row> : null}
                          <Row label="Speed limit">
                            {s.speed_limit_kph ? `${s.speed_limit_kph} km/h` : "Not recorded"}
                          </Row>
                        </dl>
                      </div>
                    </Popup>
                  </Polyline>
                ))}
              </>
            </LayersControl.Overlay>
          ) : null}

          {/* Route alignments */}
          {alignmentLines.length > 0 ? (
            <LayersControl.Overlay checked name="Route alignments">
              <>
                {alignmentLines.map((a) => {
                  const dimmed = selectedRouteId && a.route_id !== selectedRouteId;
                  return (
                    <Polyline
                      key={`alignment-${a.id}`}
                      positions={a.positions}
                      pathOptions={{
                        color: a.colour,
                        weight: a.is_active ? 4 : 3,
                        opacity: dimmed ? 0.25 : a.is_active ? 0.9 : 0.65,
                        // An alternative alignment is dashed, so a proposal is
                        // never mistaken for the service in operation.
                        dashArray: a.kind === "baseline" ? null : "8 5",
                      }}
                      eventHandlers={
                        onSelectRoute
                          ? { click: () => onSelectRoute(a.route_id) }
                          : undefined
                      }
                    >
                      <Popup>
                        <div className="px-3 py-2">
                          <p className="text-data-sm font-semibold text-navy-900">{a.name}</p>
                          <p className="text-data-xs text-ink-500">
                            {a.kind === "baseline" ? "Baseline alignment" : "Alternative alignment"}
                            {a.is_active ? " · in service" : ""}
                          </p>
                          <dl className="mt-1.5 space-y-0.5 text-data-xs">
                            <Row label="Length">{formatDistance(Number(a.length_m))}</Row>
                            <Row label="Direction">{a.direction}</Row>
                            {a.vertex_count ? (
                              <Row label="Vertices">{a.vertex_count}</Row>
                            ) : null}
                          </dl>
                          {a.description ? (
                            <p className="mt-1.5 max-w-56 text-data-xs leading-relaxed text-ink-600">
                              {a.description}
                            </p>
                          ) : null}
                        </div>
                      </Popup>
                    </Polyline>
                  );
                })}
              </>
            </LayersControl.Overlay>
          ) : null}

          {/* Stops, drawn last so they sit above the lines */}
          <LayersControl.Overlay checked name="Stops">
            <>
              {locatedStops.map((s) => {
                const needsPositioning = s.metadata?.needsPositioning === true;
                const demand = demandByStopId?.[s.id];
                const hasDemand = Number.isFinite(Number(demand));

                // Marker size carries demand when a demand layer is supplied,
                // scaled by square root so area, not radius, is proportional.
                const size = hasDemand && maxDemand > 0
                  ? 9 + Math.sqrt(Number(demand) / maxDemand) * 17
                  : 11;

                const selected = selectedStopId === s.id;

                return (
                  <Marker
                    key={`stop-${s.id}`}
                    position={[Number(s.lat), Number(s.lon)]}
                    icon={stopIcon({
                      colour: needsPositioning
                        ? "#d89b36"
                        : selected
                          ? "#a33227"
                          : hasDemand
                            ? "#2864a5"
                            : colourForKey(s.corridor_side ?? "default"),
                      size: selected ? size + 4 : size,
                      needsPositioning,
                      label: s.name,
                    })}
                    eventHandlers={
                      onSelectStop ? { click: () => onSelectStop(s.id) } : undefined
                    }
                  >
                    <Popup>
                      <div className="px-3 py-2">
                        <p className="text-data-sm font-semibold text-navy-900">{s.name}</p>
                        <p className="font-mono text-data-xs text-ink-500">{s.code}</p>

                        {needsPositioning ? (
                          <p className="mt-1.5 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-data-xs leading-relaxed text-amber-900">
                            This position is a placeholder from the project
                            template, not a surveyed location. Move the stop to
                            its real position before using it in analysis.
                          </p>
                        ) : null}

                        <dl className="mt-1.5 space-y-0.5 text-data-xs">
                          {s.road_name ? <Row label="Road">{s.road_name}</Row> : null}
                          {s.corridor_side ? (
                            <Row label="Corridor">{s.corridor_side.replace(/_/g, " ")}</Row>
                          ) : null}
                          {s.stop_sequence ? (
                            <Row label="Stop number">{s.stop_sequence}</Row>
                          ) : null}
                          {Number.isFinite(Number(s.cumulative_distance_m)) ? (
                            <Row label="Chainage">
                              {formatDistance(Number(s.cumulative_distance_m))}
                            </Row>
                          ) : null}
                          {hasDemand ? (
                            <Row label="Boardings">{formatNumber(Number(demand))}</Row>
                          ) : null}
                          <Row label="Shelter">{yesNo(s.has_shelter)}</Row>
                          <Row label="Step-free">{yesNo(s.is_accessible)}</Row>
                        </dl>
                      </div>
                    </Popup>
                  </Marker>
                );
              })}
            </>
          </LayersControl.Overlay>
        </LayersControl>
      </MapContainer>
    </div>
  );
}

function Row({ label, children }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-ink-500">{label}</dt>
      <dd className="font-medium text-navy-900">{children}</dd>
    </div>
  );
}

/** Tri-state display: an unsurveyed attribute is not "No". */
function yesNo(value) {
  if (value === true) return "Yes";
  if (value === false) return "No";
  return "Not surveyed";
}
