import Link from "next/link";
import { MapPin, Plus, Route as RouteIcon } from "lucide-react";

import { requireProject } from "@/lib/auth/guards.js";
import {
  getAlignmentsGeoJson,
  getRoutes,
  getStops,
  getZones,
  getRoadSegments,
} from "@/lib/data/queries.js";
import { mapConfig } from "@/lib/supabase/config.js";
import { formatDistance } from "@/lib/engineering/units.js";
import { humaniseEnum, pluralise } from "@/lib/utils.js";
import { MapLegend, MapPanel } from "@/components/map/map-panel.js";
import {
  Alert,
  Badge,
  EmptyState,
  LinkButton,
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

export const metadata = { title: "Transport Network" };

export default async function NetworkPage({ params }) {
  const { projectId } = await params;
  const ctx = await requireProject(projectId, "network.view");
  const { can } = ctx;

  const [routes, stops, alignments, zones, segments] = await Promise.all([
    getRoutes(projectId),
    getStops(projectId),
    getAlignmentsGeoJson(projectId),
    getZones(projectId),
    getRoadSegments(projectId),
  ]);

  const unpositioned = stops.filter((s) => s.metadata?.needsPositioning === true);
  const withoutGeometry = alignments.filter((a) => !a.path);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Transport Network"
        description="Routes, their alignments, the ordered stops they serve, analysis zones and road segments. Everything here feeds the engineering analysis, so gaps are flagged rather than hidden."
        actions={
          can("network.edit") ? (
            <div className="flex gap-2">
              <LinkButton href={`/projects/${projectId}/network/stops`} variant="secondary">
                <MapPin className="size-4" aria-hidden />
                Stops
              </LinkButton>
              <LinkButton href={`/projects/${projectId}/network/routes/new`} variant="primary">
                <Plus className="size-4" aria-hidden />
                New route
              </LinkButton>
            </div>
          ) : null
        }
      />

      {/* Gaps that will degrade the analysis */}
      {unpositioned.length > 0 ? (
        <Alert tone="warning" className="mb-5" title="Stops awaiting their surveyed position">
          <p>
            {pluralise(unpositioned.length, "stop")} still hold the placeholder
            position created with the project template. While that is the case
            they have no chainage along the route, so no passenger load profile
            can be built, and they are excluded from accessibility analysis.
          </p>
          <p className="mt-2">
            <Link
              href={`/projects/${projectId}/network/stops`}
              className="font-medium underline underline-offset-2"
            >
              Position them now
            </Link>
          </p>
        </Alert>
      ) : null}

      {withoutGeometry.length > 0 ? (
        <Alert tone="info" className="mb-5" title="Alignments without geometry">
          <p>
            {pluralise(withoutGeometry.length, "alignment")} have no path drawn
            or imported yet, so their length is unknown. Route distance,
            boardings per kilometre, commercial speed and stop chainage all
            depend on it. Import a GeoJSON LineString, or draw the alignment on
            the map.
          </p>
        </Alert>
      ) : null}

      {/* Counts */}
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Routes" value={routes.length} />
        <StatTile
          label="Stops"
          value={stops.length}
          hint={
            unpositioned.length > 0
              ? `${unpositioned.length} awaiting position`
              : stops.length > 0
                ? "All positioned"
                : null
          }
          tone={unpositioned.length > 0 ? "caution" : "default"}
        />
        <StatTile
          label="Alignments"
          value={alignments.length}
          hint={
            withoutGeometry.length > 0
              ? `${withoutGeometry.length} without geometry`
              : alignments.length > 0
                ? "All have geometry"
                : null
          }
          tone={withoutGeometry.length > 0 ? "caution" : "default"}
        />
        <StatTile
          label="Analysis zones"
          value={zones.length}
          hint={
            zones.length === 0
              ? "Needed for zone-based OD coding"
              : `${zones.filter((z) => z.population && z.population_source).length} with cited population`
          }
        />
      </div>

      {/* Map */}
      <Panel className="mb-6">
        <PanelHeader
          actions={
            <LinkButton href={`/projects/${projectId}/gis`} variant="secondary" size="sm">
              Open GIS workspace
            </LinkButton>
          }
        >
          <PanelTitle>Network map</PanelTitle>
          <PanelDescription>
            {stops.length === 0 && alignments.filter((a) => a.path).length === 0
              ? "Nothing to show yet. Add stops and alignment geometry to see the network."
              : "Select a route or stop for its details."}
          </PanelDescription>
        </PanelHeader>
        <PanelBody className="p-0">
          <div className="grid lg:grid-cols-[1fr_15rem]">
            <MapPanel
              mapConfig={mapConfig()}
              stops={stops}
              alignments={alignments}
              zones={zones}
              segments={segments}
              height="28rem"
              className="p-3"
            />
            <div className="border-t border-border-subtle p-4 lg:border-l lg:border-t-0">
              <MapLegend hasUnpositionedStops={unpositioned.length > 0} />
            </div>
          </div>
        </PanelBody>
      </Panel>

      {/* Routes */}
      <Panel className="mb-6">
        <PanelHeader
          actions={
            can("network.edit") ? (
              <LinkButton
                href={`/projects/${projectId}/network/routes/new`}
                variant="secondary"
                size="sm"
              >
                <Plus className="size-3.5" aria-hidden />
                Add route
              </LinkButton>
            ) : null
          }
        >
          <PanelTitle>Routes</PanelTitle>
        </PanelHeader>

        {routes.length === 0 ? (
          <PanelBody>
            <EmptyState
              icon={RouteIcon}
              title="No routes yet"
              description="A route is the logical service; its physical path lives in one or more alignments, which is what makes a lower-road versus upper-road comparison possible. Create a route, then draw or import its alignments."
              action={
                can("network.edit") ? (
                  <LinkButton
                    href={`/projects/${projectId}/network/routes/new`}
                    variant="primary"
                  >
                    Create a route
                  </LinkButton>
                ) : null
              }
            />
          </PanelBody>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Route</TH>
                <TH>Origin → Destination</TH>
                <TH>Alignments</TH>
                <TH numeric>Length</TH>
                <TH numeric>Capacity</TH>
                <TH numeric>Headway</TH>
              </TR>
            </THead>
            <TBody>
              {routes.map((r) => {
                const active =
                  r.route_alignments?.find((a) => a.is_active) ??
                  r.route_alignments?.[0] ??
                  null;
                return (
                  <TR key={r.id}>
                    <TD>
                      <Link
                        href={`/projects/${projectId}/network/routes/${r.id}`}
                        className="font-medium text-engineering-700 hover:underline"
                      >
                        {r.route_number}
                      </Link>
                      <p className="mt-0.5 text-data-xs text-ink-600">{r.name}</p>
                      <p className="mt-0.5 text-data-xs text-ink-500">
                        {humaniseEnum(r.direction)}
                        {r.operator_name ? ` · ${r.operator_name}` : ""}
                      </p>
                    </TD>

                    <TD className="text-data-xs">
                      {r.origin_name ?? "—"}
                      {" → "}
                      {r.destination_name ?? "—"}
                    </TD>

                    <TD>
                      <div className="space-y-1">
                        {(r.route_alignments ?? []).length === 0 ? (
                          <span className="text-data-xs text-ink-400">None</span>
                        ) : (
                          r.route_alignments.map((a) => (
                            <div key={a.id} className="flex items-center gap-1.5">
                              <Badge tone={a.kind === "baseline" ? "info" : "neutral"}>
                                {a.kind === "baseline" ? "Baseline" : humaniseEnum(a.kind)}
                              </Badge>
                              <span className="text-data-xs text-ink-600">{a.name}</span>
                              {!a.length_m ? (
                                <span
                                  className="text-data-xs text-amber-700"
                                  title="No geometry drawn or imported"
                                >
                                  no geometry
                                </span>
                              ) : null}
                            </div>
                          ))
                        )}
                      </div>
                    </TD>

                    <TD numeric>
                      {active?.length_m ? (
                        formatDistance(Number(active.length_m))
                      ) : (
                        <span className="text-ink-400" title="No alignment geometry">
                          —
                        </span>
                      )}
                    </TD>

                    <TD numeric>
                      {r.vehicle_capacity ?? (
                        <span
                          className="text-ink-400"
                          title="Not recorded. Load factors are withheld until a capacity is known."
                        >
                          —
                        </span>
                      )}
                    </TD>

                    <TD numeric>
                      {r.headway_minutes ? (
                        `${r.headway_minutes} min`
                      ) : (
                        <span
                          className="text-ink-400"
                          title="Not recorded. Frequency and offered capacity are withheld."
                        >
                          —
                        </span>
                      )}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Panel>

      {/* Zones and segments */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel>
          <PanelHeader>
            <PanelTitle>Analysis zones</PanelTitle>
            <PanelDescription>
              Used for zone-based origin-destination coding and population
              accessibility.
            </PanelDescription>
          </PanelHeader>
          {zones.length === 0 ? (
            <PanelBody>
              <p className="text-data-sm text-ink-500">
                No zones defined. Origin-destination interviews can still be
                coded to stops or place names without them.
              </p>
            </PanelBody>
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Zone</TH>
                  <TH numeric>Population</TH>
                  <TH>Source</TH>
                </TR>
              </THead>
              <TBody>
                {zones.map((z) => (
                  <TR key={z.id}>
                    <TD>
                      <span className="font-medium">{z.name}</span>
                      <p className="font-mono text-data-xs text-ink-500">{z.code}</p>
                    </TD>
                    <TD numeric>
                      {z.population ?? <span className="text-ink-400">—</span>}
                    </TD>
                    <TD className="text-data-xs">
                      {z.population_source ? (
                        <span className="text-ink-600">{z.population_source}</span>
                      ) : (
                        <span
                          className="text-amber-700"
                          title="Population coverage is only reported for zones with a cited figure."
                        >
                          No citation
                        </span>
                      )}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Panel>

        <Panel>
          <PanelHeader>
            <PanelTitle>Road segments</PanelTitle>
            <PanelDescription>
              The stretches between reference points used for travel-time runs
              and traffic counts.
            </PanelDescription>
          </PanelHeader>
          {segments.length === 0 ? (
            <PanelBody>
              <p className="text-data-sm text-ink-500">
                No segments defined. Speed-delay observations can reference the
                stops at each end instead.
              </p>
            </PanelBody>
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Segment</TH>
                  <TH numeric>Length</TH>
                  <TH numeric>Speed limit</TH>
                </TR>
              </THead>
              <TBody>
                {segments.map((s) => (
                  <TR key={s.id}>
                    <TD>
                      <span className="font-medium">{s.name}</span>
                      <p className="font-mono text-data-xs text-ink-500">{s.code}</p>
                    </TD>
                    <TD numeric>
                      {s.length_m ? formatDistance(Number(s.length_m)) : "—"}
                    </TD>
                    <TD numeric>
                      {s.speed_limit_kph ? (
                        `${s.speed_limit_kph} km/h`
                      ) : (
                        <span className="text-ink-400">—</span>
                      )}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Panel>
      </div>
    </div>
  );
}
