"use client";

import { useActionState, useState } from "react";
import { Plus, Trash2 } from "lucide-react";

import {
  createScenarioAction,
  deleteScenarioAction,
  removeScenarioAssumptionAction,
  setScenarioAssumptionAction,
  setScenarioRouteAction,
} from "./actions.js";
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
  PanelHeader,
  PanelTitle,
  Select,
  Textarea,
} from "@/components/ui/index.js";

/** Assumptions a scenario comparison commonly needs. */
const SUGGESTED_ASSUMPTIONS = [
  { key: "walking_speed_kmh", label: "Walking speed", unit: "km/h" },
  { key: "transfer_penalty_min", label: "Transfer penalty", unit: "min" },
  { key: "circuity_factor", label: "Walking circuity factor", unit: "ratio" },
  { key: "value_of_time_rwf_hr", label: "Value of time", unit: "RWF/hour" },
  { key: "boarding_time_per_passenger_s", label: "Boarding time per passenger", unit: "s" },
];

export function ScenarioManager({ projectId, scenarios, routes, stops, canEdit }) {
  const [createState, createAction, creating] = useActionState(createScenarioAction, {});
  const [expanded, setExpanded] = useState(null);

  return (
    <div className="space-y-5">
      {scenarios.map((scenario) => (
        <ScenarioCard
          key={scenario.id}
          projectId={projectId}
          scenario={scenario}
          routes={routes}
          stops={stops}
          canEdit={canEdit}
          expanded={expanded === scenario.id}
          onToggle={() => setExpanded(expanded === scenario.id ? null : scenario.id)}
        />
      ))}

      {canEdit ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Add a scenario</PanelTitle>
            <PanelDescription>
              Mark the configuration currently in service as the baseline.
              Alternatives are compared against it.
            </PanelDescription>
          </PanelHeader>
          <PanelBody>
            {createState?.error ? (
              <Alert tone="danger" className="mb-3">
                {createState.error}
              </Alert>
            ) : null}
            {createState?.success ? (
              <Alert tone="success" className="mb-3">
                {createState.message}
              </Alert>
            ) : null}

            <form action={createAction} className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="projectId" value={projectId} />

              <div>
                <Label htmlFor="s-name" required>
                  Scenario name
                </Label>
                <Input
                  id="s-name"
                  name="name"
                  required
                  className="mt-1.5"
                  placeholder="Alternative — routes 102 and 212 via DBL"
                  invalid={Boolean(createState?.fieldErrors?.name)}
                />
                <FieldMessage>{createState?.fieldErrors?.name}</FieldMessage>
              </div>

              <div>
                <Label htmlFor="s-code">Short code</Label>
                <Input id="s-code" name="code" className="mt-1.5 font-mono" placeholder="ALT-2" />
              </div>

              <div className="sm:col-span-2">
                <Label htmlFor="s-description">Description</Label>
                <Textarea
                  id="s-description"
                  name="description"
                  rows={2}
                  className="mt-1.5"
                  placeholder="What changes in this scenario, and why it is worth testing."
                />
              </div>

              <div className="sm:col-span-2">
                <label className="flex items-center gap-2 text-data-sm text-ink-700">
                  <input
                    type="checkbox"
                    name="isBaseline"
                    className="size-4 accent-engineering-600"
                  />
                  This is the baseline — the configuration currently in service
                </label>
              </div>

              <div className="sm:col-span-2">
                <Button type="submit" variant="primary" disabled={creating}>
                  <Plus className="size-4" aria-hidden />
                  {creating ? "Creating…" : "Create scenario"}
                </Button>
              </div>
            </form>
          </PanelBody>
        </Panel>
      ) : null}
    </div>
  );
}

