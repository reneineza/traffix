import {
  DelayBreakdownChart,
  RunScatterChart,
  SegmentSpeedChart,
} from "@/components/charts/index.js";
import {
  formatDistance,
  formatDuration,
  formatNumber,
  formatSpeed,
} from "@/lib/engineering/units.js";
import { humaniseEnum } from "@/lib/utils.js";
import {
  Alert,
  Badge,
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

/** Speed and delay analysis. */
export function SpeedDelayView({ result }) {
  const { totals, bySegment, runs, byAlignment, byDirection, byPeriod, delayBreakdown, slowestSegments, referenceSpeedKph } =
    result.data;

  const hasAlignmentComparison = byAlignment.filter((a) => a.alignmentId).length > 1;

  return (
    <div className="space-y-5">
      {/* Headline figures */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Mean journey time"
          value={
            totals.meanJourneyTimeS !== null
              ? formatDuration(totals.meanJourneyTimeS)
              : null
          }
          hint={`Across ${totals.runCount} end-to-end run${totals.runCount === 1 ? "" : "s"}`}
          unavailableReason="No complete runs with a journey time."
          confidence={result.confidence}
        />
        <StatTile
          label="85th percentile journey time"
          value={
            totals.p85JourneyTimeS !== null
              ? formatDuration(totals.p85JourneyTimeS)
              : null
          }
          hint="The time a schedule must allow for most runs to arrive"
          unavailableReason="Requires several runs."
        />
        <StatTile
          label="Mean journey speed"
          value={
            totals.meanJourneySpeedKph !== null
              ? formatNumber(totals.meanJourneySpeedKph, { dp: 1 })
              : null
          }
          unit="km/h"
          hint="From summed distance over summed time"
          unavailableReason="No run has a usable distance."
        />
        <StatTile
          label="Observed delay"
          value={
            totals.totalObservedDelayS > 0
              ? formatDuration(totals.totalObservedDelayS)
              : null
          }
          hint="Total stopped time recorded in the field"
          unavailableReason="No stopped time or itemised delay was recorded."
          tone="caution"
        />
      </div>

      {/* Reference speed position */}
      {!referenceSpeedKph ? (
        <Alert tone="info" title="Delay against free-flow conditions is not reported">
          Only directly observed delay is shown above. Reporting excess travel
          time relative to free-flow requires a reference speed, and Traffix
          holds no defaults for one — a figure invented here would turn a
          measurement into a fabricated comparison. Supply a reference speed in
          the filters if you can attribute it to a posted limit or an observed
          off-peak run.
        </Alert>
      ) : null}

      {/* Alignment comparison — the lower road vs DBL question */}
      {hasAlignmentComparison ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Comparison by alignment</PanelTitle>
            <PanelDescription>
              Journey time and speed for each alignment observed. This is the
              operational half of the rerouting question; the access half is in
              the accessibility analysis.
            </PanelDescription>
          </PanelHeader>
          <PanelBody className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>Alignment</TH>
                  <TH numeric>Runs</TH>
                  <TH numeric>Mean journey time</TH>
                  <TH numeric>85th percentile</TH>
                  <TH numeric>Mean speed</TH>
                  <TH numeric>Mean distance</TH>
                  <TH numeric>Variability</TH>
                </TR>
              </THead>
              <TBody>
                {byAlignment
                  .filter((a) => a.alignmentId)
                  .map((a) => (
                    <TR key={a.alignmentId}>
                      <TD className="font-medium">{a.alignmentName ?? "Unnamed"}</TD>
                      <TD numeric>{a.runCount}</TD>
                      <TD numeric>
                        {a.meanJourneyTimeS !== null
                          ? formatDuration(a.meanJourneyTimeS)
                          : "—"}
                      </TD>
                      <TD numeric>
                        {a.p85JourneyTimeS !== null
                          ? formatDuration(a.p85JourneyTimeS)
                          : "—"}
                      </TD>
                      <TD numeric>
                        {a.meanJourneySpeedKph !== null
                          ? formatSpeed(a.meanJourneySpeedKph)
                          : "—"}
                      </TD>
                      <TD numeric>
                        {a.meanDistanceM !== null ? formatDistance(a.meanDistanceM) : "—"}
                      </TD>
                      <TD numeric>
                        {a.journeyTimeCv !== null ? (
                          <span
                            title="Coefficient of variation of journey time. Above about 0.2 means travel time is unpredictable."
                            className={
                              a.journeyTimeCv > 0.2 ? "text-amber-700" : undefined
                            }
                          >
                            {(a.journeyTimeCv * 100).toFixed(0)}%
                          </span>
                        ) : (
                          "—"
                        )}
                      </TD>
                    </TR>
                  ))}
              </TBody>
            </Table>
          </PanelBody>
        </Panel>
      ) : null}

      {/* Segment speeds */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Segment journey speeds</PanelTitle>
          <PanelDescription>
            Mean speed over each segment, from the mean travel time and the
            segment distance.
          </PanelDescription>
        </PanelHeader>
        <PanelBody>
          <SegmentSpeedChart data={bySegment} referenceSpeedKph={referenceSpeedKph} />
        </PanelBody>
      </Panel>

      {/* Delay attribution and run reliability */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel>
          <PanelHeader>
            <PanelTitle>Delay by cause</PanelTitle>
            <PanelDescription>
              Only causes itemised by the surveyor in the field.
            </PanelDescription>
          </PanelHeader>
          <PanelBody>
            <DelayBreakdownChart data={delayBreakdown} />
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader>
            <PanelTitle>Travel time reliability</PanelTitle>
            <PanelDescription>
              One point per run. A wide spread means the mean is a poor basis
              for a timetable.
            </PanelDescription>
          </PanelHeader>
          <PanelBody>
            <RunScatterChart runs={runs} />
          </PanelBody>
        </Panel>
      </div>

      {/* Slowest segments */}
      {slowestSegments.length > 0 ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Slowest segments</PanelTitle>
            <PanelDescription>
              Where journey time is being lost.
            </PanelDescription>
          </PanelHeader>
          <PanelBody className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>Segment</TH>
                  <TH numeric>Distance</TH>
                  <TH numeric>Mean time</TH>
                  <TH numeric>Mean speed</TH>
                  <TH numeric>Mean delay</TH>
                  <TH numeric>Runs</TH>
                </TR>
              </THead>
              <TBody>
                {slowestSegments.map((s) => (
                  <TR key={s.segmentId ?? s.segmentName}>
                    <TD>
                      <span className="font-medium">{s.segmentName ?? "Unnamed"}</span>
                      {s.segmentCode ? (
                        <p className="font-mono text-data-xs text-ink-500">
                          {s.segmentCode}
                        </p>
                      ) : null}
                    </TD>
                    <TD numeric className="text-data-xs">
                      {s.distanceM !== null ? formatDistance(s.distanceM) : "—"}
                    </TD>
                    <TD numeric>{formatDuration(s.meanTravelTimeS)}</TD>
                    <TD numeric className="font-medium">
                      {s.meanJourneySpeedKph !== null
                        ? formatSpeed(s.meanJourneySpeedKph)
                        : "—"}
                    </TD>
                    <TD numeric>
                      {s.meanObservedDelayS !== null
                        ? formatDuration(s.meanObservedDelayS)
                        : "—"}
                    </TD>
                    <TD numeric className="text-ink-500">
                      {s.runCount}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </PanelBody>
        </Panel>
      ) : null}

      {/* By period and direction */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel>
          <PanelHeader>
            <PanelTitle>By period</PanelTitle>
          </PanelHeader>
          <PanelBody className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>Period</TH>
                  <TH numeric>Runs</TH>
                  <TH numeric>Mean time</TH>
                  <TH numeric>Mean speed</TH>
                </TR>
              </THead>
              <TBody>
                {byPeriod.map((p) => (
                  <TR key={p.period}>
                    <TD>{humaniseEnum(p.period)}</TD>
                    <TD numeric>{p.runCount}</TD>
                    <TD numeric>
                      {p.meanJourneyTimeS !== null
                        ? formatDuration(p.meanJourneyTimeS)
                        : "—"}
                    </TD>
                    <TD numeric>
                      {p.meanJourneySpeedKph !== null
                        ? formatSpeed(p.meanJourneySpeedKph)
                        : "—"}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader>
            <PanelTitle>By direction</PanelTitle>
          </PanelHeader>
          <PanelBody className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>Direction</TH>
                  <TH numeric>Runs</TH>
                  <TH numeric>Mean time</TH>
                  <TH numeric>Mean speed</TH>
                </TR>
              </THead>
              <TBody>
                {byDirection.map((d) => (
                  <TR key={d.direction}>
                    <TD>{humaniseEnum(d.direction)}</TD>
                    <TD numeric>{d.runCount}</TD>
                    <TD numeric>
                      {d.meanJourneyTimeS !== null
                        ? formatDuration(d.meanJourneyTimeS)
                        : "—"}
                    </TD>
                    <TD numeric>
                      {d.meanJourneySpeedKph !== null
                        ? formatSpeed(d.meanJourneySpeedKph)
                        : "—"}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </PanelBody>
        </Panel>
      </div>

      {/* Runs table */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Travel time runs</PanelTitle>
        </PanelHeader>
        <PanelBody className="p-0">
          <Table>
            <THead>
              <TR>
                <TH>Run</TH>
                <TH>Alignment</TH>
                <TH>Period</TH>
                <TH numeric>Segments</TH>
                <TH numeric>Journey time</TH>
                <TH numeric>Distance</TH>
                <TH numeric>Speed</TH>
                <TH numeric>Stopped</TH>
              </TR>
            </THead>
            <TBody>
              {runs.map((r) => (
                <TR key={`${r.runRef}-${r.direction}-${r.observedDate}`}>
                  <TD className="font-medium">{r.runRef ?? "—"}</TD>
                  <TD className="text-data-xs">{r.alignmentName ?? "—"}</TD>
                  <TD className="text-data-xs">{humaniseEnum(r.period)}</TD>
                  <TD numeric>{r.segmentCount}</TD>
                  <TD numeric>{formatDuration(r.totalJourneyTimeS)}</TD>
                  <TD numeric>
                    {r.totalDistanceM !== null ? (
                      <span
                        className={r.distanceIsEstimated ? "text-amber-700" : undefined}
                        title={
                          r.distanceIsEstimated
                            ? "Distance derived from mapped geometry rather than measured"
                            : undefined
                        }
                      >
                        {formatDistance(r.totalDistanceM)}
                        {r.distanceIsEstimated ? " *" : ""}
                      </span>
                    ) : (
                      "—"
                    )}
                  </TD>
                  <TD numeric className="font-medium">
                    {r.averageJourneySpeedKph !== null
                      ? formatSpeed(r.averageJourneySpeedKph)
                      : "—"}
                  </TD>
                  <TD numeric>
                    {r.stoppedTimeShare !== null
                      ? `${(r.stoppedTimeShare * 100).toFixed(0)}%`
                      : "—"}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {runs.some((r) => r.distanceIsEstimated) ? (
            <p className="border-t border-border-subtle px-3 py-2 text-data-xs text-ink-500">
              * Distance taken from mapped route geometry rather than a field
              measurement. The vehicle&rsquo;s actual path may differ, so the
              speed is an estimate.
            </p>
          ) : null}
        </PanelBody>
      </Panel>
    </div>
  );
}
