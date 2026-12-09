import Link from "next/link";
import { CloudOff } from "lucide-react";

export const metadata = { title: "Offline" };

/**
 * Offline fallback, precached by the service worker.
 *
 * Reached when a navigation misses both the network and the cache. Its job is
 * to reassure: work already recorded is safe in IndexedDB regardless of what
 * this page says.
 */
export default function OfflinePage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-sunken px-5 py-10">
      <div className="max-w-sm text-center">
        <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
          <CloudOff className="size-6" aria-hidden />
        </span>

        <h1 className="mt-4 text-lg font-semibold text-navy-900">You are offline</h1>

        <p className="mt-2 text-data-sm leading-relaxed text-ink-600">
          This page has not been saved for offline use. Open it once while you
          have a connection and it will stay available afterwards.
        </p>

        <p className="mt-3 rounded-panel border border-moss-200 bg-moss-50 px-3.5 py-3 text-data-sm leading-relaxed text-moss-800">
          Any observations you have already recorded are safe on this device.
          They will upload automatically when a signal returns.
        </p>

        <div className="mt-5 flex flex-col gap-2">
          <Link
            href="/field"
            className="flex h-12 items-center justify-center rounded-control bg-engineering-600 text-sm font-semibold text-white"
          >
            My fieldwork
          </Link>
          <Link
            href="/field/queue"
            className="flex h-12 items-center justify-center rounded-control border border-border-strong bg-surface text-sm font-medium text-ink-700"
          >
            Check the sync queue
          </Link>
        </div>
      </div>
    </div>
  );
}