function ScenarioCard({ projectId, scenario, routes, stops, canEdit, expanded, onToggle }) {
  const assumptions = Object.entries(scenario.assumptions ?? {});
  const scenarioRoutes = scenario.scenario_routes ?? [];

  return (
    <Panel>
      <PanelHeader
        actions={
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={onToggle}>
              {expanded ? "Close" : "Configure"}
            </Button>
            {canEdit && !scenario.is_baseline ? (
              <form action={deleteScenarioAction}>
                <input type="hidden" name="projectId" value={projectId} />
                <input type="hidden" name="scenarioId" value={scenario.id} />
                <Button type="submit" variant="ghost" size="sm" className="text-clay-600">
                  <Trash2 className="size-3.5" aria-hidden />
                </Button>
              </form>
            ) : null}
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <PanelTitle>{scenario.name}</PanelTitle>
          {scenario.is_baseline ? <Badge tone="navy">Baseline</Badge> : null}
          {scenario.code ? (
            <span className="font-mono text-data-xs text-ink-500">{scenario.code}</span>
          ) : null}
        </div>
        {scenario.description ? (
          <PanelDescription>{scenario.description}</PanelDescription>
        ) : null}
      </PanelHeader>

      <PanelBody className="space-y-3">
        {/* Configured routes */}
        {scenarioRoutes.length === 0 ? (
          <Alert tone="info">
            No routes configured. Until a route and alignment are set, this
            scenario has nothing to compare.
          </Alert>
        ) : (
          <div>
            <h3 className="mb-1.5 text-data-xs font-semibold uppercase tracking-wide text-ink-600">
              Routes in this scenario
            </h3>
            <ul className="space-y-1.5">
              {scenarioRoutes.map((sr) => (
                <li
                  key={sr.id}
                  className="rounded-control border border-border-subtle bg-surface-sunken px-3 py-2 text-data-sm"
                >
                  <span className="font-medium text-navy-900">
                    Route {sr.routes?.route_number}
                  </span>
                  {sr.route_alignments ? (
                    <span className="ml-1.5 text-ink-600">
                      via {sr.route_alignments.name}
                    </span>
                  ) : null}
                  <span className="mt-0.5 block text-data-xs text-ink-500">
                    {sr.served_stop_ids?.length ?? 0} stops served
                    {sr.dropped_stop_ids?.length > 0 ? (
                      <span className="text-amber-700">
                        {" "}
                        · {sr.dropped_stop_ids.length} dropped
                      </span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Assumptions */}
        <div>
          <h3 className="mb-1.5 text-data-xs font-semibold uppercase tracking-wide text-ink-600">
            Assumptions
          </h3>
          {assumptions.length === 0 ? (
            <p className="text-data-sm text-ink-500">
              None recorded. Any metric that depends on an assumption is
              reported as estimated, with the assumption and its source shown
              alongside it.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {assumptions.map(([key, a]) => (
                <li
                  key={key}
                  className="flex items-start justify-between gap-3 rounded-control border border-border-subtle bg-surface-sunken px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="text-data-sm">
                      <span className="font-medium text-navy-900">{key}</span>
                      <span className="ml-2 tabular text-engineering-700">
                        {String(a.value)}
                        {a.unit ? ` ${a.unit}` : ""}
                      </span>
                    </p>
                    <p className="mt-0.5 text-data-xs leading-relaxed text-ink-500">
                      {a.source}
                    </p>
                  </div>
                  {canEdit ? (
                    <form action={removeScenarioAssumptionAction}>
                      <input type="hidden" name="projectId" value={projectId} />
                      <input type="hidden" name="scenarioId" value={scenario.id} />
                      <input type="hidden" name="key" value={key} />
                      <button
                        type="submit"
                        className="rounded-control p-1 text-ink-400 hover:text-clay-600"
                        aria-label={`Remove ${key}`}
                      >
                        <Trash2 className="size-3.5" aria-hidden />
                      </button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </PanelBody>

      {expanded && canEdit ? (
        <PanelBody className="space-y-5 border-t border-border-subtle bg-surface-sunken">
          <RouteConfigForm
            projectId={projectId}
            scenario={scenario}
            routes={routes}
            stops={stops}
          />
          <AssumptionForm projectId={projectId} scenario={scenario} />
        </PanelBody>
      ) : null}
    </Panel>
  );
}

function RouteConfigForm({ projectId, scenario, routes, stops }) {
  const [state, formAction, pending] = useActionState(setScenarioRouteAction, {});
  const [routeId, setRouteId] = useState(routes[0]?.id ?? "");

  const route = routes.find((r) => r.id === routeId);
  const alignments = route?.route_alignments ?? [];

  return (
    <div>
      <h3 className="mb-1 text-data-sm font-semibold text-navy-900">
        Configure a route
      </h3>
      <p className="mb-3 max-w-2xl text-data-xs leading-relaxed text-ink-600">
        Choose the alignment this scenario uses, and tick the stops it serves.
        Unticked stops are recorded as dropped, which is what lets the
        comparison quantify the additional walking distance passengers would
        face.
      </p>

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

      <form action={formAction} className="space-y-3">
        <input type="hidden" name="projectId" value={projectId} />
        <input type="hidden" name="scenarioId" value={scenario.id} />

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor={`sr-route-${scenario.id}`} required>
              Route
            </Label>
            <Select
              id={`sr-route-${scenario.id}`}
              name="routeId"
              required
              className="mt-1.5"
              value={routeId}
              onChange={(e) => setRouteId(e.target.value)}
            >
              {routes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.route_number} — {r.name}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <Label htmlFor={`sr-align-${scenario.id}`}>Alignment</Label>
            <Select id={`sr-align-${scenario.id}`} name="alignmentId" className="mt-1.5">
              {alignments.length === 0 ? (
                <option value="">No alignments on this route</option>
              ) : (
                alignments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.length_m ? ` (${(a.length_m / 1000).toFixed(2)} km)` : " — no geometry"}
                  </option>
                ))
              )}
            </Select>
          </div>
        </div>

        {/* Stop selection */}
        {stops.length > 0 ? (
          <fieldset>
            <legend className="text-data-sm font-medium text-navy-900">
              Stops served
            </legend>
            <p className="mb-2 text-data-xs text-ink-500">
              Leave all ticked to serve the full route.
            </p>
            <div className="scroll-thin max-h-56 space-y-1 overflow-y-auto rounded-control border border-border-subtle bg-surface p-2">
              {stops.map((s) => (
                <label
                  key={s.id}
                  className="flex items-center gap-2 px-1.5 py-1 text-data-sm text-ink-700"
                >
                  <input
                    type="checkbox"
                    name="servedStopId"
                    value={s.id}
                    defaultChecked
                    className="size-4 shrink-0 accent-engineering-600"
                  />
                  <span className="min-w-0 truncate">
                    {s.name}
                    <span className="ml-1 font-mono text-data-xs text-ink-500">
                      {s.code}
                    </span>
                    {s.corridor_side ? (
                      <span className="ml-1 text-data-xs text-ink-500">
                        · {s.corridor_side.replace(/_/g, " ")}
                      </span>
                    ) : null}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label
              htmlFor={`sr-headway-${scenario.id}`}
              hint="Leave blank if unchanged from the baseline."
            >
              Headway in this scenario (min)
            </Label>
            <Input
              id={`sr-headway-${scenario.id}`}
              name="headwayMinutes"
              type="number"
              step="0.5"
              min="0.5"
              className="mt-1.5"
            />
          </div>
          <div>
            <Label htmlFor={`sr-notes-${scenario.id}`}>Notes</Label>
            <Input id={`sr-notes-${scenario.id}`} name="notes" className="mt-1.5" />
          </div>
        </div>

        <Button type="submit" variant="primary" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save route configuration"}
        </Button>
      </form>
    </div>
  );
}

function AssumptionForm({ projectId, scenario }) {
  const [state, formAction, pending] = useActionState(setScenarioAssumptionAction, {});
  const [key, setKey] = useState(SUGGESTED_ASSUMPTIONS[0].key);

  const suggestion = SUGGESTED_ASSUMPTIONS.find((s) => s.key === key);

  return (
    <div className="border-t border-border-subtle pt-5">
      <h3 className="mb-1 text-data-sm font-semibold text-navy-900">
        Record an assumption
      </h3>
      <p className="mb-3 max-w-2xl text-data-xs leading-relaxed text-ink-600">
        A source is required. Any metric depending on an assumption is reported
        as estimated rather than measured, and the source is shown wherever that
        metric appears — including in generated reports.
      </p>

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

      <form action={formAction} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="projectId" value={projectId} />
        <input type="hidden" name="scenarioId" value={scenario.id} />

        <div>
          <Label htmlFor={`as-key-${scenario.id}`} required>
            Assumption
          </Label>
          <Select
            id={`as-key-${scenario.id}`}
            name="key"
            className="mt-1.5"
            value={key}
            onChange={(e) => setKey(e.target.value)}
          >
            {SUGGESTED_ASSUMPTIONS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </Select>
          <FieldMessage>{state?.fieldErrors?.key}</FieldMessage>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label htmlFor={`as-value-${scenario.id}`} required>
              Value
            </Label>
            <Input
              id={`as-value-${scenario.id}`}
              name="value"
              required
              className="mt-1.5"
              invalid={Boolean(state?.fieldErrors?.value)}
            />
            <FieldMessage>{state?.fieldErrors?.value}</FieldMessage>
          </div>
          <div>
            <Label htmlFor={`as-unit-${scenario.id}`}>Unit</Label>
            <Input
              id={`as-unit-${scenario.id}`}
              name="unit"
              className="mt-1.5"
              defaultValue={suggestion?.unit ?? ""}
              key={`unit-${key}`}
            />
          </div>
        </div>

        <div className="sm:col-span-2">
          <Label htmlFor={`as-source-${scenario.id}`} required>
            Source
          </Label>
          <Input
            id={`as-source-${scenario.id}`}
            name="source"
            required
            className="mt-1.5"
            placeholder="e.g. Measured during the reconnaissance survey, 4 March 2026"
            invalid={Boolean(state?.fieldErrors?.source)}
          />
          <FieldMessage>{state?.fieldErrors?.source}</FieldMessage>
        </div>

        <div className="sm:col-span-2">
          <Button type="submit" variant="primary" size="sm" disabled={pending}>
            {pending ? "Saving…" : "Record assumption"}
          </Button>
        </div>
      </form>
    </div>
  );
}
