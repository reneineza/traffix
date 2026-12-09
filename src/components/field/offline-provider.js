"use client";

/**
 * Field runtime: connectivity state, the sync queue, and service worker
 * registration.
 *
 * Shared through context so every field screen can show the same queue counts
 * and the same connectivity state, rather than each polling independently.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";

import { getQueueSummary, isOfflineStorageAvailable } from "@/lib/offline/db.js";
import { forceSyncNow, startAutoSync, syncPending } from "@/lib/offline/sync.js";

const FieldContext = createContext(null);

export function useField() {
  const ctx = useContext(FieldContext);
  if (!ctx) {
    throw new Error("useField must be used inside FieldProvider");
  }
  return ctx;
}

/**
 * Connectivity, read through `useSyncExternalStore`.
 *
 * `navigator.onLine` is external, mutable state owned by the browser, which is
 * exactly what this hook is for: it subscribes without an effect, and returns
 * the correct value on the very first render rather than after a state update.
 * The server snapshot is `true` so the first paint does not flash an offline
 * banner at a user who is online.
 */
function subscribeToConnectivity(callback) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

const getOnlineSnapshot = () => navigator.onLine;
const getOnlineServerSnapshot = () => true;

export function FieldProvider({ children, projectId = null }) {
  const online = useSyncExternalStore(
    subscribeToConnectivity,
    getOnlineSnapshot,
    getOnlineServerSnapshot
  );

  const [storageAvailable, setStorageAvailable] = useState(true);
  const [summary, setSummary] = useState({
    available: true,
    pending: 0,
    failed: 0,
    rejected: 0,
    synced: 0,
    total: 0,
  });
  const [syncing, setSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState(null);

  const refresh = useCallback(async () => {
    const next = await getQueueSummary(projectId);
    setSummary(next);
    return next;
  }, [projectId]);

  /* --- Storage availability ---------------------------------------------- */
  useEffect(() => {
    isOfflineStorageAvailable().then((ok) => {
      setStorageAvailable(ok);
      if (ok) refresh();
    });
  }, [refresh]);

  /* --- Service worker ----------------------------------------------------- */
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    // Registered after load so it never competes with the first paint for
    // bandwidth on a slow connection.
    const register = () => {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .catch((error) => {
          // A failed registration is not fatal: the app still works online,
          // and IndexedDB still protects submitted data.
          console.warn("[traffix] service worker registration failed", error);
        });
    };

    if (document.readyState === "complete") register();
    else window.addEventListener("load", register);

    // The worker asks open pages to flush the queue when background sync fires.
    const onMessage = (event) => {
      if (event.data?.type === "TRAFFIX_SYNC_REQUEST") {
        syncPending().then(() => refresh());
      }
    };
    navigator.serviceWorker.addEventListener("message", onMessage);

    return () => {
      window.removeEventListener("load", register);
      navigator.serviceWorker.removeEventListener("message", onMessage);
    };
  }, [refresh]);

  /* --- Automatic sync ----------------------------------------------------- */
  useEffect(() => {
    if (!storageAvailable) return undefined;

    const stop = startAutoSync({
      onSync: () => {
        setLastSyncAt(new Date().toISOString());
        refresh();
      },
    });
    return stop;
  }, [storageAvailable, refresh]);

  /* --- Manual sync -------------------------------------------------------- */
  const syncNow = useCallback(async () => {
    setSyncing(true);
    try {
      const stats = await forceSyncNow();
      setLastSyncAt(new Date().toISOString());
      await refresh();
      return stats;
    } finally {
      setSyncing(false);
    }
  }, [refresh]);

  const value = useMemo(
    () => ({
      online,
      storageAvailable,
      summary,
      syncing,
      lastSyncAt,
      refresh,
      syncNow,
      projectId,
      // Work that exists only on this device.
      hasUnsyncedWork: summary.pending > 0 || summary.failed > 0 || summary.rejected > 0,
    }),
    [online, storageAvailable, summary, syncing, lastSyncAt, refresh, syncNow, projectId]
  );

  return <FieldContext.Provider value={value}>{children}</FieldContext.Provider>;
}
