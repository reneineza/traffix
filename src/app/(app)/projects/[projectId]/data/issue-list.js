"use client";

import { useActionState, useState } from "react";
import { formatRelative, humaniseEnum } from "@/lib/utils.js";
import { resolveIssueAction } from "./actions.js";
import {
  Alert,
  Button,
  FieldMessage,
  Input,
  Panel,
  PanelBody,
  PanelDescription,
  PanelHeader,
  PanelTitle,
  StatusBadge,
} from "@/components/ui/index.js";

/**
 * Open data quality issues.
 *
 * An issue can be resolved (the underlying problem has been dealt with) or
 * dismissed (considered and judged not to be a problem). Dismissal demands a
 * reason, so a later reader can tell the difference between a judgement and an
 * oversight.
 */
export function IssueList({ projectId, issues, canResolve, className }) {
  const [state, formAction, pending] = useActionState(resolveIssueAction, {});
  const [expanded, setExpanded] = useState(null);

  if (issues.length === 0) return null;

  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity !== "error");

  return (
    <Panel className={className}>
      <PanelHeader>
        <PanelTitle>Issues to resolve</PanelTitle>
        <PanelDescription>
          {errors.length > 0
            ? `${errors.length} error${errors.length === 1 ? "" : "s"} keeping records out of the analysis, and ${warnings.length} warning${warnings.length === 1 ? "" : "s"} to confirm.`
            : `${warnings.length} warning${warnings.length === 1 ? "" : "s"} to confirm. These do not block analysis.`}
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

      <ul className="divide-y divide-border-subtle">
        {[...errors, ...warnings].slice(0, 40).map((issue) => {
          const obs = issue.survey_observations;
          const open = expanded === issue.id;

          return (
            <li key={issue.id} className="px-4 py-3">
              <div className="flex items-start gap-3">
                <StatusBadge status={issue.severity} className="mt-0.5 shrink-0" />

                <div className="min-w-0 flex-1">
                  <p className="text-data-sm leading-relaxed text-navy-900">
                    {issue.message}
                  </p>

                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-data-xs text-ink-500">
                    <span className="font-mono">{issue.rule_code}</span>
                    {obs?.survey_type ? (
                      <span>{humaniseEnum(obs.survey_type)}</span>
                    ) : null}
                    {obs?.routes?.route_number ? (
                      <span>Route {obs.routes.route_number}</span>
                    ) : null}
                    {obs?.stops?.name ? <span>{obs.stops.name}</span> : null}
                    {obs?.profiles?.full_name ? (
                      <span>by {obs.profiles.full_name}</span>
                    ) : null}
                    <span>{formatRelative(issue.raised_at)}</span>
                  </div>

                  {canResolve ? (
                    open ? (
                      <form action={formAction} className="mt-2.5 space-y-2">
                        <input type="hidden" name="projectId" value={projectId} />
                        <input type="hidden" name="issueId" value={issue.id} />

                        <Input
                          name="resolutionNote"
                          placeholder="What was done about this, or why is it not a problem?"
                          className="h-8 text-data-sm"
                          invalid={Boolean(state?.fieldErrors?.resolutionNote)}
                        />
                        <FieldMessage>{state?.fieldErrors?.resolutionNote}</FieldMessage>

                        <div className="flex gap-2">
                          <Button
                            type="submit"
                            name="resolution"
                            value="resolved"
                            variant="success"
                            size="sm"
                            disabled={pending}
                          >
                            Resolved
                          </Button>
                          <Button
                            type="submit"
                            name="resolution"
                            value="dismissed"
                            variant="secondary"
                            size="sm"
                            disabled={pending}
                          >
                            Dismiss
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setExpanded(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setExpanded(issue.id)}
                        className="mt-1.5 text-data-xs font-medium text-engineering-600 underline underline-offset-2"
                      >
                        Resolve or dismiss
                      </button>
                    )
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {issues.length > 40 ? (
        <PanelBody>
          <p className="text-data-xs text-ink-500">
            Showing the first 40 of {issues.length} open issues.
          </p>
        </PanelBody>
      ) : null}
    </Panel>
  );
}
