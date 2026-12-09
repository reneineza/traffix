"use client";

import { useActionState } from "react";
import { Mail, UserPlus, X } from "lucide-react";

import { PROJECT_ROLES, sortRoles } from "@/lib/auth/permissions.js";
import { formatDate, humaniseEnum } from "@/lib/utils.js";
import {
  cancelInvitationAction,
  inviteMembersAction,
  removeMemberAction,
  setGroupMembershipAction,
  setMemberRoleAction,
} from "../actions.js";
import {
  Alert,
  Badge,
  Button,
  FieldMessage,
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
  Textarea,
} from "@/components/ui/index.js";

export function MembersManager({
  projectId,
  members,
  groups,
  invitations,
  currentUserId,
}) {
  const [inviteState, inviteAction, inviting] = useActionState(inviteMembersAction, {});
  const [roleState, roleAction] = useActionState(setMemberRoleAction, {});
  const [groupState, groupAction] = useActionState(setGroupMembershipAction, {});

  // Which group each member is in, for the group selector on each row.
  const groupByUser = new Map();
  for (const g of groups) {
    for (const m of g.members) groupByUser.set(m.userId, g.id);
  }

  return (
    <div className="space-y-5">
      {/* Invite */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Invite people</PanelTitle>
          <PanelDescription>
            Paste a list of email addresses — separated by commas, spaces or new
            lines. People who already have a Traffix account are added
            immediately; the rest join automatically when they sign up with the
            same address.
          </PanelDescription>
        </PanelHeader>
        <PanelBody>
          {inviteState?.error ? (
            <Alert tone="danger" className="mb-4">
              {inviteState.error}
            </Alert>
          ) : null}
          {inviteState?.success ? (
            <Alert tone="success" className="mb-4">
              <p>{inviteState.message}</p>
              {inviteState.note ? <p className="mt-1.5">{inviteState.note}</p> : null}
              {inviteState.failures?.length > 0 ? (
                <ul className="mt-1.5 list-inside list-disc text-data-xs">
                  {inviteState.failures.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              ) : null}
            </Alert>
          ) : null}

          <form action={inviteAction} className="space-y-4">
            <input type="hidden" name="projectId" value={projectId} />

            <div>
              <Label htmlFor="emails" required>
                Email addresses
              </Label>
              <Textarea
                id="emails"
                name="emails"
                rows={5}
                required
                className="mt-1.5 font-mono text-data-sm"
                placeholder={"student1@stud.ur.ac.rw\nstudent2@stud.ur.ac.rw\nstudent3@stud.ur.ac.rw"}
                invalid={Boolean(inviteState?.fieldErrors?.emails)}
              />
              <FieldMessage>{inviteState?.fieldErrors?.emails}</FieldMessage>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="role" required>
                  Project role
                </Label>
                <Select id="role" name="role" className="mt-1.5" defaultValue="surveyor">
                  {sortRoles(Object.keys(PROJECT_ROLES)).map((r) => (
                    <option key={r} value={r}>
                      {PROJECT_ROLES[r].label}
                    </option>
                  ))}
                </Select>
                <p className="mt-1 text-data-xs leading-relaxed text-ink-500">
                  {PROJECT_ROLES.surveyor.description}
                </p>
              </div>

              <div>
                <Label htmlFor="groupId" hint="Optional. They can be moved later.">
                  Add to group
                </Label>
                <Select id="groupId" name="groupId" className="mt-1.5" defaultValue="">
                  <option value="">No group</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                      {g.label ? ` — ${g.label}` : ""} ({g.memberCount}
                      {g.plannedSize !== null ? `/${g.plannedSize}` : ""})
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <Button type="submit" variant="primary" disabled={inviting}>
              <UserPlus className="size-4" aria-hidden />
              {inviting ? "Inviting…" : "Invite"}
            </Button>
          </form>
        </PanelBody>
      </Panel>

      {/* Pending invitations */}
      {invitations.length > 0 ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Pending invitations</PanelTitle>
            <PanelDescription>
              These people have not created an account yet. They join
              automatically on sign-up with the matching email address.
            </PanelDescription>
          </PanelHeader>
          <Table>
            <THead>
              <TR>
                <TH>Email</TH>
                <TH>Role</TH>
                <TH>Group</TH>
                <TH>Expires</TH>
                <TH className="w-10" />
              </TR>
            </THead>
            <TBody>
              {invitations.map((inv) => (
                <TR key={inv.id}>
                  <TD className="font-mono text-data-xs">{inv.email}</TD>
                  <TD>
                    <Badge tone="neutral">
                      {PROJECT_ROLES[inv.role]?.label ?? inv.role}
                    </Badge>
                  </TD>
                  <TD className="text-data-xs">
                    {inv.survey_groups?.name ?? "—"}
                  </TD>
                  <TD className="text-data-xs text-ink-500">
                    {formatDate(inv.expires_at)}
                  </TD>
                  <TD>
                    <form action={cancelInvitationAction}>
                      <input type="hidden" name="projectId" value={projectId} />
                      <input type="hidden" name="invitationId" value={inv.id} />
                      <button
                        type="submit"
                        className="rounded-control p-1.5 text-ink-400 hover:bg-clay-50 hover:text-clay-600"
                        aria-label={`Cancel the invitation to ${inv.email}`}
                      >
                        <X className="size-3.5" aria-hidden />
                      </button>
                    </form>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <PanelFooter>
            <p className="flex items-center gap-1.5 text-data-xs text-ink-500">
              <Mail className="size-3.5 shrink-0" aria-hidden />
              Traffix does not send invitation emails. Tell the people you
              invited to sign up with the exact address shown here.
            </p>
          </PanelFooter>
        </Panel>
      ) : null}

      {/* Members */}
      <Panel>
        <PanelHeader>
          <PanelTitle>Project members</PanelTitle>
          <PanelDescription>
            {members.length} member{members.length === 1 ? "" : "s"}. Changing a
            group does not change which route that group surveys — route
            assignment is edited in Survey Management.
          </PanelDescription>
        </PanelHeader>

        {roleState?.error ? (
          <PanelBody>
            <Alert tone="danger">{roleState.error}</Alert>
          </PanelBody>
        ) : null}
        {groupState?.success ? (
          <PanelBody>
            <Alert tone="success">{groupState.message}</Alert>
          </PanelBody>
        ) : null}

        {members.length === 0 ? (
          <PanelBody>
            <p className="text-data-sm text-ink-500">
              No members yet. Invite people using the form above.
            </p>
          </PanelBody>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Name</TH>
                <TH>Email</TH>
                <TH>Role</TH>
                <TH>Group</TH>
                <TH className="w-10" />
              </TR>
            </THead>
            <TBody>
              {members.map((m) => (
                <TR key={m.userId}>
                  <TD>
                    <span className="font-medium text-navy-900">
                      {m.fullName ?? "—"}
                    </span>
                    {m.userId === currentUserId ? (
                      <Badge tone="info" className="ml-1.5">
                        you
                      </Badge>
                    ) : null}
                    {m.externalRef ? (
                      <p className="font-mono text-data-xs text-ink-500">
                        {m.externalRef}
                      </p>
                    ) : null}
                  </TD>

                  <TD className="font-mono text-data-xs">{m.email}</TD>

                  <TD>
                    <form action={roleAction}>
                      <input type="hidden" name="projectId" value={projectId} />
                      <input type="hidden" name="userId" value={m.userId} />
                      <Select
                        name="role"
                        defaultValue={m.role}
                        onChange={(e) => e.target.form.requestSubmit()}
                        className="h-8 w-auto text-data-sm"
                        aria-label={`Role for ${m.fullName ?? m.email}`}
                      >
                        {sortRoles(Object.keys(PROJECT_ROLES)).map((r) => (
                          <option key={r} value={r}>
                            {PROJECT_ROLES[r].label}
                          </option>
                        ))}
                      </Select>
                    </form>
                  </TD>

                  <TD>
                    <form action={groupAction}>
                      <input type="hidden" name="projectId" value={projectId} />
                      <input type="hidden" name="userId" value={m.userId} />
                      <Select
                        name="groupId"
                        defaultValue={groupByUser.get(m.userId) ?? ""}
                        onChange={(e) => e.target.form.requestSubmit()}
                        className="h-8 w-auto text-data-sm"
                        aria-label={`Group for ${m.fullName ?? m.email}`}
                      >
                        <option value="">No group</option>
                        {groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </Select>
                    </form>
                  </TD>

                  <TD>
                    {m.userId !== currentUserId ? (
                      <form action={removeMemberAction}>
                        <input type="hidden" name="projectId" value={projectId} />
                        <input type="hidden" name="userId" value={m.userId} />
                        <button
                          type="submit"
                          className="rounded-control p-1.5 text-ink-400 hover:bg-clay-50 hover:text-clay-600"
                          aria-label={`Remove ${m.fullName ?? m.email}`}
                          title="Remove from project. Their submitted observations are kept."
                        >
                          <X className="size-3.5" aria-hidden />
                        </button>
                      </form>
                    ) : null}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}

        <PanelFooter>
          <p className="text-data-xs leading-relaxed text-ink-500">
            Removing a member does not delete the observations they submitted.
            Field data remain attributed to them and stay in the analysis.
          </p>
        </PanelFooter>
      </Panel>
    </div>
  );
}
