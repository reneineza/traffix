"use client";

import { useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";

import { exportCsv, exportXlsx } from "@/lib/export/index.js";
import { Button } from "@/components/ui/index.js";

/**
 * Dataset exports.
 *
 * Two exports are offered, and the distinction matters:
 *
 *   RAW       every observation as submitted, whatever its review status.
 *             This is the archival record of what the field teams reported.
 *
 *   VALIDATED only records accepted for analysis. This is what a figure in a
 *             report should be reproducible from.
 *
 * Conflating them is how a rejected outlier ends up back in somebody's
 * spreadsheet, so each export states its status filter in the file.
 */
export function DataExportButtons({ projectId, projectName, observations }) {
  const [busy, setBusy] = useState(null);

  const rowsFor = (statuses) =>
    observations
      .filter((o) => !statuses || statuses.includes(o.status))
      .map((o) => {
        const p = o.payload ?? {};
        return {
          "Observation ID": o.id,
          "Survey type": o.survey_type,
          Status: o.status,
          "Observed at": o.observed_at,
          "Observed date": o.observed_date ?? "",
          "Uploaded at": o.uploaded_at,
          "Collected offline": o.collected_offline ? "yes" : "no",
          Route: o.routes?.route_number ?? "",
          "Route name": o.routes?.name ?? "",
          Direction: o.direction ?? "",
          Period: o.period ?? "",
          "Stop code": o.stops?.code ?? "",
          "Stop name": o.stops?.name ?? "",
          "Recorded by": o.profiles?.full_name ?? "",
          Group: o.survey_groups?.name ?? "",
          // Typed measurements, blank where not applicable to the type.
          Boardings: p.boardings ?? "",
          Alightings: p.alightings ?? "",
          "Observed load": p.observed_load ?? "",
          "Arriving load": p.arriving_load ?? "",
          "Stop sequence": p.stop_sequence ?? "",
          "Run reference": p.run_ref ?? "",
          "Travel time (s)": p.travel_time_s ?? "",
          "Distance (m)": p.distance_m ?? "",
          "Distance source": p.distance_source ?? "",
          "Stopped time (s)": p.stopped_time_s ?? "",
          "Total vehicles": p.total_vehicles ?? "",
          "Interval (min)": p.interval_minutes ?? "",
          Origin: p.origin_label ?? "",
          Destination: p.destination_label ?? "",
          "Trip purpose": p.trip_purpose ?? "",
          "Access walk (m)": p.access_walk_m ?? "",
          Transfers: p.transfers ?? "",
          Notes: o.notes ?? "",
          "Review note": o.review_note ?? "",
          // Free-form answers serialised, so a custom instrument's data is not
          // silently dropped from the export.
          Answers: JSON.stringify(o.answers ?? {}),
        };
      });

  const handleCsv = async (kind) => {
    setBusy(kind);
    try {
      const statuses = kind === "validated" ? ["validated", "corrected"] : null;
      const rows = rowsFor(statuses);

      if (rows.length === 0) {
        window.alert(
          kind === "validated"
            ? "No observations have been validated yet, so there is nothing to export. Validate records in the table below first."
            : "There are no observations to export."
        );
        return;
      }

      exportCsv({
        rows,
        filename: `${projectName}-observations-${kind}`,
        project: { name: projectName },
        extra: {
          "Dataset": kind === "validated" ? "Validated observations only" : "Raw — all observations as submitted",
          "Status filter": statuses ? statuses.join(", ") : "none (all statuses included)",
          "Record count": rows.length,
          "Note":
            kind === "raw"
              ? "Includes unreviewed, flagged and rejected records. Do not use for analysis without filtering by status."
              : "Contains only records accepted for analysis.",
        },
      });
    } finally {
      setBusy(null);
    }
  };

  const handleXlsx = async () => {
    setBusy("xlsx");
    try {
      const all = rowsFor(null);
      const validated = rowsFor(["validated", "corrected"]);

      if (all.length === 0) {
        window.alert("There are no observations to export.");
        return;
      }

      await exportXlsx({
        sheets: [
          { name: "Validated", rows: validated },
          { name: "All observations", rows: all },
        ],
        filename: `${projectName}-dataset`,
        project: { name: projectName },
        extra: {
          "Validated records": validated.length,
          "All records": all.length,
          "Note":
            "The Validated sheet contains the records accepted for analysis. The All observations sheet includes unreviewed, flagged and rejected records and must not be analysed without filtering.",
        },
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" size="sm" onClick={() => handleCsv("validated")} disabled={busy}>
        <Download className="size-3.5" aria-hidden />
        {busy === "validated" ? "Exporting…" : "Validated CSV"}
      </Button>
      <Button variant="secondary" size="sm" onClick={() => handleCsv("raw")} disabled={busy}>
        <Download className="size-3.5" aria-hidden />
        {busy === "raw" ? "Exporting…" : "Raw CSV"}
      </Button>
      <Button variant="secondary" size="sm" onClick={handleXlsx} disabled={busy}>
        <FileSpreadsheet className="size-3.5" aria-hidden />
        {busy === "xlsx" ? "Building…" : "Excel workbook"}
      </Button>
    </div>
  );
}
