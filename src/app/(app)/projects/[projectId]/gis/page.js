import { requireProject } from "@/lib/auth/guards.js";
import {
  getAlignmentsGeoJson,
  getRoutes,
  getRoadSegments,
  getStops,
  getZones,
} from "@/lib/data/queries.js";
import { runAnalysis } from "@/lib/data/analysis-runner.js";
import { mapConfig } from "@/lib/supabase/config.js";
import { CONFIDENCE } from "@/lib/engineering/result.js";
import { PageHeader } from "@/components/ui/index.js";
import { GisWorkspace } from "./gis-workspace.js";

export const metadata = { title: "GIS Workspace" };

/**
 * GIS workspace.
 *
 * The map is connected to the project data rather than being a separate viewer:
 * demand from the boarding analysis can be shown as proportional stop markers,
 * and catchments are drawn from the accessibility analysis with its Euclidean
 * caveat carried through to the legend.
 */
export default async function GisPage({ params, searchParams }) {
  const { projectId } = await params;
  const query = await searchParams;
  await requireProject(projectId, "network.view");

  const routeId = typeof query?.route === "string" ? query.route : null;
  const radiusM = Number(query?.radius ?? 400);
  const showDemand = query?.demand === "1";
  const showCatchments = query?.catchments === "1";

  const [routes, stops, alignments, zones, segments] = await Promise.all([
    getRoutes(projectId),
    getStops(projectId),
    getAlignmentsGeoJson(projectId),
    getZones(projectId),
    getRoadSegments(projectId),
  ]);

  // Demand overlay, computed from the same analysis the Engineering Analysis
  // page uses, so the two can never disagree.
  let demandByStopId = null;
  let demandResult = null;

  if (showDemand) {
    demandResult = await runAnalysis(projectId, "boarding_alighting", {
      routeIds: routeId ? [routeId] : null,
    });

    if (demandResult.confidence !== CONFIDENCE.INSUFFICIENT) {
      demandByStopId = Object.fromEntries(
        (demandResult.data.byStop ?? [])
          .filter((s) => s.stopId)
          .map((s) => [s.stopId, s.boardings])
      );
    }
  }

  const unpositioned = stops.filter((s) => s.metadata?.needsPositioning === true);

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="GIS Workspace"
        description="Routes, alignments, stops, zones and analysis layers on one map. Select a route to isolate it, or overlay observed demand and stop catchments."
      />

      <GisWorkspace
        projectId={projectId}
        mapConfig={mapConfig()}
        routes={routes}
        stops={stops}
        alignments={alignments}
        zones={zones}
        segments={segments}
        selectedRouteId={routeId}
        radiusM={radiusM}
        showDemand={showDemand}
        showCatchments={showCatchments}
        demandByStopId={demandByStopId}
        demandUnavailableReason={
          showDemand && demandResult?.confidence === CONFIDENCE.INSUFFICIENT
            ? demandResult.limitations[0]
            : null
        }
        unpositionedCount={unpositioned.length}
      />
    </div>
  );
}
