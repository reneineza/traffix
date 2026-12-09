"use client";

/**
 * Observation review table.
 *
 * Supports selecting records and setting their status in bulk, which is what a
 * project manager needs after a survey day. The measured values are shown but
 * are never editable here: a correction goes through its own flow, which
 * captures the original value and demands a reason.
 */

import { useActionState, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Pencil, X } from "lucide-react";

import { cn, formatDateTime, humaniseEnum } from "@/lib/utils.js";
import { setObservationStatusAction, correctObservationAction } from "./actions.js";
import {
  Alert,
  Badge,
  Button,
  FieldMessage,
  Input,
  Label,
  Panel,
  PanelBody,
  PanelDescription,
  PanelFooter,
  PanelHeader,
  PanelTitle,
  Select,
  StatusBadge,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Textarea,
} from "@/components/ui/index.js";

const SURVEY_TYPES = [
  "boarding_alighting",
  "passenger_od",
  "speed_delay",
  "traffic_volume",
  "stop_observation",
];

export function ReviewTable({
  projectId,
  observations,
  canReview,
  canCorrect,
  statusFilter,
  typeFilter,
  summary,
  className,
}) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [selected, setSelected] = useState(() => new Set());
  const [state, formAction, pending] = useActionState(setObservationStatusAction, {});
  const [correcting, setCorrecting] = useState(null);

  const setFilter = (key, value) => {
    const next = new URLSearchParams(searchParams.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`/projects/${projectId}/data?${next.toString()}`, { scroll: false });
  };

  const allSelected =
    observations.length > 0 && selected.size === observations.length;

  const toggleAll = () => {
    setSelected(allSelected ? new Set() : new Set(observations.map((o) => o.id)));
  };

  const toggle = (id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedIds = useMemo(() => [...selected], [selected]);

  return (
    <Panel className={className}>
      <PanelHeader
        actions={
          <div className="flex flex-wrap gap-2">
            <Select
              aria-label="Filter by status"
              value={statusFilter ?? ""}
              onChange={(e) => setFilter("status", e.target.value)}
              className="h-8 w-auto text-data-sm"
            >
              <option value="">All statuses</option>
              <option value="raw">Awaiting review ({summary.byStatus.raw ?? 0})</option>
              <option value="flagged">Flagged ({summary.byStatus.flagged ?? 0})</option>
              <option value="validated">Validated ({summary.byStatus.validated ?? 0})</option>
              <option value="corrected">Corrected ({summary.byStatus.corrected ?? 0})</option>
              <option value="rejected">Rejected ({summary.byStatus.rejected ?? 0})</option>
            </Select>

            <Select
              aria-label="Filter by survey type"
              value={typeFilter ?? ""}
              onChange={(e) => setFilter("type", e.target.value)}
              className="h-8 w-auto text-data-sm"
            >
              <option value="">All survey types</option>
              {SURVEY_TYPES.filter((t) => summary.byType[t]).map((t) => (
                <option key={t} value={t}>
                  {humaniseEnum(t)} ({summary.byType[t]})
                </option>
              ))}
            </Select>
          </div>
        }
      >
        <PanelTitle>Observations</PanelTitle>
        <PanelDescription>
          {observations.length === 0
            ? "No observations match the current filters."
            : `${observations.length} record${observations.length === 1 ? "" : "s"} shown. Select records to set their review status.`}
        </PanelDescription>
      </PanelHeader>

      {state?.error ? (
        <PanelBody>
          <Alert tone="danger">{state.error}</Alert>
        </PanelBody>
      ) : null}
      {state?.success ? (
        <PanelBody>
          <Alert tone="success">{state.message}</Alert>
        </PanelBody>
      ) : null}

      {/* Bulk review */}
      {canReview && selected.size > 0 ? (
        <form action={formAction}>
          <input type="hidden" name="projectId" value={projectId} />
          {selectedIds.map((id) => (
            <input key={id} type="hidden" name="observationId" value={id} />
          ))}

          <div className="border-b border-border-subtle bg-engineering-50 px-4 py-3">
            <p className="mb-2.5 text-data-sm font-medium text-engineering-900">
              {selected.size} record{selected.size === 1 ? "" : "s"} selected
            </p>

            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-56 flex-1">
                <Label htmlFor="reviewNote" hint="Required when rejecting.">
                  Review note
                </Label>
                <Input
                  id="reviewNote"
                  name="reviewNote"
                  className="mt-1.5"
                  placeholder="Why are these being accepted or rejected?"
                  invalid={Boolean(state?.fieldErrors?.reviewNote)}
                />
                <FieldMessage>{state?.fieldErrors?.reviewNote}</FieldMessage>
              </div>

              <div className="flex gap-2">
                <Button
                  type="submit"
                  name="status"
                  value="validated"
                  variant="success"
                  disabled={pending}
                >
                  <Check className="size-4" aria-hidden />
                  Validate
                </Button>
                <Button
                  type="submit"
                  name="status"
                  value="rejected"
                  variant="danger"
                  disabled={pending}
                >
                  <X className="size-4" aria-hidden />
                  Reject
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setSelected(new Set())}
                >
                  Clear
                </Button>
              </div>
            </div>

            <p className="mt-2 text-data-xs leading-relaxed text-engineering-800">
              This changes the review status only. The values submitted from the
              field are not modified.
            </p>
          </div>
        </form>
      ) : null}

      {observations.length === 0 ? (
        <PanelBody>
          <p className="text-data-sm text-ink-500">
            Nothing to show. Adjust the filters above.
          </p>
        </PanelBody>
      ) : (
        <Table>
          <THead>
            <TR>
              {canReview ? (
                <TH className="w-10">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleAll}
                    aria-label="Select all"
                    className="size-4 accent-engineering-600"
                  />
                </TH>
              ) : null}
              <TH>Observed</TH>
              <TH>Type</TH>
              <TH>Route / stop</TH>
              <TH>Measurement</TH>
              <TH>Recorded by</TH>
              <TH>Status</TH>
              {canCorrect ? <TH className="w-10" /> : null}
            </TR>
          </THead>
          <TBody>
            {observations.map((o) => (
              <TR key={o.id} className={selected.has(o.id) ? "bg-engineering-50/50" : undefined}>
                {canReview ? (
                  <TD>
                    <input
                      type="checkbox"
                      checked={selected.has(o.id)}
                      onChange={() => toggle(o.id)}
                      aria-label={`Select observation ${o.id}`}
                      className="size-4 accent-engineering-600"
                    />
                  </TD>
                ) : null}

                <TD className="whitespace-nowrap text-data-xs">
                  {formatDateTime(o.observed_at)}
                  {o.collected_offline ? (
                    <Badge tone="neutral" className="ml-1.5">
                      offline
                    </Badge>
                  ) : null}
                  {/* Upload time is shown separately: a record collected in
                      the morning and uploaded in the evening is normal. */}
                  {o.uploaded_at && o.uploaded_at !== o.observed_at ? (
                    <p className="text-data-xs text-ink-400">
                      uploaded {formatDateTime(o.uploaded_at)}
                    </p>
                  ) : null}
                </TD>

                <TD className="text-data-xs">{humaniseEnum(o.survey_type)}</TD>

                <TD className="text-data-xs">
                  {o.routes ? (
                    <span className="font-medium">{o.routes.route_number}</span>
                  ) : null}
                  {o.stops ? (
                    <p className="text-ink-600">
                      {o.stops.name} ({o.stops.code})
                    </p>
                  ) : null}
                  {o.direction ? (
                    <p className="text-ink-500">{humaniseEnum(o.direction)}</p>
                  ) : null}
                </TD>

                <TD className="text-data-xs">
                  <MeasurementSummary observation={o} />
                </TD>

                <TD className="text-data-xs">{o.profiles?.full_name ?? "—"}</TD>

                <TD>
                  <StatusBadge status={o.status} />
                  {o.review_note ? (
                    <p className="mt-0.5 max-w-40 text-data-xs leading-snug text-ink-500">
                      {o.review_note}
                    </p>
                  ) : null}
                </TD>

                {canCorrect ? (
                  <TD>
                    <button
                      type="button"
                      onClick={() => setCorrecting(correcting === o.id ? null : o.id)}
                      className="rounded-control p-1.5 text-ink-500 hover:bg-ink-100 hover:text-navy-900"
                      aria-label="Correct a value"
                      title="Correct a value"
                    >
                      <Pencil className="size-3.5" aria-hidden />
                    </button>
                  </TD>
                ) : null}
              </TR>
            ))}
          </TBody>
        </Table>
      )}

      {correcting ? (
        <CorrectionForm
          projectId={projectId}
          observation={observations.find((o) => o.id === correcting)}
          onClose={() => setCorrecting(null)}
        />
      ) : null}

      <PanelFooter>
        <p className="text-data-xs leading-relaxed text-ink-500">
          Validated and corrected records feed the engineering analysis.
          Unreviewed and flagged records are excluded by default; rejected
          records are excluded always.
        </p>
      </PanelFooter>
    </Panel>
  );
}

