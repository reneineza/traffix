import { formatNumber } from "@/lib/engineering/units.js";
import {
  Alert,
  Badge,
  ConfidenceBadge,
  Panel,
  PanelBody,
  PanelDescription,
  PanelHeader,
  PanelTitle,
  Progress,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui/index.js";

/**
 * Route performance.
 *
 * Indicators are listed side by side with the basis on which each was
 * computed, and an unavailable indicator states why rather than showing a
 * blank. There is deliberately no composite score: a weighted index would bury
 * the trade-offs the engineer is being asked to judge, and the weights would
 * be the software's opinion rather than the project's.
 */
export function RoutePerformanceView({ result }) {
  const { route, alignment, indicators, indicatorAvailability, sourceAnalyses } =
    result.data;

  // Grouped so related indicators read together.
  const groups = [
    {
      title: "Route configuration",
      keys: [
        "routeLengthKm",
        "stopCount",
        "stopDensityPerKm",
        "meanStopSpacingM",
      ],
    },
    {
      title: "Passenger demand",
      keys: [
        "totalBoardings",
        "totalAlightings",
        "boardingsPerKm",
        "boardingsPerRun",
        "observedRuns",
      ],
    },
    {
      title: "Passenger load",
      keys: ["peakLoad", "loadFactorAtPeak", "passengerKm", "averageTripLengthKm"],
    },
    {
      title: "Journey time and speed",
      keys: [
        "meanJourneyTimeS",
        "p85JourneyTimeS",
        "observedJourneySpeedKph",
        "commercialSpeedKph",
        "totalObservedDelayS",
      ],
    },
    {
      title: "Service provision",
      keys: ["headwayMinutes", "vehiclesPerHour", "offeredCapacityPerHour"],
    },
    {
      title: "Accessibility",
      keys: ["stopsWithCatchment", "populationWithinCatchment"],
    },
  ];

  return (
    <div className="space-y-5">
      {/* Route identity */}
      <Panel>
        <PanelHeader actions={<ConfidenceBadge confidence={result.confidence} />}>
          <PanelTitle>
            Route {route.routeNumber} — {route.name}
          </PanelTitle>
          <PanelDescription>
            {route.origin ?? "—"} → {route.destination ?? "—"}
            {alignment ? ` · ${alignment.name}` : ""}
            {route.operator ? ` · ${route.operator}` : ""}
          </PanelDescription>
        </PanelHeader>
        <PanelBody>
          <Progress
            value={indicatorAvailability.available}
            max={indicatorAvailability.total}
            label={`${indicatorAvailability.available} of ${indicatorAvailability.total} indicators computed`}
            tone={indicatorAvailability.share > 0.7 ? "success" : "warning"}
          />
          {indicatorAvailability.share < 0.5 ? (
            <Alert tone="warning" className="mt-4">
              Fewer than half the performance indicators could be computed from
              the data collected so far, so this is a partial picture. The
              reason for each gap is shown against the indicator below.
            </Alert>
          ) : null}
        </PanelBody>
      </Panel>

      {/* No composite score, and why */}
      <Alert tone="neutral" title="No single performance score is reported">
        These indicators measure different things — operating cost, passenger
        access, journey quality, capacity utilisation — and combining them into
        one number would require weightings that are a matter of policy, not
        calculation. They are presented side by side so the trade-offs stay
        visible.
      </Alert>

      {/* Indicator groups */}
      {groups.map((group) => {
        const rows = group.keys
          .map((key) => ({ key, ...indicators[key] }))
          .filter((r) => r.unit !== undefined);

        if (rows.length === 0) return null;

        return (
          <Panel key={group.title}>
            <PanelHeader>
              <PanelTitle>{group.title}</PanelTitle>
            </PanelHeader>
            <PanelBody className="p-0">
              <Table>
                <THead>
                  <TR>
                    <TH>Indicator</TH>
                    <TH numeric>Value</TH>
                    <TH>Unit</TH>
                    <TH>Basis</TH>
                  </TR>
                </THead>
                <TBody>
                  {rows.map((r) => (
                    <TR key={r.key}>
                      <TD className="font-medium text-navy-900">{label(r.key)}</TD>
                      <TD numeric>
                        {r.available ? (
                          <span className="font-semibold">
                            {formatIndicator(r.key, r.value)}
                          </span>
                        ) : (
                          <span className="text-ink-400">—</span>
                        )}
                      </TD>
                      <TD className="text-data-xs text-ink-500">{r.unit}</TD>
                      <TD className="max-w-md text-data-xs leading-relaxed text-ink-600">
                        {r.available ? (
                          r.basis
                        ) : (
                          <span className="text-amber-700">
                            Not available — {lowerFirst(r.basis)} is missing.
                          </span>
                        )}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </PanelBody>
          </Panel>
        );
      })}

      {/* Contributing analyses */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Contributing analyses</PanelTitle>
          <PanelDescription>
            This indicator set is composed from these analyses. Their confidence
            propagates to the figures above.
          </PanelDescription>
        </PanelHeader>
        <PanelBody className="p-0">
          <Table>
            <THead>
              <TR>
                <TH>Analysis</TH>
                <TH>Method</TH>
                <TH>Confidence</TH>
                <TH numeric>Observations</TH>
                <TH numeric>Limitations</TH>
              </TR>
            </THead>
            <TBody>
              {Object.entries(sourceAnalyses).map(([name, s]) => (
                <TR key={name}>
                  <TD className="font-medium capitalize">{name}</TD>
                  <TD className="font-mono text-data-xs text-ink-600">
                    {s.methodRef ?? "—"}
                  </TD>
                  <TD>
                    {s.available ? (
                      <ConfidenceBadge confidence={s.confidence} />
                    ) : (
                      <Badge tone="neutral">Not available</Badge>
                    )}
                  </TD>
                  <TD numeric>{s.observationCount ?? 0}</TD>
                  <TD numeric className="text-ink-500">
                    {s.limitationCount ?? 0}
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

const LABELS = {
  routeLengthM: "Route length",
  routeLengthKm: "Route length",
  stopCount: "Number of stops",
  stopDensityPerKm: "Stop density",
  meanStopSpacingM: "Mean stop spacing",
  totalBoardings: "Total boardings observed",
  totalAlightings: "Total alightings observed",
  boardingsPerKm: "Boardings per route-kilometre",
  boardingsPerRun: "Boardings per vehicle run",
  observedRuns: "Vehicle runs observed",
  peakLoad: "Peak passenger load",
  loadFactorAtPeak: "Load factor at peak",
  passengerKm: "Passenger-kilometres",
  averageTripLengthKm: "Average passenger trip length",
  meanJourneyTimeS: "Mean journey time",
  p85JourneyTimeS: "85th percentile journey time",
  observedJourneySpeedKph: "Observed journey speed",
  commercialSpeedKph: "Commercial speed",
  totalObservedDelayS: "Total observed delay",
  headwayMinutes: "Service headway",
  vehiclesPerHour: "Vehicles per hour",
  offeredCapacityPerHour: "Offered capacity per hour",
  stopsWithCatchment: "Stops with a catchment",
  populationWithinCatchment: "Population within catchment",
};

function label(key) {
  return LABELS[key] ?? key;
}

function formatIndicator(key, value) {
  if (typeof value !== "number") return String(value);

  // Times read better as minutes than as a raw second count.
  if (key.endsWith("S")) {
    return `${formatNumber(value / 60, { dp: 1 })} min`;
  }
  if (key === "loadFactorAtPeak") {
    return `${(value * 100).toFixed(0)}%`;
  }
  if (Number.isInteger(value)) return formatNumber(value);
  return formatNumber(value, { dp: 2 });
}

function lowerFirst(s) {
  if (!s) return "a required input";
  return s.charAt(0).toLowerCase() + s.slice(1);
}
