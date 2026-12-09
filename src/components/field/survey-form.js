"use client";

/**
 * Field survey form.
 *
 * Renders a configurable instrument as a data-entry screen built for a phone
 * held in one hand, outdoors, possibly in bright sun and possibly in a moving
 * vehicle. Design consequences:
 *
 *   - Large touch targets (56px controls, 44px minimum for anything tappable).
 *   - Counter controls for passenger counts: tapping + beats typing a number
 *     while watching a door.
 *   - One question per block with generous spacing, so a mis-tap is unlikely.
 *   - Validation shown inline and immediately, never only on submit.
 *   - A warning never blocks submission. The surveyor records what they saw.
 *
 * SAVE SEMANTICS
 * --------------
 * Submitting writes to IndexedDB and returns. The upload is a separate
 * concern, handled by the sync queue. The surveyor is told their record is
 * SAVED, and separately whether it has UPLOADED — conflating the two would
 * either cause a panic when offline or a false sense of completion.
 */

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Minus, Plus, TriangleAlert } from "lucide-react";
import { v4 as uuidv4 } from "uuid";

import { cn } from "@/lib/utils.js";
import { APP_VERSION } from "@/lib/supabase/config.js";
import { enqueueObservation, getDeviceId } from "@/lib/offline/db.js";
import { syncPending } from "@/lib/offline/sync.js";
import { MAPPED_FIELDS, isQuestionVisible, orderQuestions } from "@/lib/survey/schema.js";
import { SEVERITY, validateObservation } from "@/lib/survey/validation.js";
import { useField } from "./offline-provider.js";

