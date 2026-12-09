"use client";

import { useActionState } from "react";
import { humaniseEnum } from "@/lib/utils.js";
import { createAssignmentAction } from "./actions.js";
import {
  Alert,
  Button,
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

const PERIODS = ["am_peak", "midday", "pm_peak", "off_peak", "evening", "full_day"];
const DIRECTIONS = ["outbound", "inbound"];

export function AssignmentForm({
  projectId,
  instruments,
  unpublishedCount,
  groups,
  routes,
}) {
  const [state, formAction, pending] = useActionState(createAssignmentAction, {});

  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>Assign a survey</PanelTitle>
        <PanelDescription>
          Creating an assignment generates one fieldwork task for each member of
          the group, so progress is attributable to a person rather than pooled
          across a team.
        </PanelDescription>
      </PanelHeader>

      <PanelBody>
        {state?.error ? (
          <Alert tone="danger" className="mb-4">
            {state.error}
          </Alert>
        ) : null}
        {state?.success ? (
          <Alert tone="success" className="mb-4">
            {state.message}
          </Alert>
        ) : null}

        {instruments.length === 0 ? (
          <Alert tone="warning">
            No published survey instruments. Surveyors can only open a published
            instrument, so publish one before assigning work.
            {unpublishedCount > 0
              ? ` ${unpublishedCount} instrument${unpublishedCount === 1 ? " is" : "s are"} still in draft.`
              : ""}
          </Alert>
        ) : groups.length === 0 ? (
          <Alert tone="warning">
            No survey groups exist. Create the field teams first — a survey is
            assigned to a group, not to the project as a whole.
          </Alert>
        ) : (
          <form action={formAction} className="grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="projectId" value={projectId} />

            <div>
              <Label htmlFor="a-instrument" required>
                Survey instrument
              </Label>
              <Select id="a-instrument" name="instrumentId" required className="mt-1.5">
                {instruments.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.title}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label htmlFor="a-group" required>
                Group
              </Label>
              <Select id="a-group" name="groupId" required className="mt-1.5">
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                    {g.label ? ` — ${g.label}` : ""} ({g.memberCount} member
                    {g.memberCount === 1 ? "" : "s"})
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label htmlFor="a-route">Route</Label>
              <Select id="a-route" name="routeId" className="mt-1.5" defaultValue="">
                <option value="">Any route</option>
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.route_number} — {r.name}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label htmlFor="a-direction">Direction</Label>
              <Select id="a-direction" name="direction" className="mt-1.5" defaultValue="">
                <option value="">Both directions</option>
                {DIRECTIONS.map((d) => (
                  <option key={d} value={d}>
                    {humaniseEnum(d)}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label
                htmlFor="a-period"
                hint="Set the clock times for each period in project settings so observations are attributed correctly."
              >
                Survey period
              </Label>
              <Select id="a-period" name="period" className="mt-1.5" defaultValue="">
                <option value="">Any period</option>
                {PERIODS.map((p) => (
                  <option key={p} value={p}>
                    {humaniseEnum(p)}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label htmlFor="a-date">Scheduled date</Label>
              <Input id="a-date" name="scheduledDate" type="date" className="mt-1.5" />
            </div>

            <div>
              <Label
                htmlFor="a-target"
                hint="Divided across the group. Leave blank if there is no fixed target — progress is then shown as unmeasured rather than complete."
              >
                Target observations
              </Label>
              <Input
                id="a-target"
                name="targetCount"
                type="number"
                min={1}
                className="mt-1.5"
              />
            </div>

            <div className="sm:col-span-2">
              <Label htmlFor="a-instructions">Instructions for this assignment</Label>
              <Textarea
                id="a-instructions"
                name="instructions"
                rows={3}
                className="mt-1.5"
                placeholder="Anything specific to this deployment that is not already in the instrument instructions."
              />
            </div>

            <div className="sm:col-span-2">
              <Button type="submit" variant="primary" disabled={pending}>
                {pending ? "Creating…" : "Create assignment and tasks"}
              </Button>
            </div>
          </form>
        )}
      </PanelBody>
    </Panel>
  );
}
