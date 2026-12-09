import {
  DemandProfileChart,
  PeriodComparisonChart,
} from "@/components/charts/index.js";
import { formatDistance, formatNumber } from "@/lib/engineering/units.js";
import { humaniseEnum } from "@/lib/utils.js";
import {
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

/** Passenger boarding and alighting analysis. */
export function BoardingAlightingView({ result }) {
  const { totals, byStop, byPeriod, byDirection, busiestByBoardings } = result.data;

  return (
    <div className="space-y-5">
      {/* Headline figures */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Total boardings"
          value={formatNumber(totals.boardings)}
          unit="passengers"
          hint={`Across ${formatNumber(totals.observationCount)} observations`}
          confidence={result.confidence}
        />
        <StatTile
          label="Total alightings"
          value={formatNumber(totals.alightings)}
          unit="passengers"
        />
        <StatTile
          label="Stops observed"
          value={formatNumber(totals.stopCount)}
          hint={
            totals.runCount
              ? `Over ${formatNumber(totals.runCount)} vehicle runs`
              : "No run references recorded"
          }
        />
        <StatTile
          label="Boardings per run"
          value={
            totals.boardingsPerRun !== null
              ? formatNumber(totals.boardingsPerRun, { dp: 1 })
              : null
          }
          unit="passengers"
          unavailableReason="No vehicle run references were recorded, so demand per vehicle cannot be derived."
          hint="Demand carried by each vehicle"
        />
      </div>

      {/* Demand profile along the route */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Demand profile by stop</PanelTitle>
          <PanelDescription>
            Boardings above the axis, alightings below. Stops are in route order
            where a sequence is configured.
          </PanelDescription>
        </PanelHeader>
        <PanelBody>
          <DemandProfileChart data={byStop} />
        </PanelBody>
      </Panel>

      {/* Period and direction */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel>
          <PanelHeader>
            <PanelTitle>Demand by survey period</PanelTitle>
            <PanelDescription>
              Time-of-day variation in observed boardings.
            </PanelDescription>
          </PanelHeader>
          <PanelBody>
            <PeriodComparisonChart data={byPeriod} />
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader>
            <PanelTitle>Directional flows</PanelTitle>
            <PanelDescription>
              Observed demand by direction of travel.
            </PanelDescription>
          </PanelHeader>
          <PanelBody className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>Direction</TH>
                  <TH numeric>Boardings</TH>
                  <TH numeric>Alightings</TH>
                  <TH numeric>Net flow</TH>
                  <TH numeric>Observations</TH>
                </TR>
              </THead>
              <TBody>
                {byDirection.map((d) => (
                  <TR key={d.direction}>
                    <TD>{humaniseEnum(d.direction)}</TD>
                    <TD numeric>{formatNumber(d.boardings)}</TD>
                    <TD numeric>{formatNumber(d.alightings)}</TD>
                    <TD numeric>
                      <span
                        className={
                          d.netFlow > 0
                            ? "text-moss-600"
                            : d.netFlow < 0
                              ? "text-clay-600"
                              : undefined
                        }
                      >
                        {d.netFlow > 0 ? "+" : ""}
                        {formatNumber(d.netFlow)}
                      </span>
                    </TD>
                    <TD numeric>{formatNumber(d.observationCount)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </PanelBody>
        </Panel>
      </div>

      {/* Busiest stops */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Busiest stops by boardings</PanelTitle>
          <PanelDescription>
            Where demand concentrates. These are the stops whose access matters
            most in any rerouting decision.
          </PanelDescription>
        </PanelHeader>
        <PanelBody className="p-0">
          <Table>
            <THead>
              <TR>
                <TH>Stop</TH>
                <TH numeric>Boardings</TH>
                <TH numeric>Alightings</TH>
                <TH numeric>Share of boardings</TH>
                <TH numeric>Per run</TH>
                <TH numeric>Mean dwell</TH>
              </TR>
            </THead>
            <TBody>
              {busiestByBoardings.map((s) => (
                <TR key={s.stopId ?? s.stopCode}>
                  <TD>
                    <span className="font-medium text-navy-900">
                      {s.stopName ?? s.stopCode ?? "Unnamed"}
                    </span>
                    <p className="font-mono text-data-xs text-ink-500">
                      {s.stopCode}
                      {s.stopSequence !== null ? ` · stop ${s.stopSequence}` : ""}
                    </p>
                  </TD>
                  <TD numeric className="font-medium">
                    {formatNumber(s.boardings)}
                  </TD>
                  <TD numeric>{formatNumber(s.alightings)}</TD>
                  <TD numeric>
                    {s.boardingShare !== null
                      ? `${(s.boardingShare * 100).toFixed(1)}%`
                      : "—"}
                  </TD>
                  <TD numeric>
                    {s.boardingsPerRun !== null
                      ? formatNumber(s.boardingsPerRun, { dp: 1 })
                      : "—"}
                  </TD>
                  <TD numeric>
                    {s.meanDwellSeconds !== null ? `${s.meanDwellSeconds} s` : "—"}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </PanelBody>
      </Panel>

      {/* Full stop table */}
      <Panel>
        <PanelHeader>
          <PanelTitle>All stops</PanelTitle>
          <PanelDescription>
            {formatNumber(byStop.length)} stops with observations in this
            selection.
          </PanelDescription>
        </PanelHeader>
        <PanelBody className="p-0">
          <Table>
            <THead>
              <TR>
                <TH numeric>Seq</TH>
                <TH>Stop</TH>
                <TH numeric>Chainage</TH>
                <TH numeric>Boardings</TH>
                <TH numeric>Alightings</TH>
                <TH numeric>Net</TH>
                <TH numeric>Obs</TH>
                <TH numeric>Runs</TH>
              </TR>
            </THead>
            <TBody>
              {byStop.map((s) => (
                <TR key={s.stopId ?? s.stopCode}>
                  <TD numeric className="text-ink-500">
                    {s.stopSequence ?? "—"}
                  </TD>
                  <TD>
                    <span className="font-medium">{s.stopName ?? "Unnamed"}</span>
                    <p className="font-mono text-data-xs text-ink-500">{s.stopCode}</p>
                  </TD>
                  <TD numeric className="text-data-xs">
                    {s.cumulativeDistanceM !== null
                      ? formatDistance(s.cumulativeDistanceM)
                      : "—"}
                  </TD>
                  <TD numeric>{formatNumber(s.boardings)}</TD>
                  <TD numeric>{formatNumber(s.alightings)}</TD>
                  <TD numeric>
                    {s.netFlow > 0 ? "+" : ""}
                    {formatNumber(s.netFlow)}
                  </TD>
                  <TD numeric className="text-ink-500">
                    {s.observationCount}
                  </TD>
                  <TD numeric className="text-ink-500">
                    {s.runCount ?? "—"}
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
