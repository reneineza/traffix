"use client";

import { useActionState } from "react";
import { setSurveyPeriodsAction } from "./actions.js";
import {
  Alert,
  Button,
  Input,
  Label,
  Panel,
  PanelBody,
  PanelDescription,
  PanelFooter,
  PanelHeader,
  PanelTitle,
} from "@/components/ui/index.js";

const PERIODS = [
  { key: "am_peak", label: "AM peak" },
  { key: "midday", label: "Midday / inter-peak" },
  { key: "pm_peak", label: "PM peak" },
  { key: "off_peak", label: "Off-peak" },
  { key: "evening", label: "Evening" },
];

/**
 * Survey period definitions.
 *
 * Traffix holds no default clock times for AM peak or PM peak. They vary by
 * corridor and by study, and a report that cites "AM peak demand" is
 * uninterpretable without saying what that covered. Rather than assume a
 * plausible window, the platform asks.
 */
export function SurveyPeriodsForm({ projectId, periods, configured, note }) {
  const [state, formAction, pending] = useActionState(setSurveyPeriodsAction, {});

  return (
    <Panel className={configured ? undefined : "border-amber-200"}>
      <PanelHeader className={configured ? undefined : "border-amber-200 bg-amber-50"}>
        <PanelTitle className={configured ? undefined : "text-amber-900"}>
          Survey period definitions
        </PanelTitle>
        <PanelDescription className={configured ? undefined : "text-amber-800"}>
          {configured
            ? "The clock times each survey period covers. These are cited in generated reports."
            : (note ??
              "The clock times covered by each survey period have not been set. Observations can still be collected, but a report cannot state what AM peak or PM peak meant for this study.")}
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

        <form action={formAction} className="space-y-3">
          <input type="hidden" name="projectId" value={projectId} />

          {PERIODS.map((p) => (
            <div key={p.key} className="grid items-end gap-3 sm:grid-cols-[1fr_auto_auto]">
              <Label htmlFor={`${p.key}_from`}>{p.label}</Label>
              <div>
                <span className="mb-1 block text-data-xs text-ink-500">From</span>
                <Input
                  id={`${p.key}_from`}
                  name={`${p.key}_from`}
                  type="time"
                  defaultValue={periods?.[p.key]?.from ?? ""}
                  className="w-32"
                />
              </div>
              <div>
                <span className="mb-1 block text-data-xs text-ink-500">To</span>
                <Input
                  name={`${p.key}_to`}
                  type="time"
                  defaultValue={periods?.[p.key]?.to ?? ""}
                  className="w-32"
                />
              </div>
            </div>
          ))}

          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? "Saving…" : "Save survey periods"}
          </Button>
        </form>
      </PanelBody>

      <PanelFooter>
        <p className="text-data-xs leading-relaxed text-ink-500">
          Leave a period blank if the study does not use it. An observation is
          attributed to a period by the fieldwork task it was collected under,
          not by its timestamp — these definitions document what each period
          meant.
        </p>
      </PanelFooter>
    </Panel>
  );
}
