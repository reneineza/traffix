"use client";

import { useActionState, useState } from "react";
import { ChevronDown, Plus, Trash2, TriangleAlert } from "lucide-react";

import { cn, humaniseEnum } from "@/lib/utils.js";
import { MAPPED_FIELDS, QUESTION_TYPES, SURVEY_TYPES } from "@/lib/survey/schema.js";
import {
  addQuestionAction,
  createInstrumentFromTemplateAction,
  deleteQuestionAction,
  setInstrumentPublishedAction,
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

export function InstrumentManager({ projectId, instruments, existingTypes, canDesign }) {
  const [createState, createAction, creating] = useActionState(
    createInstrumentFromTemplateAction,
    {}
  );
  const [expanded, setExpanded] = useState(null);

  const available = Object.entries(SURVEY_TYPES).filter(
    ([key]) => key !== "custom" && !existingTypes.includes(key)
  );

  return (
    <div className="space-y-5">
      {/* Existing instruments */}
      {instruments.map((instrument) => (
        <InstrumentCard
          key={instrument.id}
          projectId={projectId}
          instrument={instrument}
          canDesign={canDesign}
          expanded={expanded === instrument.id}
          onToggle={() =>
            setExpanded(expanded === instrument.id ? null : instrument.id)
          }
        />
      ))}

      {/* Create from template */}
      {canDesign ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Add a survey instrument</PanelTitle>
            <PanelDescription>
              Each template starts with the questions that standard survey type
              needs, including the ones the engineering analyses depend on.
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

            {available.length === 0 ? (
              <p className="text-data-sm text-ink-500">
                An instrument already exists for every standard survey type.
              </p>
            ) : (
              <form action={createAction} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="projectId" value={projectId} />

                <div className="min-w-64 flex-1">
                  <Label htmlFor="surveyType">Survey type</Label>
                  <Select
                    id="surveyType"
                    name="surveyType"
                    className="mt-1.5"
                    defaultValue={available[0][0]}
                  >
                    {available.map(([key, type]) => (
                      <option key={key} value={key}>
                        {type.label}
                      </option>
                    ))}
                  </Select>
                </div>

                <Button type="submit" variant="primary" disabled={creating}>
                  <Plus className="size-4" aria-hidden />
                  {creating ? "Creating…" : "Create from template"}
                </Button>
              </form>
            )}
          </PanelBody>
        </Panel>
      ) : null}
    </div>
  );
}

