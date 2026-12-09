"use client";

import { useActionState } from "react";
import { createRouteAction } from "../../actions.js";
import {
  Alert,
  Button,
  FieldMessage,
  Input,
  Label,
  Panel,
  PanelBody,
  PanelFooter,
  PanelHeader,
  PanelTitle,
  Select,
  Textarea,
} from "@/components/ui/index.js";

export function NewRouteForm({ projectId }) {
  const [state, formAction, pending] = useActionState(createRouteAction, {});

  return (
    <form action={formAction}>
      <input type="hidden" name="projectId" value={projectId} />

      <Panel>
        <PanelHeader>
          <PanelTitle>Route details</PanelTitle>
        </PanelHeader>
        <PanelBody className="grid gap-4 sm:grid-cols-2">
          {state?.error ? (
            <Alert tone="danger" className="sm:col-span-2">
              {state.error}
            </Alert>
          ) : null}

          <div>
            <Label htmlFor="routeNumber" required>
              Route number
            </Label>
            <Input
              id="routeNumber"
              name="routeNumber"
              required
              className="mt-1.5 font-mono"
              placeholder="102"
              invalid={Boolean(state?.fieldErrors?.routeNumber)}
            />
            <FieldMessage>{state?.fieldErrors?.routeNumber}</FieldMessage>
          </div>

          <div>
            <Label htmlFor="direction">Direction of operation</Label>
            <Select
              id="direction"
              name="direction"
              className="mt-1.5"
              defaultValue="bidirectional"
            >
              <option value="bidirectional">Both directions</option>
              <option value="outbound">Outbound only</option>
              <option value="inbound">Inbound only</option>
              <option value="loop">Loop</option>
            </Select>
          </div>

          <div className="sm:col-span-2">
            <Label htmlFor="name" required>
              Route name
            </Label>
            <Input
              id="name"
              name="name"
              required
              className="mt-1.5"
              placeholder="Kabuga – Nyabugogo"
              invalid={Boolean(state?.fieldErrors?.name)}
            />
            <FieldMessage>{state?.fieldErrors?.name}</FieldMessage>
          </div>

          <div>
            <Label htmlFor="originName">Origin</Label>
            <Input id="originName" name="originName" className="mt-1.5" />
          </div>

          <div>
            <Label htmlFor="destinationName">Destination</Label>
            <Input id="destinationName" name="destinationName" className="mt-1.5" />
          </div>

          <div>
            <Label htmlFor="operatorName">Operator</Label>
            <Input id="operatorName" name="operatorName" className="mt-1.5" />
          </div>

          <div>
            <Label
              htmlFor="vehicleCapacity"
              hint="Seated plus standing. Leave blank if not yet observed — load factors are withheld rather than estimated."
            >
              Vehicle capacity
            </Label>
            <Input
              id="vehicleCapacity"
              name="vehicleCapacity"
              type="number"
              min={1}
              className="mt-1.5"
            />
          </div>

          <div>
            <Label
              htmlFor="headwayMinutes"
              hint="Leave blank unless observed or supplied by the operator."
            >
              Headway (minutes)
            </Label>
            <Input
              id="headwayMinutes"
              name="headwayMinutes"
              type="number"
              step="0.5"
              min="0.5"
              className="mt-1.5"
            />
          </div>

          <div className="sm:col-span-2">
            <Label htmlFor="description">Description</Label>
            <Textarea id="description" name="description" rows={3} className="mt-1.5" />
          </div>
        </PanelBody>

        <PanelFooter>
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? "Creating…" : "Create route"}
          </Button>
          <p className="text-data-xs text-ink-500">
            A baseline alignment is created with the route. Import or draw its
            geometry next.
          </p>
        </PanelFooter>
      </Panel>
    </form>
  );
}
