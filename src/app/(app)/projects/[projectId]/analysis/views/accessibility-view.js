import { formatDistance, formatNumber } from "@/lib/engineering/units.js";
import { humaniseEnum } from "@/lib/utils.js";
import {
  Alert,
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

/**
 * Accessibility analysis.
 *
 * The Euclidean caveat is stated at the top of the view, not tucked into a
 * footnote, because the single most likely misreading of this page is to treat
 * a 400 m circle as a 400 m walk.
 */
export function AccessibilityView({ result }) {
  const {
    radiusM,
    requestedWalkingDistanceM,
    circuityFactor,
    coverage,
    stopSpacing,
    population,
    byCorridorSide,
    facilities,
    catchments,
  } = result.data;

  return (
    <div className="space-y-5">
      {/* The caveat, first */}
      <Alert tone="warning" title="These catchments are straight-line distances">
        <p>
          Each catchment is a circle of {formatNumber(radiusM, { dp: 0 })} m
          radius drawn around the stop. It is not a walking isochrone. The area
          genuinely reachable on foot within{" "}
          {formatNumber(requestedWalkingDistanceM, { dp: 0 })} m of walking is
          smaller, because people follow streets and paths rather than straight
          lines.
        </p>
        <p className="mt-2">
          This matters particularly when comparing the lower road with the upper
          road (DBL): two stops a short straight-line distance apart can involve
          a substantial climb or a long detour to a crossing. No routable
          pedestrian network is available for this study area, so network-distance
          catchments cannot be computed.
        </p>
      </Alert>

      {/* Headline figures */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Stops with catchments"
          value={formatNumber(coverage.stopCount)}
          hint={
            coverage.unlocatedStopCount > 0
              ? `${coverage.unlocatedStopCount} excluded — no coordinates`
              : null
          }
          confidence={result.confidence}
        />
        <StatTile
          label="Catchment radius"
          value={formatNumber(radiusM, { dp: 0 })}
          unit="m"
          hint={
            circuityFactor
              ? `From ${requestedWalkingDistanceM} m walking ÷ ${circuityFactor} circuity`
              : "Straight-line, no circuity factor applied"
          }
        />
        <StatTile
          label="Mean stop spacing"
          value={
            stopSpacing.meanSpacingM !== null
              ? formatNumber(stopSpacing.meanSpacingM, { dp: 0 })
              : null
          }
          unit="m"
          hint={
            stopSpacing.minSpacingM !== null
              ? `Range ${formatNumber(stopSpacing.minSpacingM, { dp: 0 })}–${formatNumber(stopSpacing.maxSpacingM, { dp: 0 })} m`
              : null
          }
          unavailableReason="Stops have no measured chainage along the route."
        />
        <StatTile
          label="Population within catchment"
          value={
            population.reportable && population.populationServed !== null
              ? formatNumber(population.populationServed)
              : null
          }
          unit="people"
          hint={
            population.reportable && population.coverageShare !== null
              ? `${(population.coverageShare * 100).toFixed(0)}% of ${formatNumber(population.populationTotal)} in zones with cited figures`
              : null
          }
          unavailableReason="No analysis zone carries a population figure with a source citation."
        />
      </div>

      {/* Corridor comparison */}
      {byCorridorSide.length > 1 ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Comparison by corridor side</PanelTitle>
            <PanelDescription>
              Stop provision on each side of the corridor, and the straight-line
              distance a passenger would face to reach the other side.
            </PanelDescription>
          </PanelHeader>
          <PanelBody className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>Corridor side</TH>
                  <TH numeric>Stops</TH>
                  <TH numeric>With shelter</TH>
                  <TH numeric>Step-free</TH>
                  <TH numeric>Mean distance to other side</TH>
                  <TH numeric>Worst case</TH>
                </TR>
              </THead>
              <TBody>
                {byCorridorSide.map((c) => (
                  <TR key={c.corridorSide}>
                    <TD className="font-medium">{humaniseEnum(c.corridorSide)}</TD>
                    <TD numeric className="font-medium">
                      {c.stopCount}
                    </TD>
                    <TD numeric>{c.stopsWithShelter}</TD>
                    <TD numeric>{c.stopsStepFree}</TD>
                    <TD numeric>
                      {c.meanDistanceToOtherSideM !== null
                        ? formatDistance(c.meanDistanceToOtherSideM)
                        : "—"}
                    </TD>
                    <TD numeric>
                      {c.maxDistanceToOtherSideM !== null
                        ? formatDistance(c.maxDistanceToOtherSideM)
                        : "—"}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <p className="border-t border-border-subtle px-3 py-2 text-data-xs leading-relaxed text-ink-500">
              Distances between corridor sides are straight-line and therefore
              a lower bound on the real walk. Which side serves demand better
              cannot be read from this table alone — it depends on where
              passengers actually board, which comes from the demand analysis.
            </p>
          </PanelBody>
        </Panel>
      ) : null}

      {/* Stop spacing */}
      {stopSpacing.pairs.length > 0 ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Stop spacing</PanelTitle>
            <PanelDescription>
              Distance between consecutive stops along the route, with the
              straight-line distance for comparison.
            </PanelDescription>
          </PanelHeader>
          <PanelBody className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>From</TH>
                  <TH>To</TH>
                  <TH numeric>Along route</TH>
                  <TH numeric>Straight line</TH>
                  <TH numeric>Directness</TH>
                </TR>
              </THead>
              <TBody>
                {stopSpacing.pairs.map((p) => {
                  const ratio =
                    p.straightLineM > 0 ? p.alongRouteM / p.straightLineM : null;
                  return (
                    <TR key={`${p.fromStopId}-${p.toStopId}`}>
                      <TD className="font-medium">{p.fromName}</TD>
                      <TD className="font-medium">{p.toName}</TD>
                      <TD numeric>{formatDistance(p.alongRouteM)}</TD>
                      <TD numeric className="text-ink-500">
                        {formatDistance(p.straightLineM)}
                      </TD>
                      <TD numeric>
                        {ratio !== null ? (
                          <span
                            title="Route distance divided by straight-line distance. A high value means the route deviates between these stops."
                            className={ratio > 1.4 ? "text-amber-700" : undefined}
                          >
                            {ratio.toFixed(2)}×
                          </span>
                        ) : (
                          "—"
                        )}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </PanelBody>
        </Panel>
      ) : null}

      {/* Population coverage detail */}
      {population.reportable && population.servedZones.length > 0 ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Zones within a stop catchment</PanelTitle>
            <PanelDescription>{population.method}</PanelDescription>
          </PanelHeader>
          <PanelBody className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>Zone</TH>
                  <TH numeric>Population</TH>
                  <TH>Source</TH>
                  <TH>Nearest stop</TH>
                  <TH numeric>Distance</TH>
                </TR>
              </THead>
              <TBody>
                {population.servedZones.map((z) => (
                  <TR key={z.zoneId}>
                    <TD>
                      <span className="font-medium">{z.name}</span>
                      <p className="font-mono text-data-xs text-ink-500">{z.code}</p>
                    </TD>
                    <TD numeric className="font-medium">
                      {formatNumber(z.population)}
                    </TD>
                    <TD className="text-data-xs text-ink-600">{z.populationSource}</TD>
                    <TD className="text-data-xs">{z.nearestStopName}</TD>
                    <TD numeric>{formatDistance(z.distanceM)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </PanelBody>
        </Panel>
      ) : null}

      {/* Stop facilities */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Stop facilities</PanelTitle>
          <PanelDescription>
            From stop observation surveys. Where a stop has not been surveyed,
            its provision is unknown rather than absent.
          </PanelDescription>
        </PanelHeader>
        <PanelBody>
          <div className="grid gap-3 sm:grid-cols-3">
            <StatTile
              label="With shelter"
              value={formatNumber(facilities.withShelter)}
              hint={
                facilities.shelterShare !== null
                  ? `${(facilities.shelterShare * 100).toFixed(0)}% of surveyed stops`
                  : null
              }
            />
            <StatTile
              label="Step-free access"
              value={formatNumber(facilities.stepFree)}
            />
            <StatTile
              label="Not yet surveyed"
              value={facilities.unknown > 0 ? formatNumber(facilities.unknown) : null}
              hint={facilities.unknown > 0 ? "Facility provision unknown" : null}
              unavailableReason="Every stop has been surveyed."
              tone={facilities.unknown > 0 ? "caution" : "default"}
            />
          </div>
        </PanelBody>
      </Panel>

      {/* Catchment list */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Stop catchments</PanelTitle>
          <PanelDescription>
            {formatNumber(catchments.length)} catchments at{" "}
            {formatNumber(radiusM, { dp: 0 })} m straight-line radius.
            {coverage.overlappingPairs > 0
              ? ` ${coverage.overlappingPairs} pairs overlap, so the areas cannot simply be added.`
              : ""}
          </PanelDescription>
        </PanelHeader>
        <PanelBody className="p-0">
          <Table>
            <THead>
              <TR>
                <TH>Stop</TH>
                <TH>Corridor side</TH>
                <TH>Road</TH>
                <TH numeric>Catchment area</TH>
              </TR>
            </THead>
            <TBody>
              {catchments.map((c) => (
                <TR key={c.stopId}>
                  <TD>
                    <span className="font-medium">{c.name}</span>
                    <p className="font-mono text-data-xs text-ink-500">{c.code}</p>
                  </TD>
                  <TD className="text-data-xs">
                    {c.corridorSide ? humaniseEnum(c.corridorSide) : "—"}
                  </TD>
                  <TD className="text-data-xs">{c.roadName ?? "—"}</TD>
                  <TD numeric>
                    {formatNumber(c.areaM2 / 10000, { dp: 2 })} ha
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </PanelBody>
      </Panel>
    </div>
  );
}
