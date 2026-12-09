import { QueueView } from "./queue-view.js";

export const metadata = { title: "Sync queue" };

/**
 * Sync queue.
 *
 * The screen a surveyor opens to answer "has my work actually gone?". It reads
 * entirely from IndexedDB, so it works offline — which is precisely when the
 * question matters most.
 */
export default function QueuePage() {
  return <QueueView />;
}
