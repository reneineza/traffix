"use client";

/**
 * Chart components.
 *
 * Built on Recharts, with a shared visual language so a chart reads the same
 * wherever it appears: muted axes, a single-weight grid on the value axis
 * only, tabular figures, and the Traffix series palette.
 *
 * Two rules worth stating, because they are the ones most easily lost:
 *
 *   1. A missing value is a GAP, not a zero. Recharts draws a line through
 *      null only if `connectNulls` is set, which it is not. A stop with no
 *      count must leave a hole in the profile, because a line drawn to zero
 *      says "nobody boarded here", which is a different claim.
 *
 *   2. Count axes start at zero. A truncated axis exaggerates differences,
 *      which matters when the chart is the evidence for a recommendation.
 */

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { CHART_SERIES } from "@/lib/utils.js";
import { formatNumber } from "@/lib/engineering/units.js";

const AXIS = {
  stroke: "#9ba3b2",
  fontSize: 11,
  tickLine: false,
};

const GRID = {
  stroke: "#eef0f4",
  strokeDasharray: "0",
  vertical: false,
};

const TOOLTIP_STYLE = {
  contentStyle: {
    borderRadius: 6,
    border: "1px solid #dfe3ea",
    boxShadow: "0 8px 24px -4px rgb(20 36 58 / 0.14)",
    fontSize: 12,
    padding: "8px 10px",
  },
  labelStyle: { fontWeight: 600, color: "#14243a", marginBottom: 4 },
};

/** Shared empty state, so a chart with no data never renders an empty frame. */
function NoData({ message, height }) {
  return (
    <div
      className="flex items-center justify-center rounded-control border border-dashed border-border-strong bg-surface-sunken px-4 text-center"
      style={{ height }}
    >
      <p className="text-data-sm text-ink-500">{message}</p>
    </div>
  );
}

/* ========================================================================== */
/* Demand profile — boardings and alightings per stop                         */
/* ========================================================================== */

/**
 * Boardings and alightings along a route.
 *
 * Alightings are plotted as negative values so the two directions of flow read
 * as mirror images about the axis — the convention in transit demand work, and
 * much easier to read than two stacked positive series.
 */
