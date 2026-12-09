"use client";

import { useActionState, useMemo, useState } from "react";
import { MapPin, Plus, Search } from "lucide-react";

import { MapPanel } from "@/components/map/map-panel.js";
import { cn, humaniseEnum } from "@/lib/utils.js";
import {
  createStopAction,
  positionStopAction,
  updateStopAction,
} from "../actions.js";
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
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui/index.js";

const STOP_KINDS = [
  "bus_stop",
  "terminal",
  "interchange",
  "survey_point",
  "intersection",
  "landmark",
];

/** Corridor sides, including the two the corridor study turns on. */
const CORRIDOR_SIDES = [
  { value: "", label: "Not assigned" },
  { value: "lower_road", label: "Lower road" },
  { value: "upper_road_dbl", label: "Upper road (DBL)" },
  { value: "both", label: "Serves both" },
];

export function StopsManager({ projectId, stops, zones, mapConfig, canEdit }) {
  const [selectedId, setSelectedId] = useState(null);
  const [filter, setFilter] = useState("");
  const [showCreate, setShowCreate] = useState(false);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return stops;
    return stops.filter(
      (s) =>
        s.name?.toLowerCase().includes(q) ||
        s.code?.toLowerCase().includes(q) ||
        s.road_name?.toLowerCase().includes(q)
    );
  }, [stops, filter]);

  const selected = stops.find((s) => s.id === selectedId) ?? null;
  const unpositioned = stops.filter((s) => s.metadata?.needsPositioning === true);

  return (
    <div className="space-y-5">
      {/* Map */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Stop locations</PanelTitle>
          <PanelDescription>
            Select a stop to edit it. A dashed outline marks a placeholder
            position that has not yet been surveyed.
          </PanelDescription>
        </PanelHeader>
        <PanelBody className="p-3">
          <MapPanel
            mapConfig={mapConfig}
            stops={stops}
            selectedStopId={selectedId}
            onSelectStop={setSelectedId}
            height="26rem"
          />
        </PanelBody>
      </Panel>

      {/* Editor for the selected stop */}
      {selected && canEdit ? (
        <StopEditor
          key={selected.id}
          projectId={projectId}
          stop={selected}
          onClose={() => setSelectedId(null)}
        />
      ) : null}

      {/* Stop list */}
      <Panel>
        <PanelHeader
          actions={
            canEdit ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setShowCreate((v) => !v)}
              >
                <Plus className="size-3.5" aria-hidden />
                {showCreate ? "Cancel" : "Add stop"}
              </Button>
            ) : null
          }
        >
          <PanelTitle>All stops</PanelTitle>
          <PanelDescription>
            {stops.length} stop{stops.length === 1 ? "" : "s"}
            {unpositioned.length > 0
              ? `, ${unpositioned.length} awaiting a surveyed position`
              : ""}
          </PanelDescription>
        </PanelHeader>

        {showCreate && canEdit ? (
          <CreateStopForm projectId={projectId} onDone={() => setShowCreate(false)} />
        ) : null}

        <PanelBody className="border-b border-border-subtle">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-400"
              aria-hidden
            />
            <Input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search by name, code or road"
              className="pl-8"
              aria-label="Search stops"
            />
          </div>
        </PanelBody>

        {filtered.length === 0 ? (
          <PanelBody>
            <p className="text-data-sm text-ink-500">
              {stops.length === 0
                ? "No stops yet. Add them manually, or create them from a project template."
                : "No stops match that search."}
            </p>
          </PanelBody>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Stop</TH>
                <TH>Kind</TH>
                <TH>Road</TH>
                <TH>Corridor side</TH>
                <TH>Position</TH>
                <TH>Facilities</TH>
              </TR>
            </THead>
            <TBody>
              {filtered.map((s) => {
                const needsPositioning = s.metadata?.needsPositioning === true;
                return (
                  <TR
                    key={s.id}
                    className={cn(
                      "cursor-pointer",
                      selectedId === s.id && "bg-engineering-50/60"
                    )}
                    onClick={() => setSelectedId(s.id)}
                  >
                    <TD>
                      <span className="font-medium text-navy-900">{s.name}</span>
                      <p className="font-mono text-data-xs text-ink-500">{s.code}</p>
                    </TD>
                    <TD className="text-data-xs">{humaniseEnum(s.kind)}</TD>
                    <TD className="text-data-xs">{s.road_name ?? "—"}</TD>
                    <TD className="text-data-xs">
                      {s.corridor_side ? humaniseEnum(s.corridor_side) : "—"}
                    </TD>
                    <TD>
                      {needsPositioning ? (
                        <Badge tone="warning">Placeholder</Badge>
                      ) : (
                        <span className="tabular text-data-xs text-ink-600">
                          {Number(s.lat).toFixed(4)}, {Number(s.lon).toFixed(4)}
                        </span>
                      )}
                    </TD>
                    <TD className="text-data-xs">
                      <div className="flex gap-1">
                        {s.has_shelter === true ? (
                          <Badge tone="neutral">shelter</Badge>
                        ) : null}
                        {s.is_accessible === true ? (
                          <Badge tone="neutral">step-free</Badge>
                        ) : null}
                        {s.has_shelter === null && s.is_accessible === null ? (
                          <span className="text-ink-400">not surveyed</span>
                        ) : null}
                      </div>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Panel>
    </div>
  );
}

/** Editing a single stop: position first, then attributes. */
function StopEditor({ projectId, stop, onClose }) {
  const [posState, posAction, positioning] = useActionState(positionStopAction, {});
  const [attrState, attrAction, saving] = useActionState(updateStopAction, {});

  const needsPositioning = stop.metadata?.needsPositioning === true;

  return (
    <Panel className={needsPositioning ? "border-amber-300" : undefined}>
      <PanelHeader
        actions={
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <PanelTitle>{stop.name}</PanelTitle>
          <span className="font-mono text-data-xs text-ink-500">{stop.code}</span>
          {needsPositioning ? <Badge tone="warning">Placeholder position</Badge> : null}
        </div>
      </PanelHeader>

      <PanelBody className="space-y-5">
        {/* Position */}
        <div>
          <h3 className="mb-1 text-data-sm font-semibold text-navy-900">
            {needsPositioning ? "Set the surveyed position" : "Position"}
          </h3>
          <p className="mb-3 max-w-2xl text-data-xs leading-relaxed text-ink-600">
            {needsPositioning
              ? "Enter the coordinates recorded during reconnaissance. Once set, this stop joins the accessibility analysis and gains chainage along the route."
              : "Adjust the coordinates if the surveyed position has changed."}
          </p>

          {posState?.error ? (
            <Alert tone="danger" className="mb-3">
              {posState.error}
            </Alert>
          ) : null}
          {posState?.success ? (
            <Alert tone="success" className="mb-3">
              {posState.message}
            </Alert>
          ) : null}

          <form action={posAction} className="grid gap-3 sm:grid-cols-4">
            <input type="hidden" name="projectId" value={projectId} />
            <input type="hidden" name="stopId" value={stop.id} />

            <div>
              <Label htmlFor={`lat-${stop.id}`} required>
                Latitude
              </Label>
              <Input
                id={`lat-${stop.id}`}
                name="lat"
                type="number"
                step="0.000001"
                required
                defaultValue={needsPositioning ? "" : Number(stop.lat).toFixed(6)}
                placeholder="-1.939400"
                className="mt-1.5 font-mono"
              />
            </div>

            <div>
              <Label htmlFor={`lon-${stop.id}`} required>
                Longitude
              </Label>
              <Input
                id={`lon-${stop.id}`}
                name="lon"
                type="number"
                step="0.000001"
                required
                defaultValue={needsPositioning ? "" : Number(stop.lon).toFixed(6)}
                placeholder="30.058600"
                className="mt-1.5 font-mono"
              />
            </div>

            <div>
              <Label htmlFor={`road-${stop.id}`}>Road</Label>
              <Input
                id={`road-${stop.id}`}
                name="roadName"
                defaultValue={stop.road_name ?? ""}
                className="mt-1.5"
              />
            </div>

            <div>
              <Label htmlFor={`side-${stop.id}`}>Corridor side</Label>
              <Select
                id={`side-${stop.id}`}
                name="corridorSide"
                defaultValue={stop.corridor_side ?? ""}
                className="mt-1.5"
              >
                {CORRIDOR_SIDES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="sm:col-span-4">
              <Button type="submit" variant="primary" size="sm" disabled={positioning}>
                <MapPin className="size-3.5" aria-hidden />
                {positioning ? "Saving…" : "Save position"}
              </Button>
            </div>
          </form>
        </div>

        {/* Attributes */}
        <div className="border-t border-border-subtle pt-5">
          <h3 className="mb-1 text-data-sm font-semibold text-navy-900">
            Stop details and facilities
          </h3>
          <p className="mb-3 text-data-xs leading-relaxed text-ink-600">
            Leave a facility as &ldquo;not surveyed&rdquo; unless it has been
            checked. An unticked box would otherwise be read as evidence that
            the facility is absent.
          </p>

          {attrState?.success ? (
            <Alert tone="success" className="mb-3">
              {attrState.message}
            </Alert>
          ) : null}

          <form action={attrAction} className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="projectId" value={projectId} />
            <input type="hidden" name="stopId" value={stop.id} />

            <div>
              <Label htmlFor={`name-${stop.id}`} required>
                Name
              </Label>
              <Input
                id={`name-${stop.id}`}
                name="name"
                defaultValue={stop.name}
                required
                className="mt-1.5"
              />
            </div>

            <div>
              <Label htmlFor={`kind-${stop.id}`}>Kind</Label>
              <Select
                id={`kind-${stop.id}`}
                name="kind"
                defaultValue={stop.kind}
                className="mt-1.5"
              >
                {STOP_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {humaniseEnum(k)}
                  </option>
                ))}
              </Select>
            </div>

            {[
              { name: "hasShelter", label: "Shelter", value: stop.has_shelter },
              { name: "hasSeating", label: "Seating", value: stop.has_seating },
              { name: "hasSignage", label: "Signage", value: stop.has_signage },
              { name: "isAccessible", label: "Step-free access", value: stop.is_accessible },
            ].map((f) => (
              <div key={f.name}>
                <Label htmlFor={`${f.name}-${stop.id}`}>{f.label}</Label>
                <Select
                  id={`${f.name}-${stop.id}`}
                  name={f.name}
                  defaultValue={f.value === true ? "true" : f.value === false ? "false" : ""}
                  className="mt-1.5"
                >
                  <option value="">Not surveyed</option>
                  <option value="true">Yes</option>
                  <option value="false">No</option>
                </Select>
              </div>
            ))}

            <div className="sm:col-span-2">
              <Label htmlFor={`notes-${stop.id}`}>Notes</Label>
              <Input
                id={`notes-${stop.id}`}
                name="notes"
                defaultValue={stop.notes ?? ""}
                className="mt-1.5"
              />
            </div>

            <div className="sm:col-span-2">
              <Button type="submit" variant="secondary" size="sm" disabled={saving}>
                {saving ? "Saving…" : "Save details"}
              </Button>
            </div>
          </form>
        </div>
      </PanelBody>
    </Panel>
  );
}

function CreateStopForm({ projectId, onDone }) {
  const [state, formAction, pending] = useActionState(createStopAction, {});

  if (state?.success) onDone?.();

  return (
    <PanelBody className="border-b border-border-subtle bg-surface-sunken">
      {state?.error ? (
        <Alert tone="danger" className="mb-3">
          {state.error}
        </Alert>
      ) : null}

      <form action={formAction} className="grid gap-3 sm:grid-cols-3">
        <input type="hidden" name="projectId" value={projectId} />

        <div>
          <Label htmlFor="new-code" required>
            Code
          </Label>
          <Input
            id="new-code"
            name="code"
            required
            className="mt-1.5 font-mono"
            placeholder="102-01"
            invalid={Boolean(state?.fieldErrors?.code)}
          />
          <FieldMessage>{state?.fieldErrors?.code}</FieldMessage>
        </div>

        <div className="sm:col-span-2">
          <Label htmlFor="new-name" required>
            Name
          </Label>
          <Input
            id="new-name"
            name="name"
            required
            className="mt-1.5"
            placeholder="Muhima"
            invalid={Boolean(state?.fieldErrors?.name)}
          />
          <FieldMessage>{state?.fieldErrors?.name}</FieldMessage>
        </div>

        <div>
          <Label htmlFor="new-lat" required>
            Latitude
          </Label>
          <Input
            id="new-lat"
            name="lat"
            type="number"
            step="0.000001"
            required
            className="mt-1.5 font-mono"
            placeholder="-1.939400"
            invalid={Boolean(state?.fieldErrors?.lat)}
          />
          <FieldMessage>{state?.fieldErrors?.lat}</FieldMessage>
        </div>

        <div>
          <Label htmlFor="new-lon" required>
            Longitude
          </Label>
          <Input
            id="new-lon"
            name="lon"
            type="number"
            step="0.000001"
            required
            className="mt-1.5 font-mono"
            placeholder="30.058600"
            invalid={Boolean(state?.fieldErrors?.lon)}
          />
          <FieldMessage>{state?.fieldErrors?.lon}</FieldMessage>
        </div>

        <div>
          <Label htmlFor="new-kind">Kind</Label>
          <Select id="new-kind" name="kind" className="mt-1.5" defaultValue="bus_stop">
            {STOP_KINDS.map((k) => (
              <option key={k} value={k}>
                {humaniseEnum(k)}
              </option>
            ))}
          </Select>
        </div>

        <div>
          <Label htmlFor="new-road">Road</Label>
          <Input id="new-road" name="roadName" className="mt-1.5" />
        </div>

        <div>
          <Label htmlFor="new-side">Corridor side</Label>
          <Select id="new-side" name="corridorSide" className="mt-1.5" defaultValue="">
            {CORRIDOR_SIDES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
        </div>

        <div className="sm:col-span-3 flex gap-2">
          <Button type="submit" variant="primary" size="sm" disabled={pending}>
            {pending ? "Creating…" : "Create stop"}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onDone}>
            Cancel
          </Button>
        </div>
      </form>
    </PanelBody>
  );
}
