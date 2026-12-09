import { GitCompareArrows } from "lucide-react";

import { requireProject } from "@/lib/auth/guards.js";
import { getRoutes, getScenarios, getStops } from "@/lib/data/queries.js";
import { runAnalysis } from "@/lib/data/analysis-runner.js";
import {
  buildScenarioMetrics,
  compareScenarios,
  walkingPenalty,
} from "@/lib/engineering/index.js";
import { CONFIDENCE } from "@/lib/engineering/result.js";
import {
  Alert,
  EmptyState,
  LimitationsPanel,
  PageHeader,
} from "@/components/ui/index.js";

import { ScenarioManager } from "./scenario-manager.js";
import { ComparisonView } from "./comparison-view.js";

export const metadata = { title: "Scenario Evaluation" };

/**
 * Scenario evaluation.
 *
 * Each scenario is evaluated against the same observation pool, then compared.
 * The engine reports which option leads on each metric and names the
 * trade-offs; it does not nominate a winner, because the weighting between
 * passenger access and operational efficiency is a policy judgement.
 */
export default async function ScenariosPage({ params }) {
  const { projectId } = await params;
  const ctx = await requireProject(projectId, "scenario.view");

  const [scenarios, routes, stops] = await Promise.all([
    getScenarios(projectId),
    getRoutes(projectId),
    getStops(projectId),
  ]);

  // Demand per stop, used to weight the walking penalty by the passengers who
  // actually face it.
  const demandResult = await runAnalysis(projectId, "boarding_alighting", {});
  const demandByStopId =
    demandResult.confidence === CONFIDENCE.INSUFFICIENT
      ? {}
      : Object.fromEntries(
          (demandResult.data.byStop ?? [])
            .filter((s) => s.stopId)
            .map((s) => [s.stopId, s.boardings])
        );

  const totalBoardings =
    demandResult.confidence === CONFIDENCE.INSUFFICIENT
      ? null
      : demandResult.data.totals.boardings;

  // Evaluate each scenario.
  const stopsById = new Map(stops.map((s) => [s.id, s]));

  const metrics = await Promise.all(
    scenarios.map(async (scenario) => {
      const scenarioRoutes = scenario.scenario_routes ?? [];
      const routeIds = scenarioRoutes.map((sr) => sr.route_id).filter(Boolean);

      const served = new Set();
      const dropped = new Set();
      for (const sr of scenarioRoutes) {
        for (const id of sr.served_stop_ids ?? []) served.add(id);
        for (const id of sr.dropped_stop_ids ?? []) dropped.add(id);
      }

      // Route performance for the scenario's configuration. Only computable
      // for a single-route scenario, which the runner enforces.
      const routeResult =
        routeIds.length === 1
          ? await runAnalysis(projectId, "route_performance", { routeIds })
          : null;

      const speedResult =
        routeIds.length > 0
          ? await runAnalysis(projectId, "speed_delay", { routeIds })
          : null;

      const accessResult = await runAnalysis(projectId, "accessibility", {
        routeIds: routeIds.length === 1 ? routeIds : null,
      });

      const penalty = walkingPenalty(
        [...dropped].map((id) => stopsById.get(id)).filter(Boolean),
        [...served].map((id) => stopsById.get(id)).filter(Boolean),
        demandByStopId
      );

      const boardingsServed = [...served].reduce(
        (acc, id) => acc + (demandByStopId[id] ?? 0),
        0
      );
      const boardingsLost = [...dropped].reduce(
        (acc, id) => acc + (demandByStopId[id] ?? 0),
        0
      );

      return buildScenarioMetrics({
        record: scenario,
        routeResult,
        speedResult,
        accessResult,
        penalty,
        counts: {
          stopsServed: served.size || null,
          stopsDropped: dropped.size,
          boardingsServed: served.size > 0 ? boardingsServed : null,
          boardingsLost: dropped.size > 0 ? boardingsLost : null,
          totalBoardings,
        },
      });
    })
  );

  const comparison = scenarios.length >= 2 ? compareScenarios(metrics) : null;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Scenario Evaluation"
        description="Compare a baseline network configuration against alternatives. Each scenario is evaluated against the same observations, and the trade-offs between them are stated rather than reduced to a single score."
      />

      {scenarios.length === 0 ? (
        <div className="space-y-5">
          <EmptyState
            icon={GitCompareArrows}
            title="No scenarios defined"
            description="A scenario is a named configuration of the network — the service as it runs today, or a rerouting proposal. Create a baseline and at least one alternative to compare them."
          />
          {ctx.can("scenario.edit") ? (
            <ScenarioManager
              projectId={projectId}
              scenarios={[]}
              routes={routes}
              stops={stops}
              canEdit
            />
          ) : null}
        </div>
      ) : (
        <div className="space-y-5">
          {demandResult.confidence === CONFIDENCE.INSUFFICIENT ? (
            <Alert tone="warning" title="No demand data yet">
              Scenarios can be configured, but the comparison cannot report how
              much passenger demand each option retains until boarding and
              alighting observations have been validated. Access-related metrics
              will show as unavailable.
            </Alert>
          ) : null}

          {comparison ? (
            <>
              <ComparisonView comparison={comparison} />
              <LimitationsPanel
                result={comparison}
                title="Limitations of this comparison"
              />
            </>
          ) : (
            <Alert tone="info" title="One scenario defined">
              A comparison needs a baseline and at least one alternative. Add a
              second scenario below to see them evaluated side by side.
            </Alert>
          )}

          <ScenarioManager
            projectId={projectId}
            scenarios={scenarios}
            routes={routes}
            stops={stops}
            canEdit={ctx.can("scenario.edit")}
          />
        </div>
      )}
    </div>
  );
}
