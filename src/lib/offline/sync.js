"use client";

/**
 * Offline submission queue processor.
 *
 * CONTRACT
 * --------
 * An observation is durable the moment it is written to IndexedDB. Uploading
 * is a separate, retryable concern, and the surveyor is never blocked on it.
 *
 * IDEMPOTENCY
 * -----------
 * Every record carries a `clientUuid` generated on the device before the first
 * submission attempt. The server treats it as an idempotency key: replaying a
 * submission returns the original row with `duplicate: true` rather than
 * inserting again.
 *
 * That is what makes the ambiguous failure safe. If a request times out, the
 * device cannot tell whether the server committed before the connection
 * dropped. Retrying is therefore always the correct response — either the
 * record lands, or the server recognises it and reports the duplicate.
 *
 * PERMANENT vs TRANSIENT FAILURE
 * ------------------------------
 * A transient failure (offline, timeout, 5xx) is retried with exponential
 * backoff. A permanent failure (400/422 validation, 403 permission) is NOT
 * retried: the payload itself is unacceptable, so retrying would loop for
 * ever. Those records are marked `rejected` and surfaced to the surveyor to
 * correct — never silently discarded.
 */

import {
  SYNC_STATUS,
  getPendingObservations,
  getQueueSummary,
  markObservation,
} from "./db.js";

/** Attempts before a record is left alone until the next manual retry. */
const MAX_ATTEMPTS = 8;

/**
 * Backoff before the nth retry, in milliseconds.
 *
 * Grows 2s, 4s, 8s … capped at five minutes. The cap matters on a long shift:
 * unbounded growth would mean a record that failed early in the morning is not
 * retried again until the evening.
 */
function backoffMs(attempts) {
  return Math.min(2 ** attempts * 1000, 5 * 60 * 1000);
}

/** HTTP statuses where the payload will never be accepted. */
function isPermanentFailure(status) {
  return status === 400 || status === 403 || status === 409 || status === 422;
}

let syncing = false;

/**
 * Upload everything currently queued.
 *
 * Guarded against concurrent entry: the online listener, the periodic timer
 * and a manual tap can all fire at once, and two passes over the same queue
 * would double the requests for no benefit.
 *
 * @param {object} options
 * @param {Function} [options.onProgress]  ({ done, total, record }) => void
 * @returns {Promise<{ attempted, succeeded, duplicates, failed, rejected, skipped }>}
 */
export async function syncPending({ onProgress = null } = {}) {
  if (syncing) {
    return { attempted: 0, succeeded: 0, duplicates: 0, failed: 0, rejected: 0, skipped: 0, alreadyRunning: true };
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { attempted: 0, succeeded: 0, duplicates: 0, failed: 0, rejected: 0, skipped: 0, offline: true };
  }

  syncing = true;

  const stats = {
    attempted: 0,
    succeeded: 0,
    duplicates: 0,
    failed: 0,
    rejected: 0,
    skipped: 0,
  };

  try {
    const pending = await getPendingObservations({ limit: 200 });
    const total = pending.length;

    for (let i = 0; i < pending.length; i += 1) {
      const record = pending[i];

      // Respect the backoff window for a record that has already failed.
      if (record.nextAttemptAt && new Date(record.nextAttemptAt).getTime() > Date.now()) {
        stats.skipped += 1;
        continue;
      }

      if ((record.attempts ?? 0) >= MAX_ATTEMPTS) {
        stats.skipped += 1;
        continue;
      }

      stats.attempted += 1;
      await markObservation(record.clientUuid, { syncStatus: SYNC_STATUS.SYNCING });

      const outcome = await uploadOne(record);

      if (outcome.ok) {
        await markObservation(record.clientUuid, {
          syncStatus: SYNC_STATUS.SYNCED,
          syncedAt: new Date().toISOString(),
          serverObservationId: outcome.observationId,
          serverStatus: outcome.status,
          issueCount: outcome.issueCount ?? 0,
          lastError: null,
          nextAttemptAt: null,
        });
        if (outcome.duplicate) stats.duplicates += 1;
        else stats.succeeded += 1;
      } else if (outcome.permanent) {
        // The server will never accept this payload. Hand it back to the
        // surveyor instead of retrying for ever.
        await markObservation(record.clientUuid, {
          syncStatus: SYNC_STATUS.REJECTED,
          attempts: (record.attempts ?? 0) + 1,
          lastError: outcome.error,
          rejectedAt: new Date().toISOString(),
          nextAttemptAt: null,
        });
        stats.rejected += 1;
      } else {
        const attempts = (record.attempts ?? 0) + 1;
        await markObservation(record.clientUuid, {
          syncStatus: SYNC_STATUS.FAILED,
          attempts,
          lastError: outcome.error,
          nextAttemptAt: new Date(Date.now() + backoffMs(attempts)).toISOString(),
        });
        stats.failed += 1;
      }

      onProgress?.({ done: i + 1, total, record, outcome });
    }

    return stats;
  } finally {
    syncing = false;
  }
}

/**
 * Upload one record.
 *
 * Returns a normalised outcome rather than throwing, so the caller can decide
 * how to record each failure mode.
 */