function InstrumentCard({ projectId, instrument, canDesign, expanded, onToggle }) {
  const [publishState, publishAction, publishing] = useActionState(
    setInstrumentPublishedAction,
    {}
  );
  const [showAdd, setShowAdd] = useState(false);

  const type = SURVEY_TYPES[instrument.survey_type];
  const questions = instrument.survey_questions ?? [];
  const coverage = instrument.coverage;
  const hasWarnings = coverage?.warnings?.length > 0;

  return (
    <Panel>
      <PanelHeader
        actions={
          canDesign ? (
            <form action={publishAction}>
              <input type="hidden" name="projectId" value={projectId} />
              <input type="hidden" name="instrumentId" value={instrument.id} />
              <input
                type="hidden"
                name="publish"
                value={instrument.is_published ? "false" : "true"}
              />
              <Button
                type="submit"
                variant={instrument.is_published ? "secondary" : "primary"}
                size="sm"
                disabled={publishing}
              >
                {publishing
                  ? "Saving…"
                  : instrument.is_published
                    ? "Unpublish"
                    : "Publish"}
              </Button>
            </form>
          ) : null
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <PanelTitle>{instrument.title}</PanelTitle>
          <Badge tone={instrument.is_published ? "success" : "neutral"}>
            {instrument.is_published ? "Published" : "Draft"}
          </Badge>
          {hasWarnings ? (
            <Badge tone="warning">
              <TriangleAlert className="size-3" aria-hidden />
              Limited analysis
            </Badge>
          ) : null}
        </div>
        <PanelDescription>
          {type?.label ?? humaniseEnum(instrument.survey_type)} ·{" "}
          {questions.length} question{questions.length === 1 ? "" : "s"}
        </PanelDescription>
      </PanelHeader>

      <PanelBody className="space-y-3">
        {publishState?.error ? <Alert tone="danger">{publishState.error}</Alert> : null}
        {publishState?.success ? (
          <Alert tone={publishState.warning ? "warning" : "success"}>
            {publishState.message}
            {publishState.warning ? (
              <p className="mt-1.5">{publishState.warning}</p>
            ) : null}
          </Alert>
        ) : null}

        {/* Analysis coverage — the design-time check */}
        {coverage?.analyses?.length > 0 ? (
          <div>
            <h3 className="mb-1.5 text-data-xs font-semibold uppercase tracking-wide text-ink-600">
              Analyses this instrument supports
            </h3>
            <ul className="space-y-1.5">
              {coverage.analyses.map((a) => (
                <li key={a.analysisKind} className="flex items-start gap-2 text-data-sm">
                  <span
                    aria-hidden
                    className={cn(
                      "mt-1.5 inline-block size-1.5 shrink-0 rounded-full",
                      a.supported ? "bg-moss-500" : "bg-amber-500"
                    )}
                  />
                  <span className={a.supported ? "text-ink-700" : "text-amber-800"}>
                    {humaniseEnum(a.analysisKind)}
                    {!a.supported ? (
                      <span className="block text-data-xs leading-relaxed">
                        {
                          coverage.warnings.find((w) => w.analysisKind === a.analysisKind)
                            ?.message
                        }
                      </span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {instrument.instructions ? (
          <details className="rounded-control border border-border-subtle bg-surface-sunken px-3 py-2">
            <summary className="cursor-pointer text-data-sm font-medium text-navy-900">
              Surveyor instructions
            </summary>
            <div className="mt-2 space-y-1.5">
              {instrument.instructions.split("\n").filter(Boolean).map((line, i) => (
                <p key={i} className="text-data-sm leading-relaxed text-ink-600">
                  {line}
                </p>
              ))}
            </div>
          </details>
        ) : null}

        <button
          type="button"
          onClick={onToggle}
          className="flex items-center gap-1.5 text-data-sm font-medium text-engineering-600"
        >
          <ChevronDown
            className={cn("size-4 transition-transform", expanded && "rotate-180")}
            aria-hidden
          />
          {expanded ? "Hide questions" : `Show ${questions.length} questions`}
        </button>
      </PanelBody>

      {expanded ? (
        <>
          <Table>
            <THead>
              <TR>
                <TH numeric>#</TH>
                <TH>Question</TH>
                <TH>Type</TH>
                <TH>Unit</TH>
                <TH>Required</TH>
                <TH>Stored as</TH>
                {canDesign ? <TH className="w-10" /> : null}
              </TR>
            </THead>
            <TBody>
              {questions.map((q, i) => (
                <TR key={q.id}>
                  <TD numeric className="text-ink-500">
                    {i + 1}
                  </TD>
                  <TD>
                    <span className="font-medium text-navy-900">{q.label}</span>
                    <p className="font-mono text-data-xs text-ink-500">{q.code}</p>
                    {q.help_text ? (
                      <p className="mt-0.5 max-w-md text-data-xs leading-relaxed text-ink-500">
                        {q.help_text}
                      </p>
                    ) : null}
                  </TD>
                  <TD className="text-data-xs">
                    {QUESTION_TYPES[q.question_type]?.label ?? q.question_type}
                  </TD>
                  <TD className="text-data-xs">{q.unit ?? "—"}</TD>
                  <TD className="text-data-xs">
                    {q.is_required ? (
                      <Badge tone="info">Required</Badge>
                    ) : (
                      <span className="text-ink-400">Optional</span>
                    )}
                  </TD>
                  <TD className="text-data-xs">
                    {q.maps_to ? (
                      <span
                        className="font-mono text-engineering-700"
                        title={`Written to ${MAPPED_FIELDS[q.maps_to]?.table}.${MAPPED_FIELDS[q.maps_to]?.column}`}
                      >
                        {MAPPED_FIELDS[q.maps_to]?.column ?? q.maps_to}
                      </span>
                    ) : (
                      <span className="text-ink-400" title="Stored in the generic answers field">
                        answers.{q.code}
                      </span>
                    )}
                  </TD>
                  {canDesign ? (
                    <TD>
                      <form action={deleteQuestionAction}>
                        <input type="hidden" name="projectId" value={projectId} />
                        <input type="hidden" name="questionId" value={q.id} />
                        <button
                          type="submit"
                          className="rounded-control p-1.5 text-ink-400 hover:bg-clay-50 hover:text-clay-600"
                          aria-label={`Remove ${q.label}`}
                        >
                          <Trash2 className="size-3.5" aria-hidden />
                        </button>
                      </form>
                    </TD>
                  ) : null}
                </TR>
              ))}
            </TBody>
          </Table>

          {canDesign ? (
            <PanelFooter>
              {showAdd ? (
                <AddQuestionForm
                  projectId={projectId}
                  instrumentId={instrument.id}
                  surveyType={instrument.survey_type}
                  onDone={() => setShowAdd(false)}
                />
              ) : (
                <Button variant="secondary" size="sm" onClick={() => setShowAdd(true)}>
                  <Plus className="size-3.5" aria-hidden />
                  Add a question
                </Button>
              )}
            </PanelFooter>
          ) : null}
        </>
      ) : null}
    </Panel>
  );
}

function AddQuestionForm({ projectId, instrumentId, surveyType, onDone }) {
  const [state, formAction, pending] = useActionState(addQuestionAction, {});
  const [questionType, setQuestionType] = useState("integer");

  if (state?.success) {
    onDone?.();
  }

  const typeDef = QUESTION_TYPES[questionType];

  // Only the mapped fields belonging to this survey type's child table are
  // offered — mapping a boarding count onto a speed-delay record would be
  // rejected by the database anyway.
  const childTable = SURVEY_TYPES[surveyType]?.childTable;
  const mappable = Object.entries(MAPPED_FIELDS).filter(
    ([, def]) => def.table === childTable
  );

  return (
    <form action={formAction} className="w-full space-y-3">
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="instrumentId" value={instrumentId} />

      {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="q-label" required>
            Question text
          </Label>
          <Input
            id="q-label"
            name="label"
            required
            className="mt-1.5"
            placeholder="Passengers boarding"
            invalid={Boolean(state?.fieldErrors?.label)}
          />
          <FieldMessage>{state?.fieldErrors?.label}</FieldMessage>
        </div>

        <div>
          <Label htmlFor="q-code" required hint="Lower-case, no spaces. Answers are keyed by this.">
            Question code
          </Label>
          <Input
            id="q-code"
            name="code"
            required
            className="mt-1.5 font-mono"
            placeholder="boardings"
            invalid={Boolean(state?.fieldErrors?.code)}
          />
          <FieldMessage>{state?.fieldErrors?.code}</FieldMessage>
        </div>

        <div>
          <Label htmlFor="q-type" required>
            Answer type
          </Label>
          <Select
            id="q-type"
            name="questionType"
            className="mt-1.5"
            value={questionType}
            onChange={(e) => setQuestionType(e.target.value)}
          >
            {Object.entries(QUESTION_TYPES).map(([key, def]) => (
              <option key={key} value={key}>
                {def.label}
              </option>
            ))}
          </Select>
          {typeDef?.description ? (
            <p className="mt-1 text-data-xs text-ink-500">{typeDef.description}</p>
          ) : null}
        </div>

        <div>
          <Label
            htmlFor="q-mapsto"
            hint="Leave unmapped unless the answer feeds an engineering calculation."
          >
            Store as
          </Label>
          <Select id="q-mapsto" name="mapsTo" className="mt-1.5" defaultValue="">
            <option value="">Generic answer</option>
            {mappable.map(([key, def]) => (
              <option key={key} value={key}>
                {def.column}
                {def.unit ? ` (${def.unit})` : ""}
              </option>
            ))}
          </Select>
        </div>

        {typeDef?.supportsUnit ? (
          <div>
            <Label htmlFor="q-unit">Unit</Label>
            <Input
              id="q-unit"
              name="unit"
              className="mt-1.5"
              placeholder="passengers"
            />
          </div>
        ) : null}

        {typeDef?.supportsRange ? (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="q-min">Minimum</Label>
              <Input id="q-min" name="min" type="number" className="mt-1.5" defaultValue={0} />
            </div>
            <div>
              <Label htmlFor="q-max" hint="Above this is a warning, not a block.">
                Expected max
              </Label>
              <Input id="q-max" name="max" type="number" className="mt-1.5" />
            </div>
          </div>
        ) : null}

        {typeDef?.requiresOptions ? (
          <div className="sm:col-span-2">
            <Label
              htmlFor="q-options"
              hint="One per line. Use value|Label to set a different stored value."
            >
              Options
            </Label>
            <Textarea
              id="q-options"
              name="options"
              rows={4}
              className="mt-1.5 font-mono text-data-sm"
              placeholder={"work|Work\neducation|School or college"}
            />
          </div>
        ) : null}

        <div className="sm:col-span-2">
          <Label htmlFor="q-help">Help text</Label>
          <Input
            id="q-help"
            name="helpText"
            className="mt-1.5"
            placeholder="Shown under the question in the field"
          />
        </div>
      </div>

      <label className="flex items-center gap-2 text-data-sm text-ink-700">
        <input
          type="checkbox"
          name="isRequired"
          className="size-4 accent-engineering-600"
        />
        Required — the surveyor cannot submit without it
      </label>

      <div className="flex gap-2">
        <Button type="submit" variant="primary" size="sm" disabled={pending}>
          {pending ? "Adding…" : "Add question"}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
