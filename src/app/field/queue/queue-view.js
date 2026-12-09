"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Check,
  CloudOff,
  CloudUpload,
  RefreshCw,
  Trash2,
  TriangleAlert,
} from "lucide-react";

import { cn, formatRelative, humaniseEnum } from "@/lib/utils.js";
import { SYNC_STATUS, discardQueued, getAllQueued, pruneSynced } from "@/lib/offline/db.js";
import { retryRejected } from "@/lib/offline/sync.js";
import { useField } from "@/components/field/offline-provider.js";
import { Alert, EmptyState, StatTile } from "@/components/ui/index.js";

export function QueueView() {
  const { online, summary, syncing, syncNow, refresh, storageAvailable } = useField();
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    const all = await getAllQueued({ limit: 200 });
    setRecords(all);
    setLoading(false);
  }, []);

  /**
   * Read the queue from IndexedDB whenever the summary changes.
   *
   * The `cancelled` flag matters on a slow device: a surveyor tapping through
   * screens can unmount this view while the read is still in flight, and
   * setting state afterwards would warn and waste a render.
   */
  useEffect(() => {
    let cancelled = false;

    getAllQueued({ limit: 200 })
      .then((all) => {
        if (cancelled) return;
        setRecords(all);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        // Storage unavailable: the empty state below explains it.
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [summary]);

  const handleSync = async () => {
    await syncNow();
    await load();
  };

  const handleRetry = async (clientUuid) => {
    setBusy(clientUuid);
    try {
      await retryRejected(clientUuid);
      await refresh();
      await load();
    } finally {
      setBusy(null);
    }
  };

  const handleDiscard = async (clientUuid) => {
    setBusy(clientUuid);
    try {
      await discardQueued(clientUuid);
      await refresh();
      await load();
    } finally {
      setBusy(null);
    }
  };

  const handlePrune = async () => {
    await pruneSynced({ olderThanDays: 7 });
    await refresh();
    await load();
  };

  if (!storageAvailable) {
    return (
      <div className="px-4 py-6">
        <Alert tone="danger" title="Offline storage is unavailable">
          This browser is blocking local storage, so no queue exists on this
          device. Observations must be submitted while you have a connection.
        </Alert>
      </div>
    );
  }

  const pending = records.filter(
    (r) => r.syncStatus === SYNC_STATUS.PENDING || r.syncStatus === SYNC_STATUS.SYNCING
  );
  const failed = records.filter((r) => r.syncStatus === SYNC_STATUS.FAILED);
  const rejected = records.filter((r) => r.syncStatus === SYNC_STATUS.REJECTED);
  const synced = records.filter((r) => r.syncStatus === SYNC_STATUS.SYNCED);

  return (
    <div className="pb-10">
      <div className="px-4 pt-5">
        <h1 className="text-lg font-semibold text-navy-900">Sync queue</h1>
        <p className="mt-1 text-data-sm leading-relaxed text-ink-600">
          Every observation you record is saved on this device first, then
          uploaded. Nothing is lost if an upload fails — it stays here and is
          retried.
        </p>
      </div>

      {/* Counts */}
      <div className="grid grid-cols-2 gap-3 px-4 pt-4 sm:grid-cols-4">
        <StatTile label="Waiting" value={pending.length} tone={pending.length > 0 ? "caution" : "default"} />
        <StatTile label="Retrying" value={failed.length} tone={failed.length > 0 ? "caution" : "default"} />
        <StatTile label="Need fixing" value={rejected.length} tone={rejected.length > 0 ? "negative" : "default"} />
        <StatTile label="Uploaded" value={synced.length} tone="positive" />
      </div>

      {/* Sync control */}
      <div className="px-4 pt-4">
        {!online ? (
          <Alert tone="warning" title="No connection">
            Uploads resume automatically when a signal returns. You can keep
            recording in the meantime.
          </Alert>
        ) : pending.length + failed.length > 0 ? (
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-control bg-engineering-600 text-sm font-semibold text-white disabled:opacity-60"
          >
            <RefreshCw className={cn("size-4", syncing && "animate-spin")} aria-hidden />
            {syncing ? "Uploading…" : `Upload ${pending.length + failed.length} record(s) now`}
          </button>
        ) : (
          <div className="flex items-center gap-2 rounded-panel border border-moss-200 bg-moss-50 px-3.5 py-3 text-data-sm text-moss-800">
            <Check className="size-4 shrink-0" aria-hidden />
            Everything recorded on this device has been uploaded.
          </div>
        )}
      </div>

      {/* Rejected — needs the surveyor */}
      {rejected.length > 0 ? (
        <section className="mt-6">
          <h2 className="px-4 pb-2 text-data-sm font-semibold text-clay-800">
            Rejected by the server ({rejected.length})
          </h2>
          <p className="px-4 pb-3 text-data-xs leading-relaxed text-ink-600">
            The server refused these records, so retrying unchanged will not
            help. The reason is shown against each one. Nothing has been
            deleted — correct the record in the app, or note the values and
            discard it.
          </p>
          <ul className="divide-y divide-border-subtle border-y border-border-subtle bg-surface">
            {rejected.map((r) => (
              <QueueRow
                key={r.clientUuid}
                record={r}
                busy={busy === r.clientUuid}
                onRetry={() => handleRetry(r.clientUuid)}
                onDiscard={() => handleDiscard(r.clientUuid)}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {/* Waiting and retrying */}
      {pending.length + failed.length > 0 ? (
        <section className="mt-6">
          <h2 className="px-4 pb-2 text-data-sm font-semibold text-navy-900">
            Waiting to upload ({pending.length + failed.length})
          </h2>
          <ul className="divide-y divide-border-subtle border-y border-border-subtle bg-surface">
            {[...pending, ...failed].map((r) => (
              <QueueRow
                key={r.clientUuid}
                record={r}
                busy={busy === r.clientUuid}
                onDiscard={() => handleDiscard(r.clientUuid)}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {/* Uploaded */}
      {synced.length > 0 ? (
        <section className="mt-6">
          <div className="flex items-end justify-between gap-3 px-4 pb-2">
            <h2 className="text-data-sm font-semibold text-navy-900">
              Uploaded ({synced.length})
            </h2>
            <button
              type="button"
              onClick={handlePrune}
              className="text-data-xs font-medium text-engineering-600 underline underline-offset-2"
            >
              Clear older than a week
            </button>
          </div>
          <ul className="divide-y divide-border-subtle border-y border-border-subtle bg-surface">
            {synced.slice(0, 50).map((r) => (
              <QueueRow key={r.clientUuid} record={r} />
            ))}
          </ul>
        </section>
      ) : null}

      {!loading && records.length === 0 ? (
        <div className="px-4 pt-6">
          <EmptyState
            icon={CloudUpload}
            title="Nothing in the queue"
            description="Observations you record appear here until they have uploaded. Open a task to begin collecting."
            action={
              <Link
                href="/field"
                className="rounded-control bg-engineering-600 px-4 py-2.5 text-data-sm font-medium text-white"
              >
                My tasks
              </Link>
            }
          />
        </div>
      ) : null}
    </div>
  );
}

function QueueRow({ record, busy = false, onRetry = null, onDiscard = null }) {
  const status = record.syncStatus;

  const config = {
    [SYNC_STATUS.PENDING]: { Icon: CloudUpload, tone: "text-engineering-600", label: "Waiting" },
    [SYNC_STATUS.SYNCING]: { Icon: RefreshCw, tone: "text-engineering-600", label: "Uploading" },
    [SYNC_STATUS.SYNCED]: { Icon: Check, tone: "text-moss-600", label: "Uploaded" },
    [SYNC_STATUS.FAILED]: { Icon: CloudOff, tone: "text-amber-600", label: "Retrying" },
    [SYNC_STATUS.REJECTED]: { Icon: TriangleAlert, tone: "text-clay-600", label: "Needs fixing" },
  }[status] ?? { Icon: CloudUpload, tone: "text-ink-500", label: status };

  const { Icon } = config;

  return (
    <li className="px-4 py-3">
      <div className="flex items-start gap-3">
        <Icon
          className={cn("mt-0.5 size-4 shrink-0", config.tone, busy && "animate-spin")}
          aria-hidden
        />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-data-sm font-medium text-navy-900">
              {humaniseEnum(record.surveyType)}
            </span>
            <span className={cn("text-data-xs font-medium", config.tone)}>
              {config.label}
            </span>
          </div>

          <p className="mt-0.5 text-data-xs text-ink-500">
            Recorded {formatRelative(record.observedAt)}
            {record.syncedAt ? ` · uploaded ${formatRelative(record.syncedAt)}` : ""}
          </p>

          {/* A summary of what was recorded, so a surveyor can recognise the
              record without opening it. */}
          <PayloadSummary record={record} />

          {record.lastError ? (
            <p
              className={cn(
                "mt-1.5 rounded-control px-2 py-1.5 text-data-xs leading-relaxed",
                status === SYNC_STATUS.REJECTED
                  ? "bg-clay-50 text-clay-800"
                  : "bg-amber-50 text-amber-800"
              )}
            >
              {record.lastError}
              {status === SYNC_STATUS.FAILED && record.attempts > 1
                ? ` (attempt ${record.attempts})`
                : ""}
            </p>
          ) : null}

          {record.issueCount > 0 ? (
            <p className="mt-1 text-data-xs text-amber-700">
              Accepted with {record.issueCount} quality issue
              {record.issueCount === 1 ? "" : "s"} for review.
            </p>
          ) : null}

          {/* Actions */}
          {onRetry || onDiscard ? (
            <div className="mt-2 flex gap-2">
              {onRetry ? (
                <button
                  type="button"
                  onClick={onRetry}
                  disabled={busy}
                  className="rounded-control border border-border-strong px-2.5 py-1 text-data-xs font-medium text-ink-700 disabled:opacity-50"
                >
                  Try again
                </button>
              ) : null}
              {onDiscard ? (
                <button
                  type="button"
                  onClick={() => {
                    if (
                      window.confirm(
                        "Discard this record? It has not been uploaded, so it will be lost permanently. Note down any values you still need first."
                      )
                    ) {
                      onDiscard();
                    }
                  }}
                  disabled={busy}
                  className="flex items-center gap-1 rounded-control border border-clay-200 px-2.5 py-1 text-data-xs font-medium text-clay-700 disabled:opacity-50"
                >
                  <Trash2 className="size-3" aria-hidden />
                  Discard
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </li>
  );
}

/** One line describing the measurement, drawn from the typed payload. */
function PayloadSummary({ record }) {
  const p = record.payload ?? {};
  const parts = [];

  if (p.boardings !== undefined) parts.push(`${p.boardings} on`);
  if (p.alightings !== undefined) parts.push(`${p.alightings} off`);
  if (p.stopSequence) parts.push(`stop ${p.stopSequence}`);
  if (p.runRef) parts.push(p.runRef);
  if (p.travelTimeS) parts.push(`${Math.round(p.travelTimeS / 60)} min`);
  if (p.totalVehicles !== undefined) parts.push(`${p.totalVehicles} vehicles`);
  if (p.originLabel && p.destinationLabel) {
    parts.push(`${p.originLabel} → ${p.destinationLabel}`);
  }

  if (parts.length === 0) return null;

  return (
    <p className="mt-0.5 truncate text-data-xs text-ink-600">{parts.join(" · ")}</p>
  );
}
