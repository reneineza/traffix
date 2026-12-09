"use client";

import { useActionState } from "react";
import { updateProjectAction } from "../../actions.js";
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

const STATUSES = [
  "planning",
  "active",
  "fieldwork",
  "analysis",
  "reporting",
  "completed",
];

export function ProjectSettingsForm({ projectId, project }) {
  const [state, formAction, pending] = useActionState(updateProjectAction, {});

  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>Project details</PanelTitle>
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

        <form action={formAction} className="grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="projectId" value={projectId} />

          <div className="sm:col-span-2">
            <Label htmlFor="name" required>
              Project name
            </Label>
            <Input
              id="name"
              name="name"
              defaultValue={project.name}
              required
              className="mt-1.5"
              invalid={Boolean(state?.fieldErrors?.name)}
            />
            <FieldMessage>{state?.fieldErrors?.name}</FieldMessage>
          </div>

          <div>
            <Label htmlFor="code">Project code</Label>
            <Input
              id="code"
              name="code"
              defaultValue={project.code ?? ""}
              className="mt-1.5 font-mono"
            />
          </div>

          <div>
            <Label htmlFor="status">Status</Label>
            <Select
              id="status"
              name="status"
              defaultValue={project.status}
              className="mt-1.5"
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.replace(/^./, (c) => c.toUpperCase())}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <Label htmlFor="clientName">Client or institution</Label>
            <Input
              id="clientName"
              name="clientName"
              defaultValue={project.client_name ?? ""}
              className="mt-1.5"
            />
          </div>

          <div>
            <Label htmlFor="studyAreaName">Study area</Label>
            <Input
              id="studyAreaName"
              name="studyAreaName"
              defaultValue={project.study_area_name ?? ""}
              className="mt-1.5"
            />
          </div>

          <div>
            <Label htmlFor="startDate">Start date</Label>
            <Input
              id="startDate"
              name="startDate"
              type="date"
              defaultValue={project.start_date ?? ""}
              className="mt-1.5"
            />
          </div>

          <div>
            <Label htmlFor="endDate">End date</Label>
            <Input
              id="endDate"
              name="endDate"
              type="date"
              defaultValue={project.end_date ?? ""}
              className="mt-1.5"
            />
          </div>

          <div className="sm:col-span-2">
            <Label htmlFor="description">Description</Label>
            <Textarea
              id="description"
              name="description"
              rows={4}
              defaultValue={project.description ?? ""}
              className="mt-1.5"
            />
          </div>

          <div className="sm:col-span-2">
            <Label htmlFor="objectives" hint="One objective per line.">
              Study objectives
            </Label>
            <Textarea
              id="objectives"
              name="objectives"
              rows={6}
              defaultValue={(project.objectives ?? []).join("\n")}
              className="mt-1.5"
            />
          </div>

          <div className="sm:col-span-2">
            <Button type="submit" variant="primary" disabled={pending}>
              {pending ? "Saving…" : "Save project"}
            </Button>
          </div>
        </form>
      </PanelBody>
    </Panel>
  );
}
