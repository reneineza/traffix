import { FileText } from "lucide-react";

import { requireProject } from "@/lib/auth/guards.js";
import {
  getInstruments,
  getRoutes,
  getSurveyAssignments,
  getSurveyGroups,
} from "@/lib/data/queries.js";
import { SURVEY_TYPES, checkInstrumentCoverage } from "@/lib/survey/schema.js";
import { humaniseEnum } from "@/lib/utils.js";
import {
  Alert,
  Badge,
  EmptyState,
  PageHeader,
  Panel,
  PanelBody,
  PanelDescription,
  PanelHeader,
  PanelTitle,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui/index.js";

import { InstrumentManager } from "./instrument-manager.js";
import { AssignmentForm } from "./assignment-form.js";

export const metadata = { title: "Survey Management" };

/**
 * Survey management.
 *
 * Instruments are configurable: questions are rows in the database, not code.
 * Each instrument is checked against the analyses its survey type is meant to
 * feed, so a missing input is reported here rather than discovered when the
 * analysis will not run.
 */
export default async function SurveysPage({ params }) {
  const { projectId } = await params;
  const ctx = await requireProject(projectId, "survey.view");

  const [instruments, groups, routes, assignments] = await Promise.all([
    getInstruments(projectId),
    getSurveyGroups(projectId),
    getRoutes(projectId),
    getSurveyAssignments(projectId),
  ]);

  // Coverage check per instrument, computed on the server.
  const withCoverage = instruments.map((i) => ({
    ...i,
    coverage: checkInstrumentCoverage(i.survey_type, i.survey_questions ?? []),
  }));

  const unpublished = withCoverage.filter((i) => !i.is_published);
  const existingTypes = new Set(instruments.map((i) => i.survey_type));

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Survey Management"
        description="Design the survey instruments, then assign them to field teams. Questions are configuration, not code — add, remove and reorder them without a change to the application."
      />

      {instruments.length === 0 ? (
        <div className="space-y-5">
          <EmptyState
            icon={FileText}
            title="No survey instruments yet"
            description="An instrument defines what a surveyor records. Start from a template for one of the standard transportation survey types, then adjust its questions to suit this study."
          />
          {ctx.can("survey.design") ? (
            <InstrumentManager
              projectId={projectId}
              instruments={[]}
              existingTypes={[]}
              canDesign
            />
          ) : null}
        </div>
      ) : (
        <div className="space-y-5">
          {unpublished.length > 0 ? (
            <Alert tone="info" title="Unpublished instruments">
              {unpublished.length} instrument
              {unpublished.length === 1 ? " is" : "s are"} not yet published.
              Surveyors cannot open an unpublished instrument, so publish it
              before fieldwork begins.
            </Alert>
          ) : null}

          <InstrumentManager
            projectId={projectId}
            instruments={withCoverage}
            existingTypes={[...existingTypes]}
            canDesign={ctx.can("survey.design")}
          />

          {/* Assignments */}
          <Panel>
            <PanelHeader>
              <PanelTitle>Survey assignments</PanelTitle>
              <PanelDescription>
                Which team carries out which survey, on which route and in which
                period. Creating an assignment generates one fieldwork task per
                group member.
              </PanelDescription>
            </PanelHeader>

            {assignments.length === 0 ? (
              <PanelBody>
                <p className="text-data-sm text-ink-500">
                  No surveys have been assigned yet.
                </p>
              </PanelBody>
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH>Survey</TH>
                    <TH>Group</TH>
                    <TH>Route</TH>
                    <TH>Direction</TH>
                    <TH>Period</TH>
                    <TH numeric>Target</TH>
                  </TR>
                </THead>
                <TBody>
                  {assignments.map((a) => (
                    <TR key={a.id}>
                      <TD className="font-medium">
                        {a.survey_instruments?.title ?? "—"}
                        <p className="text-data-xs font-normal text-ink-500">
                          {humaniseEnum(a.survey_instruments?.survey_type)}
                        </p>
                      </TD>
                      <TD>
                        <div className="flex items-center gap-1.5">
                          {a.survey_groups?.colour ? (
                            <span
                              aria-hidden
                              className="inline-block size-2 shrink-0 rounded-full"
                              style={{ backgroundColor: a.survey_groups.colour }}
                            />
                          ) : null}
                          {a.survey_groups?.name ?? "—"}
                        </div>
                      </TD>
                      <TD>
                        {a.routes ? (
                          <>
                            <span className="font-medium">{a.routes.route_number}</span>
                            <p className="text-data-xs text-ink-500">{a.routes.name}</p>
                          </>
                        ) : (
                          <span className="text-ink-400">Any</span>
                        )}
                      </TD>
                      <TD className="text-data-xs">
                        {a.direction ? humaniseEnum(a.direction) : "Both"}
                      </TD>
                      <TD className="text-data-xs">
                        {a.period ? humaniseEnum(a.period) : "Any"}
                      </TD>
                      <TD numeric>
                        {a.target_count ?? <span className="text-ink-400">—</span>}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </Panel>

          {/* New assignment */}
          {ctx.can("survey.assign") ? (
            <AssignmentForm
              projectId={projectId}
              instruments={instruments.filter((i) => i.is_published)}
              unpublishedCount={unpublished.length}
              groups={groups}
              routes={routes}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
