"use client";

/**
 * Offline storage for fieldwork.
 *
 * DESIGN
 * ------
 * A surveyor on the Kanogo–Nyabugogo corridor may have no usable connection
 * for an entire shift. The field application therefore treats the network as
 * absent by default:
 *
 *   1. An observation is written to IndexedDB FIRST and acknowledged to the
 *      surveyor from local storage. The submission is never awaited before the
 *      user is told their record is saved.
 *   2. A separate queue processor uploads records when a connection exists.
 *   3. Every record carries a device-generated `clientUuid`. The server treats
 *      that as an idempotency key, so a retry can never create a duplicate.
 *
 * The cardinal rule: an observation is never lost because a network request
 * failed. A failed upload leaves the record queued with its error recorded,
 * and it is retried; it is never discarded, and the surveyor is never told it
 * succeeded when it did not.
 *
 * STORES
 * ------
 *   queue      pending and failed submissions, plus recently synced records
 *   tasks      the surveyor's assigned tasks, cached for offline opening
 *   reference  routes, stops and instruments needed to render a form offline
 *   meta       device id, last sync time, schema housekeeping
 */

import { openDB } from "idb";

const DB_NAME = "traffix-field";
const DB_VERSION = 1;

export const STORE = {
  QUEUE: "queue",
  TASKS: "tasks",
  REFERENCE: "reference",
  META: "meta",
};

/** Submission lifecycle states for a queued record. */
export const SYNC_STATUS = {
  /** Saved locally, waiting for a connection. */
  PENDING: "pending",
  /** Upload in flight. */
  SYNCING: "syncing",
  /** Accepted by the server. */
  SYNCED: "synced",
  /** Upload failed; will be retried. */
  FAILED: "failed",
  /** Server rejected it permanently (validation). Needs the surveyor to fix it. */
  REJECTED: "rejected",
};

let dbPromise = null;

/**
 * Open the database. IndexedDB is unavailable during server rendering and in
 * some private-browsing modes, so callers must handle a null return.
 */
export function getDb() {
  if (typeof window === "undefined" || !("indexedDB" in window)) return null;

  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE.QUEUE)) {
          // Keyed by clientUuid: the same identity the server deduplicates on,
          // so a record cannot be queued twice under two different keys.
          const queue = db.createObjectStore(STORE.QUEUE, { keyPath: "clientUuid" });
          queue.createIndex("by-status", "syncStatus");
          queue.createIndex("by-task", "taskId");
          queue.createIndex("by-project", "projectId");
          queue.createIndex("by-observed", "observedAt");
        }

        if (!db.objectStoreNames.contains(STORE.TASKS)) {
          const tasks = db.createObjectStore(STORE.TASKS, { keyPath: "id" });
          tasks.createIndex("by-project", "project_id");
          tasks.createIndex("by-status", "status");
        }

        if (!db.objectStoreNames.contains(STORE.REFERENCE)) {
          // Cache entries keyed as `${kind}:${projectId}`.
          db.createObjectStore(STORE.REFERENCE, { keyPath: "key" });
        }

        if (!db.objectStoreNames.contains(STORE.META)) {
          db.createObjectStore(STORE.META, { keyPath: "key" });
        }
      },
      blocked() {
        console.warn("[traffix] IndexedDB upgrade blocked by another open tab");
      },
    }).catch((error) => {
      // Storage may be blocked entirely. Reset so a later attempt can retry,
      // and let callers fall back to online-only operation.
      console.error("[traffix] could not open offline storage", error);
      dbPromise = null;
      return null;
    });
  }

  return dbPromise;
}

/** True when offline storage is usable in this browser session. */
export async function isOfflineStorageAvailable() {
  const db = await getDb();
  return Boolean(db);
}

/* -------------------------------------------------------------------------- */
/* Meta                                                                      */
/* -------------------------------------------------------------------------- */

export async function getMeta(key, fallback = null) {
  const db = await getDb();
  if (!db) return fallback;
  const row = await db.get(STORE.META, key);
  return row?.value ?? fallback;
}

export async function setMeta(key, value) {
  const db = await getDb();
  if (!db) return;
  await db.put(STORE.META, { key, value, updatedAt: new Date().toISOString() });
}

