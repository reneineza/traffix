"use client";

import { useActionState, useState } from "react";
import { Check, Plus, Upload } from "lucide-react";

import { formatDistance } from "@/lib/engineering/units.js";
import { humaniseEnum } from "@/lib/utils.js";
import {
  createAlignmentAction,
  importAlignmentGeoJsonAction,
  recomputeChainageAction,
  setActiveAlignmentAction,
} from "../../actions.js";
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

/**
 * Alignment management.
 *
 * An alignment is a physical path a route can follow. Keeping it separate from
 * the route is what makes a lower-road versus upper-road comparison
 * expressible: both are alignments of the same service.
 */
export function AlignmentManager({ projectId, routeId, alignments, canEdit, className }) {
  const [importing, setImporting] = useState(null);
  const [showCreate, setShowCreate] = useState(false);

  return (
    <Panel className={className}>
      <PanelHeader
        actions={
          canEdit ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowCreate((v) => !v)}
            >
              <Plus className="size-3.5" aria-hidden />
              {showCreate ? "Cancel" : "Add alignment"}
            </Button>
          ) : null
        }
      >
        <PanelTitle>Alignments</PanelTitle>
        <PanelDescription>
          The physical paths this route can follow. Comparing a baseline with an
          alternative is what a rerouting study turns on, so both are held here
          as alignments of the same route.
        </PanelDescription>
      </PanelHeader>

      {showCreate && canEdit ? (
        <CreateAlignmentForm
          projectId={projectId}
          routeId={routeId}
          onDone={() => setShowCreate(false)}
        />
      ) : null}

      {alignments.length === 0 ? (
        <PanelBody>
          <p className="text-data-sm text-ink-500">
            No alignments yet. Create one, then import or draw its geometry.
          </p>
        </PanelBody>
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Alignment</TH>
              <TH>Kind</TH>
              <TH>Direction</TH>
              <TH numeric>Length</TH>
              <TH>Geometry</TH>
              {canEdit ? <TH /> : null}
            </TR>
          </THead>
          <TBody>
            {alignments.map((a) => (
              <TR key={a.id}>
                <TD>
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-navy-900">{a.name}</span>
                    {a.is_active ? <Badge tone="success">Active</Badge> : null}
                  </div>
                  {a.description ? (
                    <p className="mt-0.5 max-w-md text-data-xs leading-relaxed text-ink-500">
                      {a.description}
                    </p>
                  ) : null}
                </TD>
                <TD>
                  <Badge tone={a.kind === "baseline" ? "info" : "neutral"}>
                    {humaniseEnum(a.kind)}
                  </Badge>
                </TD>
                <TD className="text-data-xs">{humaniseEnum(a.direction)}</TD>
                <TD numeric>
                  {a.length_m ? (
                    formatDistance(Number(a.length_m))
                  ) : (
                    <span className="text-ink-400">—</span>
                  )}
                </TD>
                <TD className="text-data-xs">
                  {a.length_m ? (
                    <span className="flex items-center gap-1 text-moss-600">
                      <Check className="size-3.5" aria-hidden />
                      Imported
                    </span>
                  ) : (
                    <span className="text-amber-700">Not drawn</span>
                  )}
                </TD>
                {canEdit ? (
                  <TD>
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setImporting(importing === a.id ? null : a.id)}
                      >
                        <Upload className="size-3.5" aria-hidden />
                        {a.length_m ? "Replace" : "Import"}
                      </Button>

                      {!a.is_active ? (
                        <form action={setActiveAlignmentAction}>
                          <input type="hidden" name="projectId" value={projectId} />
                          <input type="hidden" name="routeId" value={routeId} />
                          <input type="hidden" name="alignmentId" value={a.id} />
                          <input type="hidden" name="direction" value={a.direction} />
                          <Button type="submit" variant="ghost" size="sm">
                            Make active
                          </Button>
                        </form>
                      ) : null}

                      {a.length_m ? (
                        <form action={recomputeChainageAction}>
                          <input type="hidden" name="projectId" value={projectId} />
                          <input type="hidden" name="routeId" value={routeId} />
                          <input type="hidden" name="alignmentId" value={a.id} />
                          <Button
                            type="submit"
                            variant="ghost"
                            size="sm"
                            title="Project the stops onto this alignment and recompute their chainage"
                          >
                            Rechain stops
                          </Button>
                        </form>
                      ) : null}
                    </div>
                  </TD>
                ) : null}
              </TR>
            ))}
          </TBody>
        </Table>
      )}

      {importing && canEdit ? (
        <ImportForm
          projectId={projectId}
          routeId={routeId}
          alignmentId={importing}
          alignmentName={alignments.find((a) => a.id === importing)?.name}
          onDone={() => setImporting(null)}
        />
      ) : null}

      <PanelFooter>
        <p className="text-data-xs leading-relaxed text-ink-500">
          Traffix does not read route geometry from external tracking websites.
          No authorised data-access method has been established for any, so
          alignments are drawn or imported from GeoJSON.
        </p>
      </PanelFooter>
    </Panel>
  );
}