/** A one-line summary of what was measured, per survey type. */
function MeasurementSummary({ observation }) {
  const p = observation.payload ?? {};
  const type = observation.survey_type;

  if (type === "boarding_alighting") {
    return (
      <span className="tabular">
        <strong>{p.boardings ?? "—"}</strong> on ·{" "}
        <strong>{p.alightings ?? "—"}</strong> off
        {p.stop_sequence ? (
          <span className="text-ink-500"> · stop {p.stop_sequence}</span>
        ) : null}
        {p.run_ref ? <span className="text-ink-500"> · {p.run_ref}</span> : null}
        {p.arriving_load !== null && p.arriving_load !== undefined ? (
          <span className="block text-moss-600">
            arriving load {p.arriving_load}
          </span>
        ) : null}
      </span>
    );
  }

  if (type === "speed_delay") {
    return (
      <span className="tabular">
        {p.travel_time_s ? `${Math.round(p.travel_time_s / 60)} min` : "—"}
        {p.distance_m ? (
          <span className="text-ink-500"> · {Math.round(p.distance_m)} m</span>
        ) : (
          <span className="text-amber-700"> · no distance</span>
        )}
      </span>
    );
  }

  if (type === "passenger_od" || type === "travel_behaviour") {
    return (
      <span>
        {p.origin_label ?? "—"} → {p.destination_label ?? "—"}
      </span>
    );
  }

  if (type === "traffic_volume" || type === "classified_count") {
    return (
      <span className="tabular">
        {p.total_vehicles ?? "—"} veh
        {p.interval_minutes ? (
          <span className="text-ink-500"> / {p.interval_minutes} min</span>
        ) : null}
      </span>
    );
  }

  const answerCount = Object.keys(observation.answers ?? {}).length;
  return <span className="text-ink-500">{answerCount} answers</span>;
}

