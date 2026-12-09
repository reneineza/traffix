"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { FileDown, FileText, Printer } from "lucide-react";

import { exportDocx, exportPdf } from "@/lib/export/index.js";
import { cn } from "@/lib/utils.js";
import {
  Alert,
  Button,
  ConfidenceBadge,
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

export function ReportWorkspace({
  projectId,
  project,
  sections,
  allSections,
  selectedKeys,
  canCreate,
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [busy, setBusy] = useState(null);

  const selected = new Set(selectedKeys);

  const toggleSection = (key) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);

    const params = new URLSearchParams(searchParams.toString());
    params.set("sections", [...next].join(","));
    router.replace(`/projects/${projectId}/reports?${params.toString()}`, {
      scroll: false,
    });
  };

  const title = project.metadata?.deliverable?.title ?? `${project.name} — Technical Report`;
  const subtitle = project.metadata?.deliverable?.audience
    ? `Prepared for ${project.metadata.deliverable.audience}`
    : (project.client_name ? `Prepared for ${project.client_name}` : null);

  const exportSections = sections.map((s) => ({
    heading: s.heading,
    body: s.body,
    table: s.table,
    result: s.result,
  }));

  const handlePdf = async () => {
    setBusy("pdf");
    try {
      await exportPdf({
        title,
        subtitle,
        project,
        sections: exportSections,
        filename: `${project.code ?? project.name}-report`,
      });
    } finally {
      setBusy(null);
    }
  };

  const handleDocx = async () => {
    setBusy("docx");
    try {
      await exportDocx({
        title,
        subtitle,
        project,
        sections: exportSections,
        filename: `${project.code ?? project.name}-report`,
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[18rem_1fr]">
      {/* Section selection */}
      <aside className="no-print space-y-4">
        <Panel>
          <PanelHeader>
            <PanelTitle>Sections</PanelTitle>
            <PanelDescription>
              Choose what the report contains.
            </PanelDescription>
          </PanelHeader>
          <PanelBody className="space-y-1.5">
            {allSections.map((s) => (
              <label
                key={s.key}
                className="flex items-start gap-2 text-data-sm text-ink-700"
              >
                <input
                  type="checkbox"
                  checked={selected.has(s.key)}
                  onChange={() => toggleSection(s.key)}
                  className="mt-0.5 size-4 shrink-0 accent-engineering-600"
                />
                <span className="min-w-0">
                  {s.title}
                  {s.authored ? (
                    <span className="block text-data-xs text-amber-700">
                      You write this
                    </span>
                  ) : null}
                </span>
              </label>
            ))}
          </PanelBody>
        </Panel>

        {canCreate ? (
          <Panel>
            <PanelHeader>
              <PanelTitle>Generate</PanelTitle>
            </PanelHeader>
            <PanelBody className="space-y-2">
              <Button
                variant="primary"
                className="w-full"
                onClick={handlePdf}
                disabled={busy}
              >
                <FileDown className="size-4" aria-hidden />
                {busy === "pdf" ? "Building PDF…" : "Download PDF"}
              </Button>
              <Button
                variant="secondary"
                className="w-full"
                onClick={handleDocx}
                disabled={busy}
              >
                <FileText className="size-4" aria-hidden />
                {busy === "docx" ? "Building Word…" : "Download Word"}
              </Button>
              <Button
                variant="ghost"
                className="w-full"
                onClick={() => window.print()}
              >
                <Printer className="size-4" aria-hidden />
                Print
              </Button>
            </PanelBody>
          </Panel>
        ) : null}

        <Alert tone="neutral">
          <p className="text-data-xs leading-relaxed">
            Generated documents carry each section&rsquo;s confidence level,
            limitations and assumptions. Traffix does not write findings or
            recommendations — those sections are produced as a brief for you to
            complete.
          </p>
        </Alert>
      </aside>

      {/* Preview */}
      <div className="space-y-4">
        <div className="rounded-panel border border-border-subtle bg-surface px-6 py-5">
          <h2 className="text-xl font-semibold tracking-tight text-navy-900">
            {title}
          </h2>
          {subtitle ? (
            <p className="mt-1 text-data-sm text-ink-600">{subtitle}</p>
          ) : null}
          <p className="mt-2 text-data-xs text-ink-500">
            {project.name}
            {project.code ? ` · ${project.code}` : ""} · Draft preview
          </p>
        </div>

        {sections.map((section) => (
          <article
            key={section.key}
            className="print-avoid-break rounded-panel border border-border-subtle bg-surface px-6 py-5"
          >
            <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
              <h3 className="text-base font-semibold text-navy-900">
                {section.heading}
              </h3>
              {section.result ? (
                <ConfidenceBadge confidence={section.result.confidence} />
              ) : null}
            </header>

            {section.body ? (
              <div
                className={cn(
                  "space-y-2.5 text-data-sm leading-relaxed",
                  section.authored
                    ? "rounded-control border border-dashed border-amber-300 bg-amber-50 px-3.5 py-3 text-amber-900"
                    : "text-ink-700"
                )}
              >
                {section.body.split("\n").map((line, i) =>
                  line.trim() === "" ? (
                    <div key={i} className="h-1" />
                  ) : (
                    <p key={i} className={line.startsWith("  •") ? "pl-4" : undefined}>
                      {line}
                    </p>
                  )
                )}
              </div>
            ) : null}

            {section.table?.rows?.length > 0 ? (
              <div className="mt-4">
                <Table>
                  <THead>
                    <TR>
                      {section.table.head.map((h, i) => (
                        <TH key={i} numeric={i > 0 && /^[\d.,%+-]/.test(String(section.table.rows[0]?.[i] ?? ""))}>
                          {h}
                        </TH>
                      ))}
                    </TR>
                  </THead>
                  <TBody>
                    {section.table.rows.slice(0, 40).map((row, i) => (
                      <TR key={i}>
                        {row.map((cell, j) => (
                          <TD key={j} numeric={j > 0 && /^[\d.,%+-]/.test(String(cell))}>
                            {cell}
                          </TD>
                        ))}
                      </TR>
                    ))}
                  </TBody>
                </Table>
                {section.table.rows.length > 40 ? (
                  <p className="mt-1.5 text-data-xs text-ink-500">
                    Preview limited to the first 40 rows. The generated document
                    contains the full table.
                  </p>
                ) : null}
              </div>
            ) : null}

            {/* Caveats shown inline, exactly as they appear in the document */}
            {section.result?.limitations?.length > 0 ? (
              <div className="mt-4 rounded-control border border-amber-200 bg-amber-50 px-3.5 py-3">
                <h4 className="mb-1.5 text-data-xs font-semibold uppercase tracking-wide text-amber-800">
                  Limitations
                </h4>
                <ul className="space-y-1">
                  {section.result.limitations.map((l, i) => (
                    <li
                      key={i}
                      className="flex gap-2 text-data-xs leading-relaxed text-amber-900"
                    >
                      <span
                        aria-hidden
                        className="mt-1.5 inline-block size-1 shrink-0 rounded-full bg-amber-600"
                      />
                      <span>{l}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {section.result?.assumptions &&
            Object.keys(section.result.assumptions).length > 0 ? (
              <div className="mt-3 rounded-control border border-engineering-200 bg-engineering-50 px-3.5 py-3">
                <h4 className="mb-1.5 text-data-xs font-semibold uppercase tracking-wide text-engineering-800">
                  Assumptions
                </h4>
                <ul className="space-y-1.5">
                  {Object.entries(section.result.assumptions).map(([key, a]) => (
                    <li key={key} className="text-data-xs leading-relaxed text-engineering-900">
                      <span className="font-medium">{key}:</span>{" "}
                      {String(a.value)}
                      {a.unit ? ` ${a.unit}` : ""} — {a.source}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </article>
        ))}

        {sections.length === 0 ? (
          <Panel>
            <PanelBody>
              <p className="text-data-sm text-ink-500">
                No sections selected. Choose sections from the list to build the
                report.
              </p>
            </PanelBody>
          </Panel>
        ) : null}
      </div>
    </div>
  );
}
