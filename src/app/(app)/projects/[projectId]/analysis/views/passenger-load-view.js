import { LoadProfileChart } from "@/components/charts/index.js";
import { formatDistance, formatNumber } from "@/lib/engineering/units.js";
import { INITIAL_LOAD_BASIS } from "@/lib/engineering/passenger-load.js";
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

/**
 * Passenger load profile.
 *
 * The interface makes the initial-load basis unmissable, because whether L(0)
 * was measured, inferred at a terminus, or is unknown determines whether the
 * peak load is a measurement or a floor — and the peak load is the number that
 * sizes the fleet.
 */
export function PassengerLoadView({ result }) {
  const {
    runs,
    aggregateProfile,
    peak,
    initialLoadBasisCounts,
    runCount,
    absoluteRunCount,
    relativeRunCount,
    passengerKm,
  } = result.data;

  const capacity = result.assumptions?.vehicleCapacity?.value ?? null;
  const allRelative = absoluteRunCount === 0;

  return (
    <div className="space-y-5">
      {/* The initial-load position, stated before any figure */}
      {relativeRunCount > 0 ? (
        <Alert
          tone="warning"
          title={`${relativeRunCount} of ${runCount} runs have an unknown initial load`}
        >
          <p>
            Those runs were first observed away from the route terminus with no
            arriving-load count, so the vehicle may already have been carrying
            passengers. Their profiles show the change in load from the start of
            observation, not absolute occupancy, and their peak is a lower
            bound.
          </p>
          <p className="mt-2">
            To resolve this in future runs, record the arriving load at the first
            stop of every ride check — including a zero at a terminus, which is
            itself a measurement.
          </p>
        </Alert>
      ) : null}

      {/* Headline figures */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label={allRelative ? "Peak load (lower bound)" : "Observed peak load"}
          value={
            allRelative
              ? peak.lowerBoundPeakLoad !== null
                ? formatNumber(peak.lowerBoundPeakLoad)
                : null
              : peak.observedPeakLoad !== null
                ? formatNumber(peak.observedPeakLoad)
                : null
          }
          unit="passengers"
          hint={
            allRelative
              ? "At least this many — true peak is higher by the unknown initial load"
              : peak.peakStop
                ? `At ${peak.peakStop.stopName ?? peak.peakStop.stopCode}`
                : null
          }
          unavailableReason="No run has an established initial load, so no peak can be stated."
          tone={allRelative ? "caution" : "default"}
          confidence={result.confidence}
        />

        <StatTile
          label="Mean peak across runs"
          value={
            peak.meanPeakLoadAcrossRuns !== null
              ? formatNumber(peak.meanPeakLoadAcrossRuns, { dp: 1 })
              : null
          }
          unit="passengers"
          unavailableReason="Requires at least one run with an absolute load profile."
        />

        <StatTile
          label="Load factor at peak"
          value={
            peak.loadFactorAtPeak !== null
              ? `${(peak.loadFactorAtPeak * 100).toFixed(0)}%`
              : null
          }
          unavailableReason={
            capacity
              ? "Requires an absolute peak load."
              : "No vehicle capacity is recorded for this route. Set it in Transport Network."
          }
          hint={capacity ? `Of ${capacity} passenger capacity` : null}
          tone={
            peak.loadFactorAtPeak !== null && peak.loadFactorAtPeak > 1
              ? "negative"
              : "default"
          }
        />

        <StatTile
          label="Passenger-kilometres"
          value={
            passengerKm.runsIncluded > 0 ? formatNumber(passengerKm.total, { dp: 0 }) : null
          }
          unit="pass-km"
          hint={
            passengerKm.runsExcluded > 0
              ? `${passengerKm.runsIncluded} of ${runCount} runs — others lack stop chainage`
              : `Across ${passengerKm.runsIncluded} runs`
          }
          unavailableReason="No run has measured stop chainage throughout. Draw the route alignment and recompute chainage."
        />
      </div>

      {/* Basis for L(0) */}
      <Panel>
        <PanelHeader>
          <PanelTitle>How the initial load was established</PanelTitle>
          <PanelDescription>
            The load recurrence L(i) = L(i-1) + B(i) − A(i) needs a starting
            value. Traffix never defaults it to zero.
          </PanelDescription>
        </PanelHeader>
        <PanelBody>
          <dl className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-control border border-moss-200 bg-moss-50 px-3 py-2.5">
              <dt className="text-data-xs font-medium uppercase tracking-wide text-moss-700">
                Measured
              </dt>
              <dd className="tabular mt-1 text-xl font-semibold text-moss-800">
                {initialLoadBasisCounts.observed}
              </dd>
              <p className="mt-1 text-data-xs leading-relaxed text-moss-700">
                An arriving-load count was recorded at the first observed stop.
              </p>
            </div>

            <div className="rounded-control border border-engineering-200 bg-engineering-50 px-3 py-2.5">
              <dt className="text-data-xs font-medium uppercase tracking-wide text-engineering-800">
                Inferred at terminus
              </dt>
              <dd className="tabular mt-1 text-xl font-semibold text-engineering-900">
                {initialLoadBasisCounts.terminusInferred}
              </dd>
              <p className="mt-1 text-data-xs leading-relaxed text-engineering-800">
                Observation began at stop 1, so an empty vehicle is a sound
                inference.
              </p>
            </div>

            <div
              className={
                initialLoadBasisCounts.unknown > 0
                  ? "rounded-control border border-amber-200 bg-amber-50 px-3 py-2.5"
                  : "rounded-control border border-border-subtle bg-surface-sunken px-3 py-2.5"
              }
            >
              <dt className="text-data-xs font-medium uppercase tracking-wide text-amber-800">
                Unknown
              </dt>
              <dd className="tabular mt-1 text-xl font-semibold text-amber-900">
                {initialLoadBasisCounts.unknown}
              </dd>
              <p className="mt-1 text-data-xs leading-relaxed text-amber-800">
                Mid-route start with no arriving load. Profile is relative; peak
                is a lower bound.
              </p>
            </div>
          </dl>
        </PanelBody>
      </Panel>

      {/* Aggregate profile */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Load profile along the route</PanelTitle>
          <PanelDescription>
            {absoluteRunCount > 0
              ? `Mean load across ${absoluteRunCount} run${absoluteRunCount === 1 ? "" : "s"} with an established initial load. Runs with an unknown initial load are excluded, because averaging a relative profile with an absolute one produces neither.`
              : "No absolute profile is available. See the per-run profiles below."}
          </PanelDescription>
        </PanelHeader>
        <PanelBody>
          <LoadProfileChart
            data={aggregateProfile}
            capacity={capacity}
            isRelative={allRelative}
          />
        </PanelBody>
      </Panel>

      {/* Aggregate table */}
      {aggregateProfile.length > 0 ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Load by stop</PanelTitle>
          </PanelHeader>
          <PanelBody className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH numeric>Seq</TH>
                  <TH>Stop</TH>
                  <TH numeric>Chainage</TH>
                  <TH numeric>Mean B(i)</TH>
                  <TH numeric>Mean A(i)</TH>
                  <TH numeric>Mean L(i)</TH>
                  <TH numeric>Max L(i)</TH>
                  {capacity ? <TH numeric>Load factor</TH> : null}
                  <TH numeric>Runs</TH>
                </TR>
              </THead>
              <TBody>
                {aggregateProfile.map((p) => (
                  <TR key={p.stopSequence}>
                    <TD numeric className="text-ink-500">
                      {p.stopSequence}
                    </TD>
                    <TD>
                      <span className="font-medium">{p.stopName ?? "Unnamed"}</span>
                      <p className="font-mono text-data-xs text-ink-500">{p.stopCode}</p>
                    </TD>
                    <TD numeric className="text-data-xs">
                      {p.cumulativeDistanceM !== null
                        ? formatDistance(p.cumulativeDistanceM)
                        : "—"}
                    </TD>
                    <TD numeric>{formatNumber(p.meanBoardings, { dp: 1 })}</TD>
                    <TD numeric>{formatNumber(p.meanAlightings, { dp: 1 })}</TD>
                    <TD numeric className="font-medium">
                      {formatNumber(p.meanLoad, { dp: 1 })}
                    </TD>
                    <TD numeric>{formatNumber(p.maxLoad)}</TD>
                    {capacity ? (
                      <TD numeric>
                        <span
                          className={
                            p.loadFactor !== null && p.loadFactor > 1
                              ? "font-medium text-clay-600"
                              : undefined
                          }
                        >
                          {p.loadFactor !== null
                            ? `${(p.loadFactor * 100).toFixed(0)}%`
                            : "—"}
                        </span>
                      </TD>
                    ) : null}
                    <TD numeric className="text-ink-500">
                      {p.runCount}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </PanelBody>
        </Panel>
      ) : null}

      {/* Per-run detail */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Individual runs</PanelTitle>
          <PanelDescription>
            One row per vehicle run. A run with a relative profile is marked, so
            its peak is never read as a measurement.
          </PanelDescription>
        </PanelHeader>
        <PanelBody className="p-0">
          <Table>
            <THead>
              <TR>
                <TH>Run</TH>
                <TH>Direction</TH>
                <TH>Date</TH>
                <TH>L(0) basis</TH>
                <TH numeric>Stops</TH>
                <TH numeric>Boardings</TH>
                <TH numeric>Peak load</TH>
                <TH numeric>Pass-km</TH>
              </TR>
            </THead>
            <TBody>
              {runs.map((r) => (
                <TR key={`${r.runRef}-${r.direction}-${r.observedDate}`}>
                  <TD>
                    <span className="font-medium">{r.runRef ?? "—"}</span>
                    {r.vehicleRef ? (
                      <p className="text-data-xs text-ink-500">{r.vehicleRef}</p>
                    ) : null}
                  </TD>
                  <TD className="text-data-xs">{r.direction}</TD>
                  <TD className="text-data-xs">{r.observedDate ?? "—"}</TD>
                  <TD>
                    {r.initialLoadBasis === INITIAL_LOAD_BASIS.OBSERVED ? (
                      <Badge tone="success">Measured ({r.initialLoad})</Badge>
                    ) : r.initialLoadBasis === INITIAL_LOAD_BASIS.TERMINUS ? (
                      <Badge tone="info">Terminus (0)</Badge>
                    ) : (
                      <Badge tone="warning">Unknown — relative</Badge>
                    )}
                    {r.firstStopSequence > 1 ? (
                      <p className="mt-0.5 text-data-xs text-ink-500">
                        First seen at stop {r.firstStopSequence}
                      </p>
                    ) : null}
                  </TD>
                  <TD numeric>{r.stopCount}</TD>
                  <TD numeric>{formatNumber(r.totalBoardings)}</TD>
                  <TD numeric className="font-medium">
                    {formatNumber(r.peakLoad)}
                    {r.isRelative ? (
                      <span className="ml-0.5 text-ink-400" title="Lower bound">
                        +
                      </span>
                    ) : null}
                  </TD>
                  <TD numeric>
                    {r.passengerKm !== null ? formatNumber(r.passengerKm, { dp: 0 }) : "—"}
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