/**
 * Correction form.
 *
 * Deliberately narrow: one field at a time, a reason required, and the
 * original value shown so the reviewer sees exactly what they are changing.
 */
function CorrectionForm({ projectId, observation, onClose }) {
  const [state, formAction, pending] = useActionState(correctObservationAction, {});

  if (!observation) return null;

  const p = observation.payload ?? {};
  const correctable = correctableFields(observation.survey_type, p);

  if (state?.success) {
    return (
      <PanelBody className="border-t border-border-subtle bg-moss-50">
        <Alert tone="success">{state.message}</Alert>
        <Button variant="secondary" size="sm" className="mt-3" onClick={onClose}>
          Close
        </Button>
      </PanelBody>
    );
  }

  return (
    <PanelBody className="border-t border-border-subtle bg-surface-sunken">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-data-sm font-semibold text-navy-900">
            Correct a submitted value
          </h3>
          <p className="mt-0.5 max-w-2xl text-data-xs leading-relaxed text-ink-600">
            The original value is written to the correction log before the new
            one is saved, together with the reason you give. Nothing is
            overwritten without that record.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
      </div>

      {state?.error ? (
        <Alert tone="danger" className="mb-3">
          {state.error}
        </Alert>
      ) : null}

      <form action={formAction} className="grid gap-3 sm:grid-cols-3">
        <input type="hidden" name="projectId" value={projectId} />
        <input type="hidden" name="observationId" value={observation.id} />

        <div>
          <Label htmlFor="fieldPath" required>
            Field
          </Label>
          <Select id="fieldPath" name="fieldPath" required className="mt-1.5">
            {correctable.map((f) => (
              <option key={f.path} value={f.path}>
                {f.label} (now: {f.current ?? "empty"})
              </option>
            ))}
          </Select>
        </div>

        <div>
          <Label htmlFor="newValue" required>
            Corrected value
          </Label>
          <Input
            id="newValue"
            name="newValue"
            required
            className="mt-1.5"
            invalid={Boolean(state?.fieldErrors?.newValue)}
          />
          <FieldMessage>{state?.fieldErrors?.newValue}</FieldMessage>
        </div>

        <div>
          <Label htmlFor="reason" required>
            Reason
          </Label>
          <Input
            id="reason"
            name="reason"
            required
            className="mt-1.5"
            placeholder="e.g. Surveyor confirmed a transposition error"
            invalid={Boolean(state?.fieldErrors?.reason)}
          />
          <FieldMessage>{state?.fieldErrors?.reason}</FieldMessage>
        </div>

        <div className="sm:col-span-3">
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? "Applying…" : "Apply correction"}
          </Button>
        </div>
      </form>
    </PanelBody>
  );
}

