"use client";

/**
 * Caches the surveyor's tasks and reference data into IndexedDB.
 *
 * Renders nothing. Its job is to make the current server-rendered data
 * available offline, so a surveyor who opened the app once with a connection
 * can still open a task and record against the right stops after losing
 * signal.
 */

import { useEffect } from "react";
import { cacheReference, cacheTasks } from "@/lib/offline/db.js";

export function TaskCacheSync({ tasks = [], reference = null }) {
  useEffect(() => {
    if (tasks.length > 0) {
      cacheTasks(tasks).catch((error) => {
        // Caching is an enhancement; failing it must not break the page.
        console.warn("[traffix] could not cache tasks", error);
      });
    }

    if (reference) {
      const { kind, projectId, data } = reference;
      cacheReference(kind, projectId, data).catch((error) => {
        console.warn("[traffix] could not cache reference data", error);
      });
    }
  }, [tasks, reference]);

  return null;
}