function ImportForm({ projectId, routeId, alignmentId, alignmentName, onDone }) {
  const [state, formAction, pending] = useActionState(
    importAlignmentGeoJsonAction,
    {}
  );

  return (
    <PanelBody className="border-t border-border-subtle bg-surface-sunken">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-data-sm font-semibold text-navy-900">
            Import geometry for &ldquo;{alignmentName}&rdquo;
          </h3>
          <p className="mt-0.5 max-w-2xl text-data-xs leading-relaxed text-ink-600">
            Upload or paste a GeoJSON document containing a LineString. A
            Feature or FeatureCollection is accepted; the first LineString is
            taken. After import, the stops on this alignment are reprojected and
            their chainage recomputed.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onDone}>
          Cancel
        </Button>
      </div>

      {state?.error ? (
        <Alert tone="danger" className="mb-3">
          {state.error}
        </Alert>
      ) : null}
      {state?.success ? (
        <Alert tone="success" className="mb-3">
          {state.message}
        </Alert>
      ) : null}

      <form action={formAction} className="space-y-3">
        <input type="hidden" name="projectId" value={projectId} />
        <input type="hidden" name="routeId" value={routeId} />
        <input type="hidden" name="alignmentId" value={alignmentId} />

        <div>
          <Label htmlFor="geojsonFile">GeoJSON file</Label>
          <input
            id="geojsonFile"
            name="geojsonFile"
            type="file"
            accept=".geojson,.json,application/geo+json,application/json"
            className="mt-1.5 block w-full text-data-sm text-ink-700 file:mr-3 file:rounded-control file:border-0 file:bg-engineering-600 file:px-3 file:py-2 file:text-data-sm file:font-medium file:text-white"
          />
        </div>

        <div>
          <Label htmlFor="geojson" hint="Or paste the document directly.">
            GeoJSON
          </Label>
          <Textarea
            id="geojson"
            name="geojson"
            rows={5}
            className="mt-1.5 font-mono text-data-xs"
            placeholder='{"type":"LineString","coordinates":[[30.0586,-1.9394],[30.0636,-1.9410]]}'
            invalid={Boolean(state?.fieldErrors?.geojson)}
          />
          <FieldMessage>{state?.fieldErrors?.geojson}</FieldMessage>
        </div>

        <Button type="submit" variant="primary" size="sm" disabled={pending}>
          <Upload className="size-3.5" aria-hidden />
          {pending ? "Importing…" : "Import geometry"}
        </Button>
      </form>
    </PanelBody>
  );
}

function CreateAlignmentForm({ projectId, routeId, onDone }) {
  const [state, formAction, pending] = useActionState(createAlignmentAction, {});

  if (state?.success) onDone?.();

  return (
    <PanelBody className="border-b border-border-subtle bg-surface-sunken">
      {state?.error ? (
        <Alert tone="danger" className="mb-3">
          {state.error}
        </Alert>
      ) : null}

      <form action={formAction} className="grid gap-3 sm:grid-cols-3">
        <input type="hidden" name="projectId" value={projectId} />
        <input type="hidden" name="routeId" value={routeId} />

        <div>
          <Label htmlFor="al-name" required>
            Name
          </Label>
          <Input
            id="al-name"
            name="name"
            required
            className="mt-1.5"
            placeholder="Upper road (DBL)"
            invalid={Boolean(state?.fieldErrors?.name)}
          />
          <FieldMessage>{state?.fieldErrors?.name}</FieldMessage>
        </div>

        <div>
          <Label htmlFor="al-kind">Kind</Label>
          <Select id="al-kind" name="kind" className="mt-1.5" defaultValue="alternative">
            <option value="baseline">Baseline — in service</option>
            <option value="alternative">Alternative</option>
            <option value="proposed">Proposed</option>
            <option value="historical">Historical</option>
          </Select>
        </div>

        <div>
          <Label htmlFor="al-direction">Direction</Label>
          <Select
            id="al-direction"
            name="direction"
            className="mt-1.5"
            defaultValue="outbound"
          >
            <option value="outbound">Outbound</option>
            <option value="inbound">Inbound</option>
          </Select>
        </div>

        <div className="sm:col-span-3">
          <Label htmlFor="al-desc">Description</Label>
          <Input
            id="al-desc"
            name="description"
            className="mt-1.5"
            placeholder="What distinguishes this alignment, and why it is being tested."
          />
        </div>

        <div className="sm:col-span-3 flex gap-2">
          <Button type="submit" variant="primary" size="sm" disabled={pending}>
            {pending ? "Creating…" : "Create alignment"}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onDone}>
            Cancel
          </Button>
        </div>
      </form>
    </PanelBody>
  );
}
