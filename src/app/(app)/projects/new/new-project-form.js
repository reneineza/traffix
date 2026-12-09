"use client";

import { useActionState, useState } from "react";
import { Check, CircleAlert, Minus } from "lucide-react";

import { createOrganisationAction, createProjectAction } from "../actions.js";
import { cn } from "@/lib/utils.js";
import {
  Alert,
  Button,
  FieldMessage,
  Input,
  Label,
  Panel,
  PanelBody,
  PanelHeader,
  PanelTitle,
  Select,
  Textarea,
} from "@/components/ui/index.js";

const STUDY_TYPES = [
  { value: "transit_corridor_study", label: "Transit corridor study" },
  { value: "passenger_demand_study", label: "Passenger demand study" },
  { value: "traffic_volume_study", label: "Traffic volume study" },
  { value: "origin_destination_study", label: "Origin-destination study" },
  { value: "speed_delay_study", label: "Speed and delay study" },
  { value: "accessibility_study", label: "Accessibility study" },
  { value: "intersection_study", label: "Intersection study" },
  { value: "road_inventory_study", label: "Road inventory study" },
  { value: "multimodal_study", label: "Multimodal study" },
  { value: "other", label: "Other" },
];

export function NewProjectForm({ organisations, templates }) {
  const [state, formAction, pending] = useActionState(createProjectAction, {});
  const [selectedKey, setSelectedKey] = useState(templates[0]?.key ?? "blank");
  const [orgs, setOrgs] = useState(organisations);

  const template = templates.find((t) => t.key === selectedKey) ?? null;

  // No organisation to create a project in: that must be resolved first.
  if (orgs.length === 0) {
    return (
      <CreateOrganisationFirst
        onCreated={(org) => setOrgs([{ id: org.orgId, name: org.name, orgRole: "org_admin" }])}
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* Template choice */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Start from</PanelTitle>
        </PanelHeader>
        <PanelBody className="space-y-2.5">
          {templates.map((t) => (
            <label
              key={t.key}
              className={cn(
                "flex cursor-pointer gap-3 rounded-panel border px-3.5 py-3 transition-colors",
                selectedKey === t.key
                  ? "border-engineering-400 bg-engineering-50/50 ring-1 ring-engineering-200"
                  : "border-border-subtle hover:border-border-strong hover:bg-surface-sunken"
              )}
            >
              <input
                type="radio"
                name="templateChoice"
                value={t.key}
                checked={selectedKey === t.key}
                onChange={() => setSelectedKey(t.key)}
                className="mt-1 size-4 shrink-0 accent-engineering-600"
              />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline gap-2">
                  <span className="text-data-sm font-semibold text-navy-900">{t.label}</span>
                  <span className="text-data-xs text-ink-500">{t.category}</span>
                </span>
                <span className="mt-1 block text-data-sm leading-relaxed text-ink-600">
                  {t.summary}
                </span>
              </span>
            </label>
          ))}
        </PanelBody>
      </Panel>

      {/* What the template does and does not create. Stated plainly so the
          manager is never surprised by what is missing. */}
      {template && (template.creates.length > 0 || template.excludes.length > 0) ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>What this template sets up</PanelTitle>
          </PanelHeader>
          <PanelBody className="grid gap-5 sm:grid-cols-2">
            {template.creates.length > 0 ? (
              <div>
                <h3 className="mb-2 text-data-xs font-semibold uppercase tracking-wide text-moss-700">
                  Creates
                </h3>
                <ul className="space-y-1.5">
                  {template.creates.map((item) => (
                    <li key={item} className="flex gap-2 text-data-sm text-ink-700">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-moss-500" aria-hidden />
                      <span className="leading-relaxed">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {template.excludes.length > 0 ? (
              <div>
                <h3 className="mb-2 text-data-xs font-semibold uppercase tracking-wide text-ink-600">
                  Does not include
                </h3>
                <ul className="space-y-1.5">
                  {template.excludes.map((item) => (
                    <li key={item} className="flex gap-2 text-data-sm text-ink-600">
                      <Minus className="mt-0.5 size-3.5 shrink-0 text-ink-400" aria-hidden />
                      <span className="leading-relaxed">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </PanelBody>
        </Panel>
      ) : null}

      {/* Project details */}
      <form action={formAction} noValidate>
        <input type="hidden" name="templateKey" value={selectedKey} />

        <Panel>
          <PanelHeader>
            <PanelTitle>Project details</PanelTitle>
          </PanelHeader>
          <PanelBody className="space-y-4">
            {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}

            <div>
              <Label htmlFor="orgId" required>
                Organisation
              </Label>
              <Select
                id="orgId"
                name="orgId"
                required
                className="mt-1.5"
                defaultValue={orgs[0]?.id}
                invalid={Boolean(state?.fieldErrors?.orgId)}
              >
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </Select>
              <FieldMessage>{state?.fieldErrors?.orgId}</FieldMessage>
            </div>

            <div>
              <Label htmlFor="name" required>
                Project name
              </Label>
              <Input
                id="name"
                name="name"
                // Keyed on the template so switching template refreshes the
                // suggested name rather than keeping a stale one.
                key={`name-${selectedKey}`}
                defaultValue={template?.suggestedName ?? ""}
                required
                className="mt-1.5"
                invalid={Boolean(state?.fieldErrors?.name)}
              />
              <FieldMessage>{state?.fieldErrors?.name}</FieldMessage>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label
                  htmlFor="code"
                  hint="A short reference, unique within the organisation."
                >
                  Project code
                </Label>
                <Input
                  id="code"
                  name="code"
                  key={`code-${selectedKey}`}
                  defaultValue={template?.suggestedCode ?? ""}
                  className="mt-1.5 font-mono"
                  invalid={Boolean(state?.fieldErrors?.code)}
                />
                <FieldMessage>{state?.fieldErrors?.code}</FieldMessage>
              </div>

              <div>
                <Label htmlFor="studyType" required>
                  Study type
                </Label>
                <Select
                  id="studyType"
                  name="studyType"
                  key={`type-${selectedKey}`}
                  defaultValue={template?.studyType ?? "other"}
                  required
                  className="mt-1.5"
                >
                  {STUDY_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="clientName">Client or institution</Label>
                <Input
                  id="clientName"
                  name="clientName"
                  key={`client-${selectedKey}`}
                  defaultValue={template?.suggestedClient ?? ""}
                  className="mt-1.5"
                />
              </div>
              <div>
                <Label htmlFor="studyAreaName">Study area</Label>
                <Input
                  id="studyAreaName"
                  name="studyAreaName"
                  key={`area-${selectedKey}`}
                  defaultValue={template?.suggestedStudyArea ?? ""}
                  className="mt-1.5"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="startDate">Start date</Label>
                <Input id="startDate" name="startDate" type="date" className="mt-1.5" />
              </div>
              <div>
                <Label htmlFor="endDate">End date</Label>
                <Input
                  id="endDate"
                  name="endDate"
                  type="date"
                  className="mt-1.5"
                  invalid={Boolean(state?.fieldErrors?.endDate)}
                />
                <FieldMessage>{state?.fieldErrors?.endDate}</FieldMessage>
              </div>
            </div>

            <div>
              <Label
                htmlFor="description"
                hint={
                  template?.key === "blank"
                    ? undefined
                    : "The template supplies a description and objectives. Leave this blank to use them."
                }
              >
                Description
              </Label>
              <Textarea id="description" name="description" rows={4} className="mt-1.5" />
            </div>
          </PanelBody>
        </Panel>

        <div className="mt-5 flex items-center gap-3">
          <Button type="submit" variant="primary" size="lg" disabled={pending}>
            {pending ? "Creating project…" : "Create project"}
          </Button>
          <p className="text-data-xs text-ink-500">
            You will be added as the project manager.
          </p>
        </div>
      </form>
    </div>
  );
}

/**
 * Shown when the user administers no organisation.
 *
 * A project must belong to an organisation, so rather than failing with a
 * validation error on an empty select, this collects the organisation first.
 */
function CreateOrganisationFirst({ onCreated }) {
  const [state, formAction, pending] = useActionState(createOrganisationAction, {});
  const [name, setName] = useState("");

  if (state?.success) {
    // The action succeeded; hand the new organisation up so the project form
    // can render with it selected.
    onCreated?.({ orgId: state.orgId, name });
  }

  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>Create your organisation first</PanelTitle>
      </PanelHeader>
      <PanelBody>
        <Alert tone="info" className="mb-4">
          Every project belongs to an organisation — a university department, a
          consultancy, an operator or a public body. Create yours to continue;
          you will be its administrator.
        </Alert>

        <form action={formAction} noValidate className="space-y-4">
          {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}

          <div>
            <Label htmlFor="orgName" required>
              Organisation name
            </Label>
            <Input
              id="orgName"
              name="name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1.5"
              invalid={Boolean(state?.fieldErrors?.name)}
            />
            <FieldMessage>{state?.fieldErrors?.name}</FieldMessage>
          </div>

          <div>
            <Label htmlFor="orgType">Type</Label>
            <Select id="orgType" name="orgType" className="mt-1.5" defaultValue="university">
              <option value="university">University or research institution</option>
              <option value="consultancy">Engineering consultancy</option>
              <option value="operator">Public transport operator</option>
              <option value="government">Government or public body</option>
              <option value="other">Other</option>
            </Select>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="country">Country</Label>
              <Input id="country" name="country" className="mt-1.5" defaultValue="Rwanda" />
            </div>
            <div>
              <Label htmlFor="city">City</Label>
              <Input id="city" name="city" className="mt-1.5" />
            </div>
          </div>

          <Button type="submit" variant="primary" size="lg" disabled={pending}>
            {pending ? "Creating…" : "Create organisation"}
          </Button>
        </form>
      </PanelBody>
    </Panel>
  );
}
