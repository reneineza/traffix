"use client";

/**
 * Field status bar.
 *
 * Always visible while collecting. It answers the two questions a surveyor
 * actually has: is my work safe, and has it uploaded? Those are different
 * questions, and the bar keeps them distinct — a record can be safe on the
 * device for hours before it uploads, and saying "saved" alone would be
 * ambiguous.
 */

import Link from "next/link";
import { CloudOff, CloudUpload, Check, TriangleAlert, RefreshCw } from "lucide-react";

import { cn } from "@/lib/utils.js";
import { useField } from "./offline-provider.js";

export function FieldStatusBar({ className }) {
  const { online, storageAvailable, summary, syncing, syncNow, hasUnsyncedWork } =
    useField();

  // Storage blocked is the one genuinely dangerous state: nothing can be held
  // locally, so an offline submission would be lost. It outranks everything.
  if (!storageAvailable) {
    return (
      <div
        className={cn(
          "flex items-start gap-2 border-b border-clay-200 bg-clay-50 px-4 py-2.5",
          className
        )}
        role="alert"
      >
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-clay-600" aria-hidden />
        <p className="text-data-xs leading-relaxed text-clay-800">
          <strong className="font-semibold">Offline storage unavailable.</strong>{" "}
          This browser is blocking local storage, which often happens in private
          browsing. Observations cannot be saved on this device — submit only
          while you have a connection, and confirm each one uploads.
        </p>
      </div>
    );
  }

  const tone = !online
    ? "offline"
    : summary.rejected > 0
      ? "rejected"
      : hasUnsyncedWork
        ? "pending"
        : "clear";

  const styles = {
    offline: "border-amber-200 bg-amber-50 text-amber-900",
    rejected: "border-clay-200 bg-clay-50 text-clay-800",
    pending: "border-engineering-200 bg-engineering-50 text-engineering-900",
    clear: "border-moss-200 bg-moss-50 text-moss-800",
  };

  const Icon = !online
    ? CloudOff
    : tone === "rejected"
      ? TriangleAlert
      : tone === "pending"
        ? CloudUpload
        : Check;

  return (
    <div
      className={cn(
        "flex items-center gap-2.5 border-b px-4 py-2",
        styles[tone],
        className
      )}
      role="status"
      aria-live="polite"
    >
      <Icon className={cn("size-4 shrink-0", syncing && "animate-pulse")} aria-hidden />

      <div className="min-w-0 flex-1">
        <p className="text-data-xs font-medium leading-tight">
          {!online ? (
            <>
              Working offline
              {summary.pending > 0
                ? ` — ${summary.pending} record${summary.pending === 1 ? "" : "s"} saved on this device`
                : ""}
            </>
          ) : tone === "rejected" ? (
            <>
              {summary.rejected} record{summary.rejected === 1 ? "" : "s"} need
              correcting
            </>
          ) : tone === "pending" ? (
            <>
              {syncing ? "Uploading" : "Waiting to upload"} — {summary.pending + summary.failed}{" "}
              record{summary.pending + summary.failed === 1 ? "" : "s"}
            </>
          ) : (
            <>All records uploaded</>
          )}
        </p>

        {!online && summary.pending > 0 ? (
          <p className="mt-0.5 text-data-xs opacity-80">
            Your work is safe. It will upload automatically when a signal
            returns.
          </p>
        ) : null}
      </div>

      {tone === "rejected" ? (
        <Link
          href="/field/queue"
          className="shrink-0 rounded-control bg-clay-600 px-2 py-1 text-data-xs font-medium text-white"
        >
          Review
        </Link>
      ) : online && hasUnsyncedWork ? (
        <button
          type="button"
          onClick={syncNow}
          disabled={syncing}
          className="flex shrink-0 items-center gap-1 rounded-control bg-engineering-600 px-2 py-1 text-data-xs font-medium text-white disabled:opacity-60"
        >
          <RefreshCw className={cn("size-3", syncing && "animate-spin")} aria-hidden />
          {syncing ? "Syncing" : "Sync now"}
        </button>
      ) : null}
    </div>
  );
}
