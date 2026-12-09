"use client";

import { useActionState, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, X } from "lucide-react";

import { formatDistance } from "@/lib/engineering/units.js";
import { setRouteStopsAction } from "../../actions.js";
import {
  Alert,
  Button,
  Label,
  Panel,
  PanelBody,
  PanelDescription,
  PanelFooter,
  PanelHeader,
  PanelTitle,
  Select,
} from "@/components/ui/index.js";

/**
 * Stop sequence editor.
 *
 * The order matters to more than display: the passenger load recurrence walks
 * the stops in sequence, and chainage is computed by projecting them onto the
 * alignment in that order. A wrong sequence produces a load profile that
 * describes no real journey.
 */
export function StopSequenceEditor({
  projectId,
  routeId,
  direction,
  routeStops,
  allStops,
  alignments,
  canEdit,
  className,
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [state, formAction, pending] = useActionState(setRouteStopsAction, {});

  const [sequence, setSequence] = useState(() =>
    routeStops.map((rs) => rs.id)
  );
  const [alignmentId, setAlignmentId] = useState(
    alignments.find((a) => a.is_active)?.id ?? alignments[0]?.id ?? ""
  );

  const stopsById = new Map(allStops.map((s) => [s.id, s]));
  const available = allStops.filter((s) => !sequence.includes(s.id));

  const changeDirection = (value) => {
    const next = new URLSearchParams(searchParams.toString());
    next.set("direction", value);
    router.replace(
      `/projects/${projectId}/network/routes/${routeId}?${next.toString()}`,
      { scroll: false }
    );
  };

  const move = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= sequence.length) return;
    const next = [...sequence];
    [next[index], next[target]] = [next[target], next[index]];
    setSequence(next);
  };

  const remove = (index) => {
    setSequence(sequence.filter((_, i) => i !== index));
  };

  const add = (stopId) => {
    if (!stopId || sequence.includes(stopId)) return;
    setSequence([...sequence, stopId]);
  };

  const dirty =
    sequence.length !== routeStops.length ||
    sequence.some((id, i) => routeStops[i]?.id !== id);

  return (
    <Panel className={className}>
      <PanelHeader
        actions={
          <Select
            value={direction}
            onChange={(e) => changeDirection(e.target.value)}
            className="h-8 w-auto text-data-sm"
            aria-label="Direction"
          >
            <option value="outbound">Outbound</option>
            <option value="inbound">Inbound</option>
          </Select>
        }
      >
        <PanelTitle>Stop sequence</PanelTitle>
        <PanelDescription>
          The order the vehicle visits stops in this direction. The passenger
          load profile walks this sequence, and chainage is computed by
          projecting the stops onto the alignment in this order.
        </PanelDescription>
      </PanelHeader>

      <PanelBody>
        {state?.error ? (
          <Alert tone="danger" className="mb-3">
            {state.error}
          </Alert>
        ) : null}
        {state?.success ? (
          <Alert tone="success" className="mb-3">
            {state.message}
          </Alert>
        ) : null}

        {sequence.length === 0 ? (
          <p className="text-data-sm text-ink-500">
            No stops in this direction yet. Add them below.
          </p>
        ) : (
          <ol className="space-y-1.5">
            {sequence.map((stopId, index) => {
              const stop = stopsById.get(stopId);
              const routeStop = routeStops.find((rs) => rs.id === stopId);
              if (!stop) return null;

              return (
                <li
                  key={stopId}
                  className="flex items-center gap-2 rounded-control border border-border-subtle bg-surface px-3 py-2"
                >
                  <span className="tabular w-7 shrink-0 text-data-sm font-semibold text-ink-500">
                    {index + 1}
                  </span>

                  <div className="min-w-0 flex-1">
                    <span className="text-data-sm font-medium text-navy-900">
                      {stop.name}
                    </span>
                    <span className="ml-2 font-mono text-data-xs text-ink-500">
                      {stop.code}
                    </span>
                    {stop.metadata?.needsPositioning ? (
                      <span className="ml-2 text-data-xs text-amber-700">
                        position not surveyed
                      </span>
                    ) : null}
                  </div>

                  <span className="tabular shrink-0 text-data-xs text-ink-500">
                    {routeStop?.cumulativeDistanceM !== null &&
                    routeStop?.cumulativeDistanceM !== undefined
                      ? formatDistance(routeStop.cumulativeDistanceM)
                      : "—"}
                  </span>

                  {canEdit ? (
                    <div className="flex shrink-0 gap-0.5">
                      <button
                        type="button"
                        onClick={() => move(index, -1)}
                        disabled={index === 0}
                        className="rounded-control p-1 text-ink-500 hover:bg-ink-100 disabled:opacity-30"
                        aria-label={`Move ${stop.name} earlier`}
                      >
                        <ArrowUp className="size-3.5" aria-hidden />
                      </button>
                      <button
                        type="button"
                        onClick={() => move(index, 1)}
                        disabled={index === sequence.length - 1}
                        className="rounded-control p-1 text-ink-500 hover:bg-ink-100 disabled:opacity-30"
                        aria-label={`Move ${stop.name} later`}
                      >
                        <ArrowDown className="size-3.5" aria-hidden />
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(index)}
                        className="rounded-control p-1 text-ink-400 hover:bg-clay-50 hover:text-clay-600"
                        aria-label={`Remove ${stop.name}`}
                      >
                        <X className="size-3.5" aria-hidden />
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}

        {canEdit ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="add-stop">Add a stop</Label>
              <Select
                id="add-stop"
                className="mt-1.5"
                value=""
                onChange={(e) => add(e.target.value)}
                disabled={available.length === 0}
              >
                <option value="">
                  {available.length === 0
                    ? "Every stop is already in the sequence"
                    : "Choose a stop…"}
                </option>
                {available.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label
                htmlFor="seq-alignment"
                hint="Chainage is computed against this alignment."
              >
                Alignment
              </Label>
              <Select
                id="seq-alignment"
                className="mt-1.5"
                value={alignmentId}
                onChange={(e) => setAlignmentId(e.target.value)}
              >
                <option value="">Not tied to an alignment</option>
                {alignments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.length_m ? "" : " — no geometry"}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        ) : null}
      </PanelBody>

      {canEdit ? (
        <PanelFooter>
          <form action={formAction} className="flex items-center gap-3">
            <input type="hidden" name="projectId" value={projectId} />
            <input type="hidden" name="routeId" value={routeId} />
            <input type="hidden" name="direction" value={direction} />
            <input type="hidden" name="alignmentId" value={alignmentId} />
            <input type="hidden" name="stopIds" value={sequence.join(",")} />

            <Button
              type="submit"
              variant={dirty ? "primary" : "secondary"}
              size="sm"
              disabled={pending}
            >
              {pending ? "Saving…" : "Save stop sequence"}
            </Button>

            {dirty ? (
              <span className="text-data-xs text-amber-700">Unsaved changes</span>
            ) : null}
          </form>
        </PanelFooter>
      ) : null}
    </Panel>
  );
}