/**
 * Fields a correction may target.
 *
 * Mirrors the whitelist in `apply_observation_correction`, so the form cannot
 * offer a field the database will refuse.
 */
function correctableFields(surveyType, payload) {
  const table = {
    boarding_alighting: "boarding_alighting_observations",
    passenger_od: "od_observations",
    travel_behaviour: "od_observations",
    speed_delay: "speed_delay_observations",
    traffic_volume: "traffic_volume_observations",
    classified_count: "traffic_volume_observations",
    turning_movement: "traffic_volume_observations",
  }[surveyType];

  const byType = {
    boarding_alighting: [
      ["boardings", "Boardings"],
      ["alightings", "Alightings"],
      ["observed_load", "Observed load"],
      ["arriving_load", "Arriving load"],
      ["stop_sequence", "Stop sequence"],
      ["dwell_seconds", "Dwell time (s)"],
      ["passengers_denied", "Passengers denied"],
    ],
    speed_delay: [
      ["travel_time_s", "Travel time (s)"],
      ["running_time_s", "Running time (s)"],
      ["stopped_time_s", "Stopped time (s)"],
      ["distance_m", "Distance (m)"],
      ["signal_delay_s", "Signal delay (s)"],
      ["congestion_delay_s", "Congestion delay (s)"],
    ],
    passenger_od: [
      ["transfers", "Transfers"],
      ["access_walk_m", "Access walk (m)"],
      ["egress_walk_m", "Egress walk (m)"],
      ["fare_paid", "Fare paid"],
      ["weight", "Expansion weight"],
    ],
    traffic_volume: [
      ["total_vehicles", "Total vehicles"],
      ["interval_minutes", "Interval (min)"],
    ],
  };

  const fields = byType[surveyType] ?? byType.traffic_volume ?? [];

  if (!table) return [];

  return fields.map(([column, label]) => ({
    path: `${table}.${column}`,
    label,
    current: payload[column] ?? null,
  }));
}