export function DemandProfileChart({ data = [], height = 320 }) {
  if (data.length === 0) {
    return (
      <NoData
        height={height}
        message="No boarding or alighting observations for this selection."
      />
    );
  }

  const chartData = data.map((d) => ({
    label: d.stopCode ?? d.stopName ?? String(d.stopSequence ?? ""),
    fullName: d.stopName ?? d.stopCode,
    sequence: d.stopSequence,
    boardings: d.boardings,
    // Negative so alightings mirror below the axis.
    alightings: d.alightings === null ? null : -d.alightings,
    alightingsActual: d.alightings,
  }));

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 8 }} stackOffset="sign">
        <CartesianGrid {...GRID} />
        <XAxis
          dataKey="label"
          {...AXIS}
          angle={-45}
          textAnchor="end"
          height={70}
          interval={0}
        />
        <YAxis
          {...AXIS}
          tickFormatter={(v) => formatNumber(Math.abs(v))}
          label={{
            value: "Passengers",
            angle: -90,
            position: "insideLeft",
            style: { fontSize: 11, fill: "#6b7280" },
          }}
        />
        <ReferenceLine y={0} stroke="#c7cdd8" />
        <Tooltip
          {...TOOLTIP_STYLE}
          formatter={(value, name) => [
            formatNumber(Math.abs(value)),
            name === "alightings" ? "Alightings" : "Boardings",
          ]}
          labelFormatter={(label, payload) =>
            payload?.[0]?.payload?.fullName ?? label
          }
        />
        <Legend
          wrapperStyle={{ fontSize: 11, paddingTop: 8 }}
          formatter={(v) => (v === "alightings" ? "Alightings" : "Boardings")}
        />
        <Bar dataKey="boardings" fill={CHART_SERIES[0]} radius={[2, 2, 0, 0]} />
        <Bar dataKey="alightings" fill={CHART_SERIES[1]} radius={[0, 0, 2, 2]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/* ========================================================================== */
/* Passenger load profile                                                     */
/* ========================================================================== */

/**
 * On-board load along the route.
 *
 * `isRelative` shifts the axis label and adds a note: a relative profile
 * describes change from an unknown starting load, and must not be read as
 * absolute occupancy.
 */
export function LoadProfileChart({
  data = [],
  capacity = null,
  isRelative = false,
  height = 320,
}) {
  if (data.length === 0) {
    return (
      <NoData
        height={height}
        message="No load profile available. A profile needs boarding and alighting counts chained in stop order for a single vehicle run."
      />
    );
  }

  const chartData = data.map((d) => ({
    label: d.stopCode ?? String(d.stopSequence ?? ""),
    fullName: d.stopName ?? d.stopCode,
    load: d.meanLoad ?? d.load,
    maxLoad: d.maxLoad,
  }));

  return (
    <div>
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
          <defs>
            <linearGradient id="loadFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CHART_SERIES[0]} stopOpacity={0.22} />
              <stop offset="100%" stopColor={CHART_SERIES[0]} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid {...GRID} />
          <XAxis
            dataKey="label"
            {...AXIS}
            angle={-45}
            textAnchor="end"
            height={70}
            interval={0}
          />
          <YAxis
            {...AXIS}
            label={{
              value: isRelative ? "Load change (passengers)" : "Passengers on board",
              angle: -90,
              position: "insideLeft",
              style: { fontSize: 11, fill: "#6b7280" },
            }}
          />
          {/* Zero line matters here: a negative load is a data inconsistency
              and should be visibly below the axis, not hidden. */}
          <ReferenceLine y={0} stroke="#c7cdd8" />

          {capacity ? (
            <ReferenceLine
              y={capacity}
              stroke="#a33227"
              strokeDasharray="5 4"
              label={{
                value: `Vehicle capacity (${capacity})`,
                fontSize: 10,
                fill: "#a33227",
                position: "insideTopRight",
              }}
            />
          ) : null}

          <Tooltip
            {...TOOLTIP_STYLE}
            formatter={(value, name) => [
              formatNumber(value, { dp: 1 }),
              name === "maxLoad" ? "Maximum across runs" : "Mean load",
            ]}
            labelFormatter={(label, payload) => payload?.[0]?.payload?.fullName ?? label}
          />
          <Area
            type="monotone"
            dataKey="load"
            stroke={CHART_SERIES[0]}
            strokeWidth={2}
            fill="url(#loadFill)"
            // Nulls stay as gaps: a stop with no observation is not a stop
            // with nobody on board.
            connectNulls={false}
          />
        </AreaChart>
      </ResponsiveContainer>

      {isRelative ? (
        <p className="mt-2 rounded-control border border-amber-200 bg-amber-50 px-2.5 py-2 text-data-xs leading-relaxed text-amber-900">
          This profile is relative to the start of observation. The vehicle was
          first observed away from the terminus with no arriving load recorded,
          so actual loads are higher by an unknown constant and the peak shown
          is a lower bound.
        </p>
      ) : null}
    </div>
  );
}

/* ========================================================================== */
/* Period comparison                                                          */
/* ========================================================================== */

export function PeriodComparisonChart({ data = [], valueKey = "boardings", height = 260 }) {
  if (data.length === 0) {
    return <NoData height={height} message="No observations grouped by period." />;
  }

  const labels = {
    am_peak: "AM peak",
    midday: "Midday",
    pm_peak: "PM peak",
    off_peak: "Off-peak",
    evening: "Evening",
    full_day: "Full day",
    custom: "Custom",
  };

  // Chronological rather than by magnitude: a period profile is a time series,
  // and sorting it by size destroys the shape.
  const order = ["am_peak", "midday", "pm_peak", "off_peak", "evening", "full_day", "custom"];
  const chartData = [...data]
    .sort((a, b) => order.indexOf(a.period) - order.indexOf(b.period))
    .map((d) => ({
      label: labels[d.period] ?? d.period ?? "Not recorded",
      value: d[valueKey],
      observations: d.observationCount,
    }));

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="label" {...AXIS} />
        <YAxis {...AXIS} tickFormatter={(v) => formatNumber(v)} />
        <Tooltip
          {...TOOLTIP_STYLE}
          formatter={(value, _name, item) => [
            `${formatNumber(value)} (${item.payload.observations} observations)`,
            "Boardings",
          ]}
        />
        <Bar dataKey="value" radius={[3, 3, 0, 0]}>
          {chartData.map((_, i) => (
            <Cell key={i} fill={CHART_SERIES[i % CHART_SERIES.length]} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/* ========================================================================== */
/* Hourly traffic flow                                                        */
/* ========================================================================== */

export function HourlyFlowChart({ data = [], peakHour = null, height = 280 }) {
  if (data.length === 0) {
    return <NoData height={height} message="No traffic counts to profile." />;
  }

  const chartData = data.map((d) => ({
    hour: d.hour,
    // Complete hours are counts; partial hours are scaled estimates. Plotted
    // as separate series so the two are visually distinguishable.
    counted: d.isComplete ? d.volume : null,
    scaled: d.isComplete ? null : d.scaledVolume,
    coverage: d.coverageMinutes,
  }));

  return (
    <div>
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
          <CartesianGrid {...GRID} />
          <XAxis dataKey="hour" {...AXIS} />
          <YAxis
            {...AXIS}
            label={{
              value: "Vehicles per hour",
              angle: -90,
              position: "insideLeft",
              style: { fontSize: 11, fill: "#6b7280" },
            }}
          />
          <Tooltip
            {...TOOLTIP_STYLE}
            formatter={(value, name, item) => [
              `${formatNumber(value)} veh/h`,
              name === "counted"
                ? "Counted (full hour)"
                : `Scaled from ${item.payload.coverage} min`,
            ]}
          />
          <Legend
            wrapperStyle={{ fontSize: 11, paddingTop: 8 }}
            formatter={(v) =>
              v === "counted" ? "Counted (full hour)" : "Scaled (partial hour)"
            }
          />
          {peakHour?.startTime ? (
            <ReferenceLine
              x={new Date(peakHour.startTime).toISOString().slice(11, 13) + ":00"}
              stroke="#d89b36"
              strokeDasharray="4 3"
              label={{
                value: "Peak hour",
                fontSize: 10,
                fill: "#b87a24",
                position: "top",
              }}
            />
          ) : null}
          <Bar dataKey="counted" fill={CHART_SERIES[0]} radius={[3, 3, 0, 0]} />
          <Bar dataKey="scaled" fill={CHART_SERIES[2]} radius={[3, 3, 0, 0]} fillOpacity={0.6} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ========================================================================== */
/* Traffic composition                                                        */
/* ========================================================================== */

export function CompositionChart({ data = [], height = 240 }) {
  if (data.length === 0) {
    return (
      <NoData
        height={height}
        message="No vehicle classification recorded, so composition cannot be shown."
      />
    );
  }

  // Horizontal bars, not a pie: comparing lengths is easier than comparing
  // angles, and class labels fit without a separate legend.
  const chartData = data.map((d) => ({
    label: d.vehicleClass.replace(/_/g, " "),
    count: d.count,
    share: d.share,
  }));

  return (
    <ResponsiveContainer width="100%" height={Math.max(height, chartData.length * 32)}>
      <BarChart
        data={chartData}
        layout="vertical"
        margin={{ top: 4, right: 40, left: 0, bottom: 4 }}
      >
        <CartesianGrid stroke="#eef0f4" horizontal={false} />
        <XAxis type="number" {...AXIS} tickFormatter={(v) => formatNumber(v)} />
        <YAxis type="category" dataKey="label" {...AXIS} width={100} />
        <Tooltip
          {...TOOLTIP_STYLE}
          formatter={(value, _n, item) => [
            `${formatNumber(value)} vehicles (${((item.payload.share ?? 0) * 100).toFixed(1)}%)`,
            "Count",
          ]}
        />
        <Bar dataKey="count" radius={[0, 3, 3, 0]}>
          {chartData.map((_, i) => (
            <Cell key={i} fill={CHART_SERIES[i % CHART_SERIES.length]} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/* ========================================================================== */
/* Segment speed                                                              */
/* ========================================================================== */

export function SegmentSpeedChart({ data = [], referenceSpeedKph = null, height = 300 }) {
  if (data.length === 0) {
    return <NoData height={height} message="No segment travel times to plot." />;
  }

  const chartData = data.map((d) => ({
    label: d.segmentCode ?? d.segmentName ?? String(d.segmentSequence ?? ""),
    fullName: d.segmentName,
    speed: d.meanJourneySpeedKph,
    runs: d.runCount,
  }));

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
        <CartesianGrid {...GRID} />
        <XAxis
          dataKey="label"
          {...AXIS}
          angle={-45}
          textAnchor="end"
          height={70}
          interval={0}
        />
        <YAxis
          {...AXIS}
          label={{
            value: "km/h",
            angle: -90,
            position: "insideLeft",
            style: { fontSize: 11, fill: "#6b7280" },
          }}
        />
        {referenceSpeedKph ? (
          <ReferenceLine
            y={referenceSpeedKph}
            stroke="#36866b"
            strokeDasharray="5 4"
            label={{
              value: `Reference ${referenceSpeedKph} km/h`,
              fontSize: 10,
              fill: "#2a6c56",
              position: "insideTopRight",
            }}
          />
        ) : null}
        <Tooltip
          {...TOOLTIP_STYLE}
          formatter={(value, _n, item) => [
            `${formatNumber(value, { dp: 1 })} km/h (${item.payload.runs} runs)`,
            "Mean journey speed",
          ]}
          labelFormatter={(label, payload) => payload?.[0]?.payload?.fullName ?? label}
        />
        <Bar dataKey="speed" fill={CHART_SERIES[0]} radius={[3, 3, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/* ========================================================================== */
/* Delay breakdown                                                            */
/* ========================================================================== */

export function DelayBreakdownChart({ data = [], height = 220 }) {
  const withValues = data.filter((d) => d.seconds > 0);

  if (withValues.length === 0) {
    return (
      <NoData
        height={height}
        message="No delay causes were itemised in the field, so delay cannot be attributed."
      />
    );
  }

  const labels = {
    signal: "Traffic signals",
    congestion: "Congestion",
    boarding: "Passenger boarding",
    other: "Other",
  };

  const chartData = withValues.map((d) => ({
    label: labels[d.cause] ?? d.cause,
    minutes: d.seconds / 60,
    share: d.share,
  }));

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart
        data={chartData}
        layout="vertical"
        margin={{ top: 4, right: 40, left: 0, bottom: 4 }}
      >
        <CartesianGrid stroke="#eef0f4" horizontal={false} />
        <XAxis type="number" {...AXIS} tickFormatter={(v) => `${v.toFixed(0)}m`} />
        <YAxis type="category" dataKey="label" {...AXIS} width={130} />
        <Tooltip
          {...TOOLTIP_STYLE}
          formatter={(value, _n, item) => [
            `${formatNumber(value, { dp: 1 })} min (${((item.payload.share ?? 0) * 100).toFixed(0)}%)`,
            "Total delay",
          ]}
        />
        <Bar dataKey="minutes" radius={[0, 3, 3, 0]}>
          {chartData.map((_, i) => (
            <Cell key={i} fill={CHART_SERIES[i % CHART_SERIES.length]} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/* ========================================================================== */
/* Travel time reliability                                                    */
/* ========================================================================== */

/**
 * Journey time against journey speed, one point per run.
 *
 * A scatter rather than a bar chart because the spread between runs is the
 * finding: a tight cluster means predictable operation, a wide one means the
 * mean is not much use for scheduling.
 */
export function RunScatterChart({ runs = [], height = 280 }) {
  const points = runs
    .filter((r) => r.totalJourneyTimeS && r.averageJourneySpeedKph)
    .map((r) => ({
      x: r.totalJourneyTimeS / 60,
      y: r.averageJourneySpeedKph,
      runRef: r.runRef,
      direction: r.direction,
      period: r.period,
    }));

  if (points.length === 0) {
    return (
      <NoData
        height={height}
        message="No complete runs with both a journey time and a distance."
      />
    );
  }

  return (
    <ResponsiveContainer width="100%" height={height}>
      <ScatterChart margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
        <CartesianGrid stroke="#eef0f4" />
        <XAxis
          type="number"
          dataKey="x"
          name="Journey time"
          {...AXIS}
          label={{
            value: "Journey time (min)",
            position: "insideBottom",
            offset: -4,
            style: { fontSize: 11, fill: "#6b7280" },
          }}
        />
        <YAxis
          type="number"
          dataKey="y"
          name="Speed"
          {...AXIS}
          label={{
            value: "km/h",
            angle: -90,
            position: "insideLeft",
            style: { fontSize: 11, fill: "#6b7280" },
          }}
        />
        <Tooltip
          {...TOOLTIP_STYLE}
          formatter={(value, name) => [
            formatNumber(value, { dp: 1 }),
            name === "x" ? "Journey time (min)" : "Speed (km/h)",
          ]}
          labelFormatter={() => ""}
          content={({ payload }) => {
            const p = payload?.[0]?.payload;
            if (!p) return null;
            return (
              <div
                style={TOOLTIP_STYLE.contentStyle}
                className="bg-surface text-data-xs"
              >
                <p className="font-semibold text-navy-900">{p.runRef ?? "Run"}</p>
                <p className="text-ink-600">
                  {formatNumber(p.x, { dp: 1 })} min · {formatNumber(p.y, { dp: 1 })} km/h
                </p>
                {p.direction || p.period ? (
                  <p className="text-ink-500">
                    {[p.direction, p.period].filter(Boolean).join(" · ")}
                  </p>
                ) : null}
              </div>
            );
          }}
        />
        <Scatter data={points} fill={CHART_SERIES[0]} fillOpacity={0.75} />
      </ScatterChart>
    </ResponsiveContainer>
  );
}

/* ========================================================================== */
/* Scenario comparison                                                        */
/* ========================================================================== */

/**
 * Grouped bars comparing scenarios on one metric.
 *
 * One metric per chart, deliberately. Plotting journey time beside passenger
 * counts on a shared axis would be meaningless, and a normalised composite
 * would hide the trade-off that the comparison exists to expose.
 */
export function ScenarioComparisonChart({ row, height = 220 }) {
  const values = (row?.values ?? []).filter((v) => Number.isFinite(v.value));

  if (values.length === 0) {
    return (
      <NoData
        height={height}
        message={`${row?.label ?? "This metric"} is not available for any scenario.`}
      />
    );
  }

  const chartData = values.map((v) => ({
    label: v.name,
    value: v.value,
    isBaseline: v.isBaseline,
    isImprovement: v.isImprovement,
  }));

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="label" {...AXIS} />
        <YAxis {...AXIS} tickFormatter={(v) => formatNumber(v, { dp: row.unit === "ratio" ? 2 : 0 })} />
        <Tooltip
          {...TOOLTIP_STYLE}
          formatter={(value) => [
            `${formatNumber(value, { dp: row.unit === "ratio" ? 3 : 1 })} ${row.unit}`,
            row.label,
          ]}
        />
        <Bar dataKey="value" radius={[3, 3, 0, 0]}>
          {chartData.map((d, i) => (
            <Cell
              key={i}
              // The baseline is neutral; alternatives take their colour from
              // whether they improve on it, where the metric has a direction.
              fill={
                d.isBaseline
                  ? "#6d87ac"
                  : d.isImprovement === true
                    ? "#36866b"
                    : d.isImprovement === false
                      ? "#c33f33"
                      : CHART_SERIES[0]
              }
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/* ========================================================================== */
/* Simple trend line                                                          */
/* ========================================================================== */

export function TrendChart({ data = [], xKey = "label", yKey = "value", yLabel = null, height = 240 }) {
  if (data.length === 0) {
    return <NoData height={height} message="No data to plot." />;
  }

  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey={xKey} {...AXIS} />
        <YAxis
          {...AXIS}
          label={
            yLabel
              ? {
                  value: yLabel,
                  angle: -90,
                  position: "insideLeft",
                  style: { fontSize: 11, fill: "#6b7280" },
                }
              : undefined
          }
        />
        <Tooltip {...TOOLTIP_STYLE} />
        <Line
          type="monotone"
          dataKey={yKey}
          stroke={CHART_SERIES[0]}
          strokeWidth={2}
          dot={{ r: 3 }}
          connectNulls={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
