"use client";

import { useActionState, useState } from "react";
import { Plus, Users } from "lucide-react";

import { CHART_SERIES } from "@/lib/utils.js";
import {
  createGroupAction,
  setGroupMembershipAction,
  updateGroupAction,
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
  Progress,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Textarea,
} from "@/components/ui/index.js";

export function GroupsManager({ projectId, groups, members }) {
  const [createState, createAction, creating] = useActionState(createGroupAction, {});
  const [membershipState, membershipAction] = useActionState(setGroupMembershipAction, {});
  const [editing, setEditing] = useState(null);

  const assignedUserIds = new Set();
  for (const g of groups) for (const m of g.members) assignedUserIds.add(m.userId);
  const unassigned = members.filter((m) => !assignedUserIds.has(m.userId));

  const totalPlanned = groups.reduce((a, g) => a + (g.plannedSize ?? 0), 0);
  const totalActual = groups.reduce((a, g) => a + g.memberCount, 0);
  const totalPending = groups.reduce((a, g) => a + g.pendingInvitations, 0);

  return (
    <div className="space-y-5">
      {membershipState?.success ? (
        <Alert tone="success">{membershipState.message}</Alert>
      ) : null}

      {/* Staffing summary */}
      {groups.length > 0 && totalPlanned > 0 ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Staffing</PanelTitle>
            <PanelDescription>
              {totalActual} of {totalPlanned} planned places filled
              {totalPending > 0 ? `, with ${totalPending} invitation${totalPending === 1 ? "" : "s"} outstanding` : ""}.
            </PanelDescription>
          </PanelHeader>
          <PanelBody>
            <Progress
              value={totalActual + totalPending}
              max={totalPlanned}
              label="Places filled or invited"
              tone={totalActual + totalPending >= totalPlanned ? "success" : "warning"}
            />
          </PanelBody>
        </Panel>
      ) : null}

      {/* Unassigned members */}
      {unassigned.length > 0 ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Not yet in a group</PanelTitle>
            <PanelDescription>
              {unassigned.length} project member
              {unassigned.length === 1 ? " is" : "s are"} not assigned to a
              survey group, so they will not receive fieldwork tasks.
            </PanelDescription>
          </PanelHeader>
          <Table>
            <THead>
              <TR>
                <TH>Name</TH>
                <TH>Email</TH>
                <TH>Role</TH>
                <TH>Assign to group</TH>
              </TR>
            </THead>
            <TBody>
              {unassigned.map((m) => (
                <TR key={m.userId}>
                  <TD className="font-medium">{m.fullName ?? "—"}</TD>
                  <TD className="font-mono text-data-xs">{m.email}</TD>
                  <TD className="text-data-xs">{m.role}</TD>
                  <TD>
                    <form action={membershipAction}>
                      <input type="hidden" name="projectId" value={projectId} />
                      <input type="hidden" name="userId" value={m.userId} />
                      <Select
                        name="groupId"
                        defaultValue=""
                        onChange={(e) => e.target.form.requestSubmit()}
                        className="h-8 w-auto text-data-sm"
                        aria-label={`Group for ${m.fullName ?? m.email}`}
                      >
                        <option value="">Choose a group…</option>
                        {groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                            {g.plannedSize !== null
                              ? ` (${g.memberCount}/${g.plannedSize})`
                              : ""}
                          </option>
                        ))}
                      </Select>
                    </form>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Panel>
      ) : null}

      {/* Groups */}
      {groups.map((group) => (
        <Panel key={group.id}>
          <PanelHeader
            actions={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setEditing(editing === group.id ? null : group.id)}
              >
                {editing === group.id ? "Close" : "Edit"}
              </Button>
            }
          >
            <div className="flex flex-wrap items-center gap-2">
              {group.colour ? (
                <span
                  aria-hidden
                  className="inline-block size-3 shrink-0 rounded-full"
                  style={{ backgroundColor: group.colour }}
                />
              ) : null}
              <PanelTitle>{group.name}</PanelTitle>
              {group.label ? (
                <span className="text-data-sm text-ink-600">{group.label}</span>
              ) : null}
              {group.plannedSize !== null ? (
                <Badge
                  tone={
                    group.memberCount >= group.plannedSize
                      ? "success"
                      : group.memberCount + group.pendingInvitations >= group.plannedSize
                        ? "info"
                        : "warning"
                  }
                >
                  {group.memberCount}/{group.plannedSize}
                  {group.pendingInvitations > 0
                    ? ` +${group.pendingInvitations} invited`
                    : ""}
                </Badge>
              ) : null}
            </div>
            {group.routes.length > 0 ? (
              <PanelDescription>
                Surveys route
                {group.routes.length === 1 ? "" : "s"}{" "}
                {group.routes.map((r) => r.route_number).join(", ")}
              </PanelDescription>
            ) : (
              <PanelDescription>
                No route assigned. Create a survey assignment to pair this team
                with a route.
              </PanelDescription>
            )}
          </PanelHeader>

          {group.members.length === 0 ? (
            <PanelBody>
              <p className="flex items-center gap-2 text-data-sm text-ink-500">
                <Users className="size-4 shrink-0" aria-hidden />
                No members yet.
                {group.pendingInvitations > 0
                  ? ` ${group.pendingInvitations} invitation${group.pendingInvitations === 1 ? " is" : "s are"} outstanding.`
                  : " Invite people and assign them here."}
              </p>
            </PanelBody>
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Name</TH>
                  <TH>Email</TH>
                  <TH>Reference</TH>
                  <TH>Move to</TH>
                </TR>
              </THead>
              <TBody>
                {group.members.map((m) => (
                  <TR key={m.userId}>
                    <TD className="font-medium">{m.fullName ?? "—"}</TD>
                    <TD className="font-mono text-data-xs">{m.email ?? "—"}</TD>
                    <TD className="font-mono text-data-xs text-ink-500">
                      {m.externalRef ?? "—"}
                    </TD>
                    <TD>
                      <form action={membershipAction}>
                        <input type="hidden" name="projectId" value={projectId} />
                        <input type="hidden" name="userId" value={m.userId} />
                        <Select
                          name="groupId"
                          defaultValue={group.id}
                          onChange={(e) => e.target.form.requestSubmit()}
                          className="h-8 w-auto text-data-sm"
                          aria-label={`Move ${m.fullName ?? m.email}`}
                        >
                          <option value="">Remove from group</option>
                          {groups.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}
                            </option>
                          ))}
                        </Select>
                      </form>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}

          {editing === group.id ? (
            <EditGroupForm projectId={projectId} group={group} />
          ) : null}
        </Panel>
      ))}

      {/* Create */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Add a group</PanelTitle>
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

          <form action={createAction} className="grid gap-3 sm:grid-cols-4">
            <input type="hidden" name="projectId" value={projectId} />

            <div>
              <Label htmlFor="g-name" required>
                Short name
              </Label>
              <Input
                id="g-name"
                name="name"
                required
                className="mt-1.5"
                placeholder="G6"
                invalid={Boolean(createState?.fieldErrors?.name)}
              />
              <FieldMessage>{createState?.fieldErrors?.name}</FieldMessage>
            </div>

            <div className="sm:col-span-2">
              <Label htmlFor="g-label">Full label</Label>
              <Input
                id="g-label"
                name="label"
                className="mt-1.5"
                placeholder="Group 6 — Route 305"
              />
            </div>

            <div>
              <Label htmlFor="g-size" hint="From the study plan.">
                Planned size
              </Label>
              <Input
                id="g-size"
                name="plannedSize"
                type="number"
                min={1}
                className="mt-1.5"
              />
            </div>

            <div className="sm:col-span-4">
              <Label htmlFor="g-colour">Colour</Label>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {CHART_SERIES.map((colour, i) => (
                  <label key={colour} className="cursor-pointer">
                    <input
                      type="radio"
                      name="colour"
                      value={colour}
                      defaultChecked={i === 0}
                      className="peer sr-only"
                    />
                    <span
                      className="block size-8 rounded-control border-2 border-transparent peer-checked:border-navy-900"
                      style={{ backgroundColor: colour }}
                      aria-label={`Colour ${i + 1}`}
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="sm:col-span-4">
              <Button type="submit" variant="primary" disabled={creating}>
                <Plus className="size-4" aria-hidden />
                {creating ? "Creating…" : "Create group"}
              </Button>
            </div>
          </form>
        </PanelBody>
      </Panel>
    </div>
  );
}

function EditGroupForm({ projectId, group }) {
  const [state, formAction, pending] = useActionState(updateGroupAction, {});

  return (
    <PanelFooter className="block">
      {state?.success ? (
        <Alert tone="success" className="mb-3">
          {state.message}
        </Alert>
      ) : null}

      <form action={formAction} className="grid w-full gap-3 sm:grid-cols-4">
        <input type="hidden" name="projectId" value={projectId} />
        <input type="hidden" name="groupId" value={group.id} />

        <div className="sm:col-span-2">
          <Label htmlFor={`e-label-${group.id}`}>Label</Label>
          <Input
            id={`e-label-${group.id}`}
            name="label"
            defaultValue={group.label ?? ""}
            className="mt-1.5"
          />
        </div>

        <div>
          <Label htmlFor={`e-size-${group.id}`}>Planned size</Label>
          <Input
            id={`e-size-${group.id}`}
            name="plannedSize"
            type="number"
            min={0}
            defaultValue={group.plannedSize ?? ""}
            className="mt-1.5"
          />
        </div>

        <div>
          <Label htmlFor={`e-colour-${group.id}`}>Colour</Label>
          <Select
            id={`e-colour-${group.id}`}
            name="colour"
            defaultValue={group.colour ?? CHART_SERIES[0]}
            className="mt-1.5"
          >
            {CHART_SERIES.map((c, i) => (
              <option key={c} value={c}>
                Colour {i + 1}
              </option>
            ))}
          </Select>
        </div>

        <div className="sm:col-span-4">
          <Label htmlFor={`e-desc-${group.id}`}>Description</Label>
          <Textarea
            id={`e-desc-${group.id}`}
            name="description"
            rows={2}
            defaultValue={group.description ?? ""}
            className="mt-1.5"
          />
        </div>

        <div className="sm:col-span-4">
          <Button type="submit" variant="primary" size="sm" disabled={pending}>
            {pending ? "Saving…" : "Save group"}
          </Button>
        </div>
      </form>
    </PanelFooter>
  );
}