async function uploadOne(record) {
  // Strip the local bookkeeping fields: the server has no use for them, and
  // sending them would make an unexpected-field error more likely.
  const {
    syncStatus,
    attempts,
    lastError,
    queuedAt,
    updatedAt,
    syncedAt,
    serverObservationId,
    serverStatus,
    issueCount,
    nextAttemptAt,
    rejectedAt,
    ...payload
  } = record;

  try {
    const controller = new AbortController();
    // A stalled request on a weak connection must not hold the whole queue.
    const timeout = setTimeout(() => controller.abort(), 30_000);

    const response = await fetch("/api/observations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
      // Never serve a cached response to a submission.
      cache: "no-store",
    });

    clearTimeout(timeout);

    if (response.ok) {
      const body = await response.json();
      return {
        ok: true,
        observationId: body.observationId,
        duplicate: Boolean(body.duplicate),
        issueCount: body.issueCount ?? 0,
        status: body.status ?? "raw",
      };
    }

    let message = `Server responded ${response.status}`;
    try {
      const body = await response.json();
      if (body?.error) message = body.error;
    } catch {
      // A non-JSON error body (a proxy error page, say) leaves the status text.
    }

    // A captive portal or an offline proxy often returns a 2xx HTML page or a
    // redirect to a login screen. Treating those as transient is correct: the
    // record has not been accepted, and the network may recover.
    return {
      ok: false,
      permanent: isPermanentFailure(response.status),
      error: message,
      status: response.status,
    };
  } catch (error) {
    // Network failure, DNS failure, timeout, or the tab going offline
    // mid-request. All transient, all retryable.
    return {
      ok: false,
      permanent: false,
      error:
        error.name === "AbortError"
          ? "The request timed out. It will be retried."
          : (error.message ?? "Network request failed"),
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Automatic synchronisation                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Start automatic synchronisation.
 *
 * Three triggers, because no single one is sufficient:
 *
 *   1. The `online` event. Fires when the browser regains connectivity, but
 *      it reports the network interface rather than real reachability — a
 *      phone attached to a captive portal reports online while nothing gets
 *      through.
 *   2. A periodic timer, which covers the case above and any missed event.
 *   3. Tab becoming visible again, which is when a surveyor has just picked
 *      the phone back up and is most likely watching for the queue to clear.
 *
 * Returns a teardown function.
 */
export function startAutoSync({ intervalMs = 60_000, onSync = null } = {}) {
  if (typeof window === "undefined") return () => {};

  let stopped = false;

  const run = async (trigger) => {
    if (stopped) return;
    const summary = await getQueueSummary();
    // Nothing outstanding: do not wake the network for an empty queue.
    if (summary.pending === 0 && summary.failed === 0) return;

    const stats = await syncPending();
    onSync?.({ trigger, stats, summary });
  };

  const onOnline = () => run("online");
  const onVisible = () => {
    if (document.visibilityState === "visible") run("visible");
  };

  window.addEventListener("online", onOnline);
  document.addEventListener("visibilitychange", onVisible);
  const timer = setInterval(() => run("interval"), intervalMs);

  // An initial pass on mount, in case the app was opened with work already
  // queued from a previous session.
  run("startup");

  return () => {
    stopped = true;
    window.removeEventListener("online", onOnline);
    document.removeEventListener("visibilitychange", onVisible);
    clearInterval(timer);
  };
}

/**
 * Retry a record the server rejected, after the surveyor has edited it.
 *
 * Resets the attempt counter and clears the rejection, but keeps the same
 * `clientUuid`: if the original submission did in fact commit, the server will
 * recognise the id and report a duplicate rather than creating a second
 * record.
 */
export async function retryRejected(clientUuid, patch = {}) {
  await markObservation(clientUuid, {
    ...patch,
    syncStatus: SYNC_STATUS.PENDING,
    attempts: 0,
    lastError: null,
    nextAttemptAt: null,
    rejectedAt: null,
  });
  return syncPending();
}

/** Clear the backoff on every failed record and try again immediately. */
export async function forceSyncNow() {
  const pending = await getPendingObservations({ limit: 200 });
  for (const record of pending) {
    if (record.nextAttemptAt || (record.attempts ?? 0) >= MAX_ATTEMPTS) {
      await markObservation(record.clientUuid, {
        nextAttemptAt: null,
        attempts: 0,
        syncStatus: SYNC_STATUS.PENDING,
      });
    }
  }
  return syncPending();
}

/**
 * Ask the service worker to register a background sync.
 *
 * Where the Background Sync API is available the browser will wake the service
 * worker when connectivity returns, even if the app has been closed. Support
 * is limited, so this is an enhancement on top of the in-page triggers rather
 * than a replacement for them.
 */
export async function requestBackgroundSync() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return { supported: false };
  }

  try {
    const registration = await navigator.serviceWorker.ready;
    if (!("sync" in registration)) return { supported: false };
    await registration.sync.register("traffix-observation-sync");
    return { supported: true, registered: true };
  } catch (error) {
    return { supported: true, registered: false, error: error.message };
  }
}