export function SurveyForm({
  task,
  instrument,
  questions = [],
  stops = [],
  zones = [],
  vehicleClasses = [],
  onSaved = null,
}) {
  const router = useRouter();
  const { refresh, online } = useField();

  const [answers, setAnswers] = useState({});
  const [payload, setPayload] = useState(() => initialPayload(task));
  const [touched, setTouched] = useState({});
  const [saving, setSaving] = useState(false);
  const [saveResult, setSaveResult] = useState(null);
  const [showAllErrors, setShowAllErrors] = useState(false);

  const ordered = useMemo(() => orderQuestions(questions), [questions]);

  const visibleQuestions = useMemo(
    () => ordered.filter((q) => isQuestionVisible(q, answers)),
    [ordered, answers]
  );

  /* --- Live validation ---------------------------------------------------- */
  const validation = useMemo(() => {
    return validateObservation(
      {
        clientUuid: "00000000-0000-4000-8000-000000000000", // placeholder for the live check
        instrumentId: instrument.id,
        surveyType: instrument.survey_type,
        observedAt: new Date().toISOString(),
        answers,
        payload,
      },
      visibleQuestions,
      {
        // A surveyor working a ride check records the first stop of their run,
        // which may not be stop 1 of the route.
        isFirstStopOfRun: payload.__isFirstStopOfRun ?? undefined,
        routeStopIds: stops.map((s) => s.id),
      }
    );
  }, [answers, payload, visibleQuestions, instrument, stops]);

  const findingsFor = useCallback(
    (fieldPath) =>
      validation.findings.filter(
        (f) => f.fieldPath === fieldPath && (touched[fieldPath] || showAllErrors)
      ),
    [validation, touched, showAllErrors]
  );

  /* --- Value handling ----------------------------------------------------- */
  const setValue = useCallback((question, value) => {
    const mapsTo = question.maps_to ?? question.mapsTo;
    if (mapsTo) {
      const key = MAPPED_FIELDS[mapsTo]?.payloadKey ?? camel(mapsTo);
      setPayload((p) => ({ ...p, [key]: value }));
    } else {
      setAnswers((a) => ({ ...a, [question.code]: value }));
    }
    setTouched((t) => ({ ...t, [`answers.${question.code}`]: true }));
  }, []);

  const getValue = useCallback(
    (question) => {
      const mapsTo = question.maps_to ?? question.mapsTo;
      if (mapsTo) {
        const key = MAPPED_FIELDS[mapsTo]?.payloadKey ?? camel(mapsTo);
        return payload[key] ?? "";
      }
      return answers[question.code] ?? "";
    },
    [answers, payload]
  );

  /* --- Submit -------------------------------------------------------------- */
  const handleSubmit = async (event) => {
    event.preventDefault();

    if (!validation.ok) {
      setShowAllErrors(true);
      // Move focus to the first problem rather than leaving the surveyor to
      // hunt for it on a long form.
      const first = validation.errors[0];
      if (first?.fieldPath) {
        document
          .getElementById(fieldId(first.fieldPath))
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }

    setSaving(true);
    setSaveResult(null);

    try {
      const deviceId = await getDeviceId();
      const position = await capturePosition();

      const record = {
        // Generated here, before the first upload attempt. This is the
        // idempotency key the server deduplicates on, so a retry after an
        // ambiguous failure can never create a second record.
        clientUuid: uuidv4(),
        projectId: task.project_id,
        instrumentId: instrument.id,
        surveyType: instrument.survey_type,
        taskId: task.id,
        // When the observation was MADE. Distinct from when it uploads.
        observedAt: new Date().toISOString(),
        routeId: task.route_id ?? null,
        alignmentId: task.alignment_id ?? null,
        stopId: payload.stopId ?? task.stop_id ?? null,
        segmentId: task.segment_id ?? null,
        groupId: task.group_id ?? null,
        direction: task.direction ?? null,
        period: task.period ?? null,
        deviceId,
        appVersion: APP_VERSION,
        lon: position?.lon ?? null,
        lat: position?.lat ?? null,
        accuracyM: position?.accuracyM ?? null,
        collectedOffline: !navigator.onLine,
        answers,
        notes: payload.__notes ?? null,
        payload: stripInternal(payload),
      };

      // Durable from here. Everything after this point is best-effort.
      await enqueueObservation(record);
      await refresh();

      setSaveResult({
        ok: true,
        clientUuid: record.clientUuid,
        offline: !navigator.onLine,
        warnings: validation.warnings,
      });

      // Reset for the next observation, keeping the run context so a surveyor
      // working through a route does not retype the run reference at each stop.
      setAnswers({});
      setPayload(carryForward(payload, task));
      setTouched({});
      setShowAllErrors(false);

      onSaved?.(record);

      // Attempt an upload, but do not wait on it or report its outcome as the
      // save result — the record is already safe.
      if (navigator.onLine) {
        syncPending().then(() => refresh());
      }
    } catch (error) {
      setSaveResult({
        ok: false,
        error:
          error.message ??
          "The observation could not be saved on this device. Do not navigate away — write the values down before retrying.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="pb-28" noValidate>
      {/* Confirmation of the last save */}
      {saveResult ? (
        <div
          className={cn(
            "mx-4 mt-4 rounded-panel border px-3.5 py-3",
            saveResult.ok
              ? "border-moss-200 bg-moss-50"
              : "border-clay-200 bg-clay-50"
          )}
          role="status"
          aria-live="assertive"
        >
          {saveResult.ok ? (
            <>
              <p className="flex items-center gap-2 text-sm font-semibold text-moss-800">
                <Check className="size-4" aria-hidden />
                Observation saved
              </p>
              <p className="mt-1 text-data-sm leading-relaxed text-moss-700">
                {saveResult.offline
                  ? "Saved on this device. It will upload automatically when a signal returns — you can carry on recording."
                  : "Saved and queued for upload."}
              </p>
              {saveResult.warnings?.length > 0 ? (
                <ul className="mt-2 space-y-1">
                  {saveResult.warnings.map((w, i) => (
                    <li key={i} className="text-data-xs leading-relaxed text-amber-800">
                      {w.message}
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : (
            <>
              <p className="flex items-center gap-2 text-sm font-semibold text-clay-800">
                <TriangleAlert className="size-4" aria-hidden />
                Could not save
              </p>
              <p className="mt-1 text-data-sm leading-relaxed text-clay-700">
                {saveResult.error}
              </p>
            </>
          )}
        </div>
      ) : null}

      {/* Questions */}
      <div className="space-y-5 px-4 pt-5">
        {visibleQuestions.map((question) => (
          <QuestionField
            key={question.id ?? question.code}
            question={question}
            value={getValue(question)}
            onChange={(v) => setValue(question, v)}
            findings={findingsFor(`answers.${question.code}`)}
            stops={stops}
            zones={zones}
            vehicleClasses={vehicleClasses}
          />
        ))}

        {/* Cross-field findings not tied to a single control */}
        {(showAllErrors || Object.keys(touched).length > 0) &&
        validation.findings.some((f) => f.fieldPath?.startsWith("payload.")) ? (
          <div className="space-y-2">
            {validation.findings
              .filter((f) => f.fieldPath?.startsWith("payload."))
              .map((f, i) => (
                <p
                  key={i}
                  className={cn(
                    "rounded-control border px-3 py-2 text-data-sm leading-relaxed",
                    f.severity === SEVERITY.ERROR
                      ? "border-clay-200 bg-clay-50 text-clay-800"
                      : "border-amber-200 bg-amber-50 text-amber-900"
                  )}
                >
                  {f.message}
                </p>
              ))}
          </div>
        ) : null}

        {/* Notes */}
        <div>
          <label
            htmlFor="field-notes"
            className="block text-sm font-medium text-navy-900"
          >
            Notes
            <span className="mt-0.5 block text-data-xs font-normal text-ink-500">
              Anything unusual about this observation. If you were unsure of a
              count, say so here rather than leaving the field blank.
            </span>
          </label>
          <textarea
            id="field-notes"
            rows={3}
            value={payload.__notes ?? ""}
            onChange={(e) => setPayload((p) => ({ ...p, __notes: e.target.value }))}
            className="mt-2 w-full rounded-control border border-border-strong bg-surface px-3 py-2.5 text-base leading-relaxed text-ink-800"
          />
        </div>
      </div>

      {/* Sticky submit. Fixed so it is reachable with a thumb without
          scrolling to the end of a long instrument. */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border-subtle bg-surface/95 px-4 py-3 backdrop-blur">
        {!validation.ok && showAllErrors ? (
          <p className="mb-2 text-center text-data-xs font-medium text-clay-700">
            {validation.errors.length} field
            {validation.errors.length === 1 ? "" : "s"} need attention
          </p>
        ) : null}

        <button
          type="submit"
          disabled={saving}
          className={cn(
            "flex h-14 w-full items-center justify-center gap-2 rounded-control text-base font-semibold text-white transition-colors",
            saving
              ? "bg-engineering-600/60"
              : validation.ok
                ? "bg-engineering-600 active:bg-engineering-800"
                : "bg-ink-400"
          )}
        >
          {saving ? "Saving…" : "Save observation"}
        </button>

        <p className="mt-1.5 text-center text-data-xs text-ink-500">
          {online
            ? "Saved to this device, then uploaded"
            : "Offline — saved to this device and uploaded later"}
        </p>
      </div>
    </form>
  );
}

/* ========================================================================== */
/* Question rendering                                                         */
/* ========================================================================== */

function QuestionField({ question, value, onChange, findings, stops, zones, vehicleClasses }) {
  const type = question.question_type ?? question.questionType;
  const id = fieldId(`answers.${question.code}`);
  const required = question.is_required ?? question.isRequired;
  const hasError = findings.some((f) => f.severity === SEVERITY.ERROR);

  const label = (
    <label htmlFor={id} className="block">
      <span className="flex items-baseline gap-1.5 text-sm font-medium text-navy-900">
        {question.label}
        {required ? (
          <span className="text-clay-600" aria-label="required">
            *
          </span>
        ) : null}
        {question.unit ? (
          <span className="text-data-xs font-normal text-ink-500">
            ({question.unit})
          </span>
        ) : null}
      </span>
      {question.help_text ? (
        <span className="mt-1 block text-data-xs leading-relaxed text-ink-500">
          {question.help_text}
        </span>
      ) : null}
    </label>
  );

  return (
    <div id={id} className="scroll-mt-20">
      {label}

      <div className="mt-2">
        {type === "counter" ? (
          <CounterInput
            id={id}
            value={value}
            onChange={onChange}
            invalid={hasError}
            max={question.validation?.max}
          />
        ) : type === "integer" || type === "decimal" ? (
          <input
            id={id}
            type="number"
            inputMode={type === "integer" ? "numeric" : "decimal"}
            step={type === "integer" ? 1 : "any"}
            min={question.validation?.min}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={controlClass(hasError)}
          />
        ) : type === "duration_seconds" ? (
          <DurationInput id={id} value={value} onChange={onChange} invalid={hasError} />
        ) : type === "boolean" ? (
          <BooleanInput id={id} value={value} onChange={onChange} />
        ) : type === "single_select" ? (
          <ChoiceInput
            id={id}
            options={question.options ?? []}
            value={value}
            onChange={onChange}
            invalid={hasError}
          />
        ) : type === "stop_reference" ? (
          <select
            id={id}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={controlClass(hasError)}
          >
            <option value="">Select a stop…</option>
            {stops.map((s) => (
              <option key={s.id} value={s.id}>
                {s.stop_sequence ? `${s.stop_sequence}. ` : ""}
                {s.name} ({s.code})
              </option>
            ))}
          </select>
        ) : type === "zone_reference" ? (
          <select
            id={id}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={controlClass(hasError)}
          >
            <option value="">Select a zone…</option>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name} ({z.code})
              </option>
            ))}
          </select>
        ) : type === "time" ? (
          <input
            id={id}
            type="time"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={controlClass(hasError)}
          />
        ) : type === "date" ? (
          <input
            id={id}
            type="date"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={controlClass(hasError)}
          />
        ) : type === "datetime" ? (
          <input
            id={id}
            type="datetime-local"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={controlClass(hasError)}
          />
        ) : type === "long_text" ? (
          <textarea
            id={id}
            rows={3}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={cn(controlClass(hasError), "h-auto py-2.5 leading-relaxed")}
          />
        ) : (
          <input
            id={id}
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={controlClass(hasError)}
          />
        )}
      </div>

      {findings.map((f, i) => (
        <p
          key={i}
          className={cn(
            "mt-1.5 flex items-start gap-1.5 text-data-xs leading-relaxed",
            f.severity === SEVERITY.ERROR ? "text-clay-700" : "text-amber-700"
          )}
        >
          <span
            aria-hidden
            className="mt-1 inline-block size-1.5 shrink-0 rounded-full bg-current"
          />
          <span>{f.message}</span>
        </p>
      ))}
    </div>
  );
}

function controlClass(invalid) {
  return cn(
    "h-14 w-full rounded-control border bg-surface px-3.5 text-base text-ink-800",
    invalid ? "border-clay-400 ring-1 ring-clay-200" : "border-border-strong"
  );
}

/**
 * Tally counter.
 *
 * Large +/- buttons so a count can be incremented while watching a vehicle
 * door, without looking at the screen. The numeric field stays editable for a
 * surveyor who prefers to type a total.
 */
function CounterInput({ id, value, onChange, invalid, max = null }) {
  const current = value === "" || value === null || value === undefined ? null : Number(value);
  const shown = Number.isFinite(current) ? current : 0;

  const bump = (delta) => {
    const next = Math.max(0, shown + delta);
    onChange(String(next));
    // A short haptic tick confirms the tap registered, which matters when the
    // surveyor is watching the door rather than the screen.
    if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate(12);
  };

  return (
    <div className="flex items-stretch gap-2">
      <button
        type="button"
        onClick={() => bump(-1)}
        disabled={shown <= 0}
        aria-label="Decrease by one"
        className="flex size-14 shrink-0 items-center justify-center rounded-control border border-border-strong bg-surface text-ink-700 active:bg-ink-100 disabled:opacity-40"
      >
        <Minus className="size-6" aria-hidden />
      </button>

      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={0}
        value={value === "" ? "" : shown}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "tabular h-14 min-w-0 flex-1 rounded-control border bg-surface text-center text-2xl font-semibold text-navy-900",
          invalid ? "border-clay-400 ring-1 ring-clay-200" : "border-border-strong",
          max && shown > max ? "text-amber-700" : null
        )}
      />

      <button
        type="button"
        onClick={() => bump(1)}
        aria-label="Increase by one"
        className="flex size-14 shrink-0 items-center justify-center rounded-control bg-engineering-600 text-white active:bg-engineering-800"
      >
        <Plus className="size-6" aria-hidden />
      </button>
    </div>
  );
}

/** Minutes and seconds, stored as total seconds. */
function DurationInput({ id, value, onChange, invalid }) {
  const total = Number(value) || 0;
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;

  const update = (m, s) => {
    const next = Math.max(0, (Number(m) || 0) * 60 + (Number(s) || 0));
    onChange(String(next));
  };

  return (
    <div className="flex items-center gap-2">
      <div className="flex-1">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={0}
          value={minutes || ""}
          onChange={(e) => update(e.target.value, seconds)}
          placeholder="0"
          className={controlClass(invalid)}
        />
        <span className="mt-1 block text-center text-data-xs text-ink-500">minutes</span>
      </div>
      <span className="pb-5 text-xl text-ink-400">:</span>
      <div className="flex-1">
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={59}
          value={seconds || ""}
          onChange={(e) => update(minutes, e.target.value)}
          placeholder="0"
          className={controlClass(invalid)}
        />
        <span className="mt-1 block text-center text-data-xs text-ink-500">seconds</span>
      </div>
    </div>
  );
}

/**
 * Yes/no as two large buttons rather than a toggle.
 *
 * A toggle has an implicit default, and an untouched toggle reading "No" would
 * be recorded as an observation of absence. Two buttons make the unanswered
 * state visible.
 */
function BooleanInput({ id, value, onChange }) {
  const current = value === true || value === "true" ? true : value === false || value === "false" ? false : null;

  return (
    <div className="flex gap-2" id={id} role="group">
      {[
        { label: "Yes", val: true },
        { label: "No", val: false },
      ].map((opt) => (
        <button
          key={opt.label}
          type="button"
          onClick={() => onChange(opt.val)}
          aria-pressed={current === opt.val}
          className={cn(
            "h-14 flex-1 rounded-control border text-base font-medium transition-colors",
            current === opt.val
              ? "border-engineering-600 bg-engineering-600 text-white"
              : "border-border-strong bg-surface text-ink-700 active:bg-ink-100"
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

/** Choice list: buttons for a short list, a select for a long one. */
function ChoiceInput({ id, options, value, onChange, invalid }) {
  if (options.length > 6) {
    return (
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={controlClass(invalid)}
      >
        <option value="">Select…</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label ?? o.value}
          </option>
        ))}
      </select>
    );
  }

  return (
    <div className="grid gap-2" id={id} role="group">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(String(o.value))}
          aria-pressed={String(value) === String(o.value)}
          className={cn(
            "min-h-14 rounded-control border px-4 py-3 text-left text-base font-medium transition-colors",
            String(value) === String(o.value)
              ? "border-engineering-600 bg-engineering-50 text-engineering-900"
              : "border-border-strong bg-surface text-ink-700 active:bg-ink-100"
          )}
        >
          {o.label ?? o.value}
        </button>
      ))}
    </div>
  );
}

/* ========================================================================== */
/* Helpers                                                                    */
/* ========================================================================== */

function initialPayload(task) {
  return {
    stopId: task.stop_id ?? null,
    __isFirstStopOfRun: true,
  };
}

/**
 * Values carried into the next observation.
 *
 * A ride check records the same run reference and vehicle at every stop, and
 * retyping them at each one would be slow and error-prone. The stop sequence
 * advances, and the first-stop flag clears — only the first record of a run
 * should be prompted for an arriving load.
 */
function carryForward(payload, task) {
  const next = {
    stopId: task.stop_id ?? null,
    __isFirstStopOfRun: false,
  };

  if (payload.runRef) next.runRef = payload.runRef;
  if (payload.vehicleRef) next.vehicleRef = payload.vehicleRef;
  if (payload.intervalMinutes) next.intervalMinutes = payload.intervalMinutes;

  // Advance the stop sequence so the surveyor moves down the route.
  const seq = Number(payload.stopSequence);
  if (Number.isFinite(seq)) next.stopSequence = String(seq + 1);

  const segSeq = Number(payload.segmentSequence);
  if (Number.isFinite(segSeq)) next.segmentSequence = String(segSeq + 1);

  return next;
}

/** Drop the UI-only keys before the record is stored. */
function stripInternal(payload) {
  const out = {};
  for (const [key, value] of Object.entries(payload)) {
    if (key.startsWith("__")) continue;
    if (value === "" || value === null || value === undefined) continue;
    out[key] = value;
  }
  return out;
}

/**
 * Best-effort GPS fix.
 *
 * Never blocks a submission: a denied permission, a long lock, or no hardware
 * must not stop a surveyor recording what they saw. A missing position is a
 * missing field, not a failed observation.
 */
async function capturePosition() {
  if (typeof navigator === "undefined" || !navigator.geolocation) return null;

  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 4000);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(timer);
        resolve({
          lon: pos.coords.longitude,
          lat: pos.coords.latitude,
          accuracyM: pos.coords.accuracy,
        });
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: 4000, maximumAge: 30_000 }
    );
  });
}

function fieldId(path) {
  return `f-${String(path).replace(/[^a-z0-9]/gi, "-")}`;
}

function camel(snake) {
  return snake.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
}
