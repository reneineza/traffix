import { CompositionChart, HourlyFlowChart } from "@/components/charts/index.js";
import { formatNumber } from "@/lib/engineering/units.js";
import { formatTime, humaniseEnum } from "@/lib/utils.js";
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

/** Traffic volume analysis. */
export function TrafficVolumeView({ result }) {
  const {
    totals,
    hourlyProfile,
    composition,
    peakHour,
    byDirection,
    directionalSplit,
    bySegment,
    turningMovements,
  } = result.data;

  return (
    <div className="space-y-5">
      {/* Headline figures */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Total vehicles counted"
          value={formatNumber(totals.totalVehicles)}
          hint={`Over ${formatNumber(totals.observedMinutes)} minutes of counting`}
          confidence={result.confidence}
        />
        <StatTile
          label="Peak hour volume"
          value={peakHour ? formatNumber(peakHour.volume) : null}
          unit="veh/h"
          hint={
            peakHour
              ? `Starting ${formatTime(peakHour.startTime)}`
              : null
          }
          unavailableReason="Peak hour needs consecutive intervals covering a full 60 minutes."
        />
        <StatTile
          label="Peak hour factor"
          value={
            peakHour?.peakHourFactor !== null && peakHour?.peakHourFactor !== undefined
              ? formatNumber(peakHour.peakHourFactor, { dp: 2 })
              : null
          }
          hint={
            peakHour
              ? `Busiest ${peakHour.subIntervalMinutes} min: ${formatNumber(peakHour.peakSubInterval)} veh`
              : null
          }
          unavailableReason="Requires a complete peak hour."
          tone={
            peakHour?.peakHourFactor !== null &&
            peakHour?.peakHourFactor !== undefined &&
            peakHour.peakHourFactor < 0.8
              ? "caution"
              : "default"
          }
        />
        <StatTile
          label="Mean hourly flow"
          value={
            totals.meanHourlyFlow !== null
              ? formatNumber(totals.meanHourlyFlow, { dp: 0 })
              : null
          }
          unit="veh/h"
          hint="Mean of the interval flow rates"
        />
      </div>

      {peakHour?.peakHourFactor !== null &&
      peakHour?.peakHourFactor !== undefined &&
      peakHour.peakHourFactor < 0.8 ? (
        <Alert tone="info" title="Demand is concentrated within the peak hour">
          A peak hour factor of {peakHour.peakHourFactor.toFixed(2)} means
          arrivals are uneven: the busiest{" "}
          {peakHour.subIntervalMinutes}-minute interval carried{" "}
          {formatNumber(peakHour.peakSubInterval)} vehicles, which if sustained
          would be{" "}
          {formatNumber(peakHour.peakSubInterval * (60 / peakHour.subIntervalMinutes))}{" "}
          veh/h — well above the hourly figure. Capacity assessment should
          account for the short surge, not only the hourly mean.
        </Alert>
      ) : null}

      {/* Hourly profile */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Hourly flow profile</PanelTitle>
          <PanelDescription>
            Hours counted in full are shown as counts. Partially counted hours
            are scaled to an hourly equivalent and shown separately, because a
            scaled figure is an estimate.
          </PanelDescription>
        </PanelHeader>
        <PanelBody>
          <HourlyFlowChart data={hourlyProfile} peakHour={peakHour} />
        </PanelBody>
      </Panel>

      {/* Composition and direction */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel>
          <PanelHeader>
            <PanelTitle>Traffic composition</PanelTitle>
            <PanelDescription>
              By the classification scheme configured for this project.
            </PanelDescription>
          </PanelHeader>
          <PanelBody>
            <CompositionChart data={composition} />
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader>
            <PanelTitle>Directional volumes</PanelTitle>
            <PanelDescription>
              {directionalSplit
                ? `The heavier direction (${humaniseEnum(directionalSplit.heavierDirection)}) carries ${(directionalSplit.heavierShare * 100).toFixed(0)}% of traffic.`
                : "Counts by direction of travel."}
            </PanelDescription>
          </PanelHeader>
          <PanelBody className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>Direction</TH>
                  <TH numeric>Vehicles</TH>
                  <TH numeric>Mean flow</TH>
                  <TH numeric>Peak flow</TH>
                  <TH numeric>Intervals</TH>
                </TR>
              </THead>
              <TBody>
                {byDirection.map((d) => (
                  <TR key={d.direction}>
                    <TD>{humaniseEnum(d.direction)}</TD>
                    <TD numeric className="font-medium">
                      {formatNumber(d.totalVehicles)}
                    </TD>
                    <TD numeric>
                      {d.meanHourlyFlow !== null
                        ? `${formatNumber(d.meanHourlyFlow, { dp: 0 })} veh/h`
                        : "—"}
                    </TD>
                    <TD numeric>
                      {d.maxHourlyFlow !== null
                        ? `${formatNumber(d.maxHourlyFlow, { dp: 0 })} veh/h`
                        : "—"}
                    </TD>
                    <TD numeric className="text-ink-500">
                      {d.intervalCount}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </PanelBody>
        </Panel>
      </div>

      {/* Turning movements */}
      {turningMovements && turningMovements.length > 0 ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Turning movements by approach</PanelTitle>
          </PanelHeader>
          <PanelBody className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>Approach</TH>
                  <TH numeric>Left</TH>
                  <TH numeric>Through</TH>
                  <TH numeric>Right</TH>
                  <TH numeric>U-turn</TH>
                  <TH numeric>Total</TH>
                  <TH numeric>Through share</TH>
                </TR>
              </THead>
              <TBody>
                {turningMovements.map((a) => (
                  <TR key={a.approach}>
                    <TD className="font-medium">{a.approach}</TD>
                    <TD numeric>{formatNumber(a.left)}</TD>
                    <TD numeric>{formatNumber(a.through)}</TD>
                    <TD numeric>{formatNumber(a.right)}</TD>
                    <TD numeric>{formatNumber(a.uturn)}</TD>
                    <TD numeric className="font-medium">
                      {formatNumber(a.total)}
                    </TD>
                    <TD numeric>
                      {a.throughShare !== null
                        ? `${(a.throughShare * 100).toFixed(0)}%`
                        : "—"}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </PanelBody>
        </Panel>
      ) : null}

      {/* By segment */}
      {bySegment.filter((s) => s.segmentId).length > 0 ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Volumes by count location</PanelTitle>
          </PanelHeader>
          <PanelBody className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>Location</TH>
                  <TH numeric>Vehicles</TH>
                  <TH numeric>Mean flow</TH>
                  <TH numeric>Peak flow</TH>
                  <TH numeric>Minutes counted</TH>
                </TR>
              </THead>
              <TBody>
                {bySegment
                  .filter((s) => s.segmentId)
                  .map((s) => (
                    <TR key={s.segmentId}>
                      <TD>
                        <span className="font-medium">{s.segmentName ?? "Unnamed"}</span>
                        {s.segmentCode ? (
                          <p className="font-mono text-data-xs text-ink-500">
                            {s.segmentCode}
                          </p>
                        ) : null}
                      </TD>
                      <TD numeric className="font-medium">
                        {formatNumber(s.totalVehicles)}
                      </TD>
                      <TD numeric>
                        {s.meanHourlyFlow !== null
                          ? `${formatNumber(s.meanHourlyFlow, { dp: 0 })} veh/h`
                          : "—"}
                      </TD>
                      <TD numeric>
                        {s.maxHourlyFlow !== null
                          ? `${formatNumber(s.maxHourlyFlow, { dp: 0 })} veh/h`
                          : "—"}
                      </TD>
                      <TD numeric className="text-ink-500">
                        {s.minutes}
                      </TD>
                    </TR>
                  ))}
              </TBody>
            </Table>
          </PanelBody>
        </Panel>
      ) : null}
    </div>
  );
}
