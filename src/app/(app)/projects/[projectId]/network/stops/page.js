import { requireProject } from "@/lib/auth/guards.js";
import { getStops, getZones } from "@/lib/data/queries.js";
import { mapConfig } from "@/lib/supabase/config.js";
import { Alert, PageHeader } from "@/components/ui/index.js";
import { StopsManager } from "./stops-manager.js";

export const metadata = { title: "Stops" };

/**
 * Stop management.
 *
 * The main job of this page in practice is positioning: stops created from a
 * project template carry a placeholder position, and until they are moved to
 * their surveyed location they have no chainage and are excluded from
 * accessibility analysis.
 */
export default async function StopsPage({ params }) {
  const { projectId } = await params;
  const ctx = await requireProject(projectId, "network.view");

  const [stops, zones] = await Promise.all([
    getStops(projectId),
    getZones(projectId),
  ]);

  const unpositioned = stops.filter((s) => s.metadata?.needsPositioning === true);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Stops"
        description="Stops, terminals and survey points. A stop needs its surveyed position before it can contribute chainage to a load profile or a catchment to the accessibility analysis."
      />

      {unpositioned.length > 0 ? (
        <Alert
          tone="warning"
          className="mb-5"
          title={`${unpositioned.length} stop${unpositioned.length === 1 ? "" : "s"} awaiting a surveyed position`}
        >
          <p>
            These were created from the project template with a placeholder
            position. While that is the case they are drawn on the map with a
            dashed outline, excluded from accessibility analysis, and contribute
            no chainage — so no passenger load profile can be built along the
            route.
          </p>
          <p className="mt-2">
            Position them from reconnaissance: tap the map, or enter the
            coordinates directly.
          </p>
        </Alert>
      ) : null}

      <StopsManager
        projectId={projectId}
        stops={stops}
        zones={zones}
        mapConfig={mapConfig()}
        canEdit={ctx.can("network.edit")}
      />
    </div>
  );
}
