import { notFound } from "next/navigation";

import { requireProject } from "@/lib/auth/guards.js";
import {
  getAlignmentsGeoJson,
  getRoute,
  getRouteStops,
  getStops,
} from "@/lib/data/queries.js";
import { mapConfig } from "@/lib/supabase/config.js";
import { formatDistance } from "@/lib/engineering/units.js";
import { humaniseEnum } from "@/lib/utils.js";
import { MapPanel } from "@/components/map/map-panel.js";
import {
  Alert,
  Badge,
  PageHeader,
  Panel,
  PanelBody,
  PanelDescription,
  PanelHeader,
  PanelTitle,
  StatTile,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui/index.js";

import { AlignmentManager } from "./alignment-manager.js";
import { StopSequenceEditor } from "./stop-sequence-editor.js";

export async function generateMetadata({ params }) {
  const { projectId, routeId } = await params;
  const route = await getRoute(projectId, routeId);
  return { title: route ? `Route ${route.route_number}` : "Route" };
}

export default async function RouteDetailPage({ params, searchParams }) {
  const { projectId, routeId } = await params;
  const query = await searchParams;
  const ctx = await requireProject(projectId, "network.view");

  const direction = typeof query?.direction === "string" ? query.direction : "outbound";

  const [route, routeStops, allStops, alignments] = await Promise.all([
    getRoute(projectId, routeId),
    getRouteStops(projectId, routeId, { direction }),
    getStops(projectId),
    getAlignmentsGeoJson(projectId, { routeId }),
  ]);

  if (!route) notFound();

  const activeAlignment =
    route.route_alignments?.find((a) => a.is_active) ??
    route.route_alignments?.[0] ??
    null;

  const withoutChainage = routeStops.filter(
    (s) => s.cumulativeDistanceM === null
  ).length;

  // Only the stops on this route are drawn, with their sequence attached.
  const mapStops = routeStops
    .map((rs) => {
      const stop = allStops.find((s) => s.id === rs.id);
      return stop
        ? { ...stop, stop_sequence: rs.stopSequence, cumulative_distance_m: rs.cumulativeDistanceM }
        : null;
    })
    .filter(Boolean);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={`Route ${route.route_number}`}
        description={`${route.name} · ${route.origin_name ?? "—"} → ${route.destination_name ?? "—"}`}
      />

      {/* Figures */}
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Route length"
          value={
            activeAlignment?.length_m
              ? formatDistance(Number(activeAlignment.length_m))
              : null
          }
          unavailableReason="No alignment geometry has been drawn or imported."
        />
        <StatTile
          label="Stops"
          value={routeStops.length}
          hint={`In the ${humaniseEnum(direction).toLowerCase()} direction`}
        />
        <StatTile
          label="Vehicle capacity"
          value={route.vehicle_capacity}
          unit="passengers"
          unavailableReason="Not recorded. Load factors are withheld until it is."
        />
        <StatTile
          label="Headway"
          value={route.headway_minutes}
          unit="min"
          unavailableReason="Not recorded. Frequency and offered capacity are withheld."
        />
      </div>

      {withoutChainage > 0 && activeAlignment?.length_m ? (
        <Alert tone="info" className="mb-5" title="Stops without chainage">
          {withoutChainage} stop{withoutChainage === 1 ? "" : "s"} have no
          measured distance along the route. Recompute the chainage below to
          enable the passenger load profile and stop spacing analysis.
        </Alert>
      ) : null}

      {/* Map */}
      <Panel className="mb-5">
        <PanelHeader>
          <PanelTitle>Route map</PanelTitle>
          <PanelDescription>
            Alignments and the stops served in the {humaniseEnum(direction).toLowerCase()}{" "}
            direction.
          </PanelDescription>
        </PanelHeader>
        <PanelBody className="p-3">
          <MapPanel
            mapConfig={mapConfig()}
            stops={mapStops}
            alignments={alignments}
            selectedRouteId={routeId}
            height="26rem"
          />
        </PanelBody>
      </Panel>

      {/* Alignments */}
      <AlignmentManager
        projectId={projectId}
        routeId={routeId}
        alignments={route.route_alignments ?? []}
        canEdit={ctx.can("network.edit")}
        className="mb-5"
      />

      {/* Stop sequence */}
      <StopSequenceEditor
        projectId={projectId}
        routeId={routeId}
        direction={direction}
        routeStops={routeStops}
        allStops={allStops}
        alignments={route.route_alignments ?? []}
        canEdit={ctx.can("network.edit")}
        className="mb-5"
      />

      {/* Route metadata */}
      {route.metadata?.templateSequence?.length > 0 ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Place sequence from the project brief</PanelTitle>
            <PanelDescription>
              As stated in the assignment brief. These became the initial stop
              records; their surveyed positions and the alignment between them
              come from reconnaissance.
            </PanelDescription>
          </PanelHeader>
          <PanelBody>
            <ol className="flex flex-wrap items-center gap-x-2 gap-y-2">
              {route.metadata.templateSequence.map((place, i) => (
                <li key={i} className="flex items-center gap-2">
                  <span className="rounded-control border border-border-subtle bg-surface-sunken px-2 py-1 text-data-sm text-ink-700">
                    {place}
                  </span>
                  {i < route.metadata.templateSequence.length - 1 ? (
                    <span className="text-ink-400" aria-hidden>
                      →
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>
          </PanelBody>
        </Panel>
      ) : null}

      {route.source_note ? (
        <Alert tone="neutral" className="mt-5" title="How this route was defined">
          {route.source_note}
        </Alert>
      ) : null}
    </div>
  );
}