/**
 * Stable per-device identifier, generated once and reused.
 *
 * Recorded on every submission so a systematic problem (a miscalibrated clock,
 * a surveyor consistently mis-entering a field) can be traced to a device
 * during data review.
 */
export async function getDeviceId() {
  let id = await getMeta("deviceId");
  if (!id) {
    id = globalThis.crypto?.randomUUID?.() ?? `dev-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await setMeta("deviceId", id);
  }
  return id;
}

/* -------------------------------------------------------------------------- */
/* Queue                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Write an observation to the local queue.
 *
 * This is the point at which the record becomes durable. It returns as soon as
 * the write completes; uploading is somebody else's job.
 */
export async function enqueueObservation(record) {
  const db = await getDb();
  if (!db) {
    throw new Error(
      "This device cannot store observations offline. Your browser is blocking local storage, which may happen in private browsing. Observations will have to be submitted while online."
    );
  }

  // Never overwrite a record the server has already accepted. Without this, a
  // double submit could resurrect a synced record as pending and upload it
  // again — the idempotency key would save us, but the queue would lie to the
  // surveyor about what is outstanding.
  const existing = await db.get(STORE.QUEUE, record.clientUuid);
  if (existing && existing.syncStatus === SYNC_STATUS.SYNCED) {
    return existing;
  }

  const row = {
    ...record,
    syncStatus: SYNC_STATUS.PENDING,
    attempts: existing?.attempts ?? 0,
    lastError: null,
    queuedAt: existing?.queuedAt ?? new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  await db.put(STORE.QUEUE, row);
  return row;
}

/** Fetch one queued record. */
export async function getQueuedObservation(clientUuid) {
  const db = await getDb();
  if (!db) return null;
  return (await db.get(STORE.QUEUE, clientUuid)) ?? null;
}

/**
 * Records awaiting upload, oldest observation first.
 *
 * Ordering by `observedAt` rather than queue time means a load profile uploads
 * in the sequence it was collected, which keeps the server-side stop-sequence
 * checks meaningful.
 */
export async function getPendingObservations({ limit = 100 } = {}) {
  const db = await getDb();
  if (!db) return [];

  const all = await db.getAll(STORE.QUEUE);
  return all
    .filter(
      (r) =>
        r.syncStatus === SYNC_STATUS.PENDING ||
        r.syncStatus === SYNC_STATUS.FAILED ||
        // A record stuck in SYNCING means the tab closed mid-upload. Retrying
        // is safe because submission is idempotent.
        r.syncStatus === SYNC_STATUS.SYNCING
    )
    .sort((a, b) => String(a.observedAt).localeCompare(String(b.observedAt)))
    .slice(0, limit);
}

/** Records the server refused, which need the surveyor to correct them. */
export async function getRejectedObservations() {
  const db = await getDb();
  if (!db) return [];
  const all = await db.getAll(STORE.QUEUE);
  return all.filter((r) => r.syncStatus === SYNC_STATUS.REJECTED);
}

/** Everything in the queue, newest observation first, for the history view. */
export async function getAllQueued({ projectId = null, limit = 200 } = {}) {
  const db = await getDb();
  if (!db) return [];
  const all = await db.getAll(STORE.QUEUE);
  return all
    .filter((r) => !projectId || r.projectId === projectId)
    .sort((a, b) => String(b.observedAt).localeCompare(String(a.observedAt)))
    .slice(0, limit);
}

/** Update the sync state of a queued record. */
export async function markObservation(clientUuid, patch) {
  const db = await getDb();
  if (!db) return null;

  const existing = await db.get(STORE.QUEUE, clientUuid);
  if (!existing) return null;

  const updated = { ...existing, ...patch, updatedAt: new Date().toISOString() };
  await db.put(STORE.QUEUE, updated);
  return updated;
}

/**
 * Remove synced records older than `olderThanDays`.
 *
 * Successful submissions are kept for a while so the surveyor can see their
 * own recent work offline, then pruned to bound storage growth. Nothing that
 * has not been confirmed by the server is ever removed — pending, failed and
 * rejected records stay until they are resolved.
 */
export async function pruneSynced({ olderThanDays = 14 } = {}) {
  const db = await getDb();
  if (!db) return 0;

  const cutoff = Date.now() - olderThanDays * 24 * 60 * 60 * 1000;
  const all = await db.getAll(STORE.QUEUE);
  let removed = 0;

  const tx = db.transaction(STORE.QUEUE, "readwrite");
  for (const row of all) {
    if (row.syncStatus !== SYNC_STATUS.SYNCED) continue;
    const syncedAt = new Date(row.syncedAt ?? row.updatedAt ?? 0).getTime();
    if (syncedAt && syncedAt < cutoff) {
      await tx.store.delete(row.clientUuid);
      removed += 1;
    }
  }
  await tx.done;
  return removed;
}

/**
 * Delete a queued record.
 *
 * Only permitted for records that have not been accepted by the server, and
 * only on explicit instruction from the surveyor (discarding a draft they
 * started by mistake). Synced records are kept: they are the local copy of
 * submitted data.
 */
export async function discardQueued(clientUuid) {
  const db = await getDb();
  if (!db) return false;

  const row = await db.get(STORE.QUEUE, clientUuid);
  if (!row) return false;
  if (row.syncStatus === SYNC_STATUS.SYNCED) return false;

  await db.delete(STORE.QUEUE, clientUuid);
  return true;
}

/** Counts by sync state, for the status indicator. */
export async function getQueueSummary(projectId = null) {
  const db = await getDb();
  if (!db) {
    return { available: false, pending: 0, failed: 0, rejected: 0, synced: 0, total: 0 };
  }

  const all = await db.getAll(STORE.QUEUE);
  const rows = projectId ? all.filter((r) => r.projectId === projectId) : all;

  return {
    available: true,
    pending: rows.filter(
      (r) => r.syncStatus === SYNC_STATUS.PENDING || r.syncStatus === SYNC_STATUS.SYNCING
    ).length,
    failed: rows.filter((r) => r.syncStatus === SYNC_STATUS.FAILED).length,
    rejected: rows.filter((r) => r.syncStatus === SYNC_STATUS.REJECTED).length,
    synced: rows.filter((r) => r.syncStatus === SYNC_STATUS.SYNCED).length,
    total: rows.length,
  };
}

/* -------------------------------------------------------------------------- */
/* Tasks and reference data                                                  */
/* -------------------------------------------------------------------------- */

/** Cache the surveyor's tasks so they open without a connection. */
export async function cacheTasks(tasks = []) {
  const db = await getDb();
  if (!db) return;
  const tx = db.transaction(STORE.TASKS, "readwrite");
  for (const task of tasks) {
    await tx.store.put(task);
  }
  await tx.done;
  await setMeta("tasksCachedAt", new Date().toISOString());
}

export async function getCachedTasks(projectId = null) {
  const db = await getDb();
  if (!db) return [];
  const all = await db.getAll(STORE.TASKS);
  return projectId ? all.filter((t) => t.project_id === projectId) : all;
}

export async function getCachedTask(taskId) {
  const db = await getDb();
  if (!db) return null;
  return (await db.get(STORE.TASKS, taskId)) ?? null;
}

/**
 * Cache reference data needed to render a form offline: the instrument and its
 * questions, the route's stops, the project's zones.
 */
export async function cacheReference(kind, projectId, data) {
  const db = await getDb();
  if (!db) return;
  await db.put(STORE.REFERENCE, {
    key: `${kind}:${projectId}`,
    kind,
    projectId,
    data,
    cachedAt: new Date().toISOString(),
  });
}

export async function getCachedReference(kind, projectId) {
  const db = await getDb();
  if (!db) return null;
  const row = await db.get(STORE.REFERENCE, `${kind}:${projectId}`);
  return row ?? null;
}

/** Clear all local data. Used when signing out on a shared device. */
export async function clearAllLocalData() {
  const db = await getDb();
  if (!db) return;
  for (const store of Object.values(STORE)) {
    await db.clear(store);
  }
}

/**
 * Count records that would be lost by clearing storage, so the surveyor can be
 * warned before signing out with unsynced work.
 */
export async function countUnsyncedForSignOut() {
  const summary = await getQueueSummary();
  return summary.pending + summary.failed + summary.rejected;
}
