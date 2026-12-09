import { CompositionChart } from "@/components/charts/index.js";
import { formatNumber } from "@/lib/engineering/units.js";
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

/** Origin-destination analysis. */
export function OdMatrixView({ result }) {
  const {
    totals,
    matrix,
    destinationOrder,
    productions,
    attractions,
    topMovements,
    tripCharacteristics,
    weighted,
    basis,
  } = result.data;

  const unit = weighted ? "estimated trips" : "interviews";

  return (
    <div className="space-y-5">
      {/* Headline figures */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label={weighted ? "Estimated trips" : "Interviews coded"}
          value={formatNumber(totals.trips)}
          hint={weighted ? `From ${totals.interviews} interviews` : null}
          confidence={result.confidence}
        />
        <StatTile
          label="Origins"
          value={formatNumber(totals.originCount)}
          hint={`Coded to ${basis === "stop" ? "stops" : basis === "zone" ? "zones" : "place names"}`}
        />
        <StatTile label="Destinations" value={formatNumber(totals.destinationCount)} />
        <StatTile
          label="Could not be coded"
          value={totals.uncoded > 0 ? formatNumber(totals.uncoded) : null}
          hint={totals.uncoded > 0 ? "Excluded from the matrix" : "All interviews coded"}
          unavailableReason="Every interview was coded successfully."
          tone={totals.uncoded > 0 ? "caution" : "default"}
        />
      </div>

      {/* Expansion position */}
      {!weighted ? (
        <Alert tone="info" title="These are interview counts, not total travel">
          The matrix reports the trips actually interviewed. Expanding to an
          estimate of total corridor travel needs a sampling rate, which has not
          been recorded for this survey. Record per-observation weights in Data
          Management if a sampling plan with known rates was in force.
        </Alert>
      ) : null}

      {/* Top movements */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Principal movements</PanelTitle>
          <PanelDescription>
            The heaviest origin-destination pairs. Cell values resting on few
            interviews are indicative rather than precise.
          </PanelDescription>
        </PanelHeader>
        <PanelBody className="p-0">
          <Table>
            <THead>
              <TR>
                <TH>Origin</TH>
                <TH>Destination</TH>
                <TH numeric>{weighted ? "Trips" : "Interviews"}</TH>
                <TH numeric>Share</TH>
                {weighted ? <TH numeric>Interviews</TH> : null}
              </TR>
            </THead>
            <TBody>
              {topMovements.map((c) => (
                <TR key={`${c.originKey}-${c.destinationKey}`}>
                  <TD className="font-medium">{c.originLabel}</TD>
                  <TD className="font-medium">{c.destinationLabel}</TD>
                  <TD numeric>{formatNumber(c.trips, { dp: weighted ? 1 : 0 })}</TD>
                  <TD numeric>
                    {c.share !== null ? `${(c.share * 100).toFixed(1)}%` : "—"}
                  </TD>
                  {weighted ? (
                    <TD numeric className="text-ink-500">
                      {c.interviews}
                    </TD>
                  ) : null}
                </TR>
              ))}
            </TBody>
          </Table>
        </PanelBody>
      </Panel>

      {/* The matrix */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Origin-destination matrix</PanelTitle>
          <PanelDescription>
            Rows are origins, columns destinations, ordered by total movement.
            Values in {unit}.
          </PanelDescription>
        </PanelHeader>
        <PanelBody className="p-0">
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full border-collapse text-data-sm">
              <thead>
                <tr className="border-b border-border-subtle bg-surface-sunken">
                  <th
                    scope="col"
                    className="sticky left-0 z-10 bg-surface-sunken px-3 py-2 text-left text-data-xs font-semibold uppercase tracking-wide text-ink-600"
                  >
                    Origin \ Destination
                  </th>
                  {destinationOrder.map((d) => (
                    <th
                      key={d.key}
                      scope="col"
                      className="numeric whitespace-nowrap px-2.5 py-2 text-right text-data-xs font-semibold text-ink-600"
                    >
                      {d.label}
                    </th>
                  ))}
                  <th
                    scope="col"
                    className="numeric whitespace-nowrap border-l border-border-subtle px-2.5 py-2 text-right text-data-xs font-semibold uppercase tracking-wide text-ink-600"
                  >
                    Total
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {matrix.map((row) => (
                  <tr key={row.originKey} className="hover:bg-surface-sunken/70">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 whitespace-nowrap bg-surface px-3 py-2 text-left font-medium text-navy-900"
                    >
                      {row.originLabel}
                    </th>
                    {row.values.map((v, i) => (
                      <td
                        key={i}
                        className="numeric px-2.5 py-2 text-right tabular"
                        style={{
                          // Cell shading in proportion to the value, so the
                          // structure of the matrix is visible at a glance.
                          backgroundColor:
                            v > 0
                              ? `rgba(40, 100, 165, ${Math.min(0.28, 0.05 + (v / Math.max(1, row.rowTotal)) * 0.3)})`
                              : undefined,
                        }}
                      >
                        {v > 0 ? (
                          formatNumber(v, { dp: weighted ? 1 : 0 })
                        ) : (
                          <span className="text-ink-300">·</span>
                        )}
                      </td>
                    ))}
                    <td className="numeric border-l border-border-subtle px-2.5 py-2 text-right font-semibold tabular">
                      {formatNumber(row.rowTotal, { dp: weighted ? 1 : 0 })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-border-subtle px-3 py-2 text-data-xs text-ink-500">
            A dot marks a pair with no observed movement. That is an absence of
            observation, not proof that nobody makes the trip.
          </p>
        </PanelBody>
      </Panel>

      {/* Marginals */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel>
          <PanelHeader>
            <PanelTitle>Trip productions by origin</PanelTitle>
          </PanelHeader>
          <PanelBody className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>Origin</TH>
                  <TH numeric>{weighted ? "Trips" : "Interviews"}</TH>
                  <TH numeric>Share</TH>
                </TR>
              </THead>
              <TBody>
                {productions.map((p) => (
                  <TR key={p.key}>
                    <TD className="font-medium">{p.label}</TD>
                    <TD numeric>{formatNumber(p.trips, { dp: weighted ? 1 : 0 })}</TD>
                    <TD numeric>
                      {p.share !== null ? `${(p.share * 100).toFixed(1)}%` : "—"}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader>
            <PanelTitle>Trip attractions by destination</PanelTitle>
          </PanelHeader>
          <PanelBody className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>Destination</TH>
                  <TH numeric>{weighted ? "Trips" : "Interviews"}</TH>
                  <TH numeric>Share</TH>
                </TR>
              </THead>
              <TBody>
                {attractions.map((a) => (
                  <TR key={a.key}>
                    <TD className="font-medium">{a.label}</TD>
                    <TD numeric>{formatNumber(a.trips, { dp: weighted ? 1 : 0 })}</TD>
                    <TD numeric>
                      {a.share !== null ? `${(a.share * 100).toFixed(1)}%` : "—"}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </PanelBody>
        </Panel>
      </div>

      {/* Trip characteristics */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Trip characteristics</PanelTitle>
          <PanelDescription>
            Access and egress behaviour, which is what quantifies the walking
            penalty in a rerouting comparison.
          </PanelDescription>
        </PanelHeader>
        <PanelBody className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile
              label="Mean access walk"
              value={
                tripCharacteristics.accessWalkM.mean !== null
                  ? formatNumber(tripCharacteristics.accessWalkM.mean, { dp: 0 })
                  : null
              }
              unit="m"
              hint={
                tripCharacteristics.accessWalkM.n > 0
                  ? `From ${tripCharacteristics.accessWalkM.n} responses`
                  : null
              }
              unavailableReason="No access walking distances were recorded."
            />
            <StatTile
              label="85th percentile access walk"
              value={
                tripCharacteristics.accessWalkM.p85 !== null
                  ? formatNumber(tripCharacteristics.accessWalkM.p85, { dp: 0 })
                  : null
              }
              unit="m"
              unavailableReason="Requires recorded access walking distances."
            />
            <StatTile
              label="Mean transfers"
              value={
                tripCharacteristics.transfers.mean !== null
                  ? formatNumber(tripCharacteristics.transfers.mean, { dp: 2 })
                  : null
              }
              unavailableReason="Transfers were not recorded."
            />
            <StatTile
              label="Mean fare"
              value={
                tripCharacteristics.farePaid.mean !== null
                  ? formatNumber(tripCharacteristics.farePaid.mean, { dp: 0 })
                  : null
              }
              unit="RWF"
              unavailableReason="Fares were not recorded."
            />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <div>
              <h3 className="mb-2 text-data-xs font-semibold uppercase tracking-wide text-ink-600">
                Trip purpose
              </h3>
              <CompositionChart
                data={tripCharacteristics.byPurpose.map((p) => ({
                  vehicleClass: p.category,
                  count: p.trips,
                  share: p.share,
                }))}
                height={200}
              />
            </div>
            <div>
              <h3 className="mb-2 text-data-xs font-semibold uppercase tracking-wide text-ink-600">
                Access mode
              </h3>
              <CompositionChart
                data={tripCharacteristics.byAccessMode.map((p) => ({
                  vehicleClass: p.category,
                  count: p.trips,
                  share: p.share,
                }))}
                height={200}
              />
            </div>
          </div>
        </PanelBody>
      </Panel>
    </div>
  );
}
