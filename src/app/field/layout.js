import Link from "next/link";
import { ArrowLeft, ListChecks } from "lucide-react";

import { requireUser } from "@/lib/auth/guards.js";
import { isSupabaseConfigured } from "@/lib/supabase/config.js";
import { SetupNotice } from "@/components/layout/setup-notice.js";
import { FieldProvider } from "@/components/field/offline-provider.js";
import { FieldStatusBar } from "@/components/field/status-bar.js";
import { TraffixMark } from "@/components/layout/brand.js";

export const metadata = {
  title: "Field collection",
  description: "Record transportation survey observations, online or offline.",
};

/**
 * Field collection layout.
 *
 * Mobile-first and deliberately spare: a surveyor needs their task, the form
 * and the sync status, and nothing else competing for the screen. The main
 * application navigation is absent here by design.
 */
export default async function FieldLayout({ children }) {
  if (!isSupabaseConfigured()) {
    return <SetupNotice />;
  }

  await requireUser("/field");

  return (
    <FieldProvider>
      <div className="flex min-h-screen flex-col bg-surface-sunken">
        {/* Header */}
        <header className="sticky top-0 z-30 border-b border-border-subtle bg-navy-900">
          <div className="flex h-14 items-center gap-3 px-4">
            <Link
              href="/overview"
              className="-ml-1 rounded-control p-1.5 text-navy-300 hover:bg-navy-800 hover:text-white"
              aria-label="Leave field mode"
            >
              <ArrowLeft className="size-5" aria-hidden />
            </Link>

            <div className="flex min-w-0 flex-1 items-center gap-2">
              <TraffixMark className="size-5 shrink-0 text-engineering-300" />
              <span className="truncate text-sm font-semibold text-white">
                Field collection
              </span>
            </div>

            <Link
              href="/field/queue"
              className="rounded-control p-1.5 text-navy-300 hover:bg-navy-800 hover:text-white"
              aria-label="Sync queue"
            >
              <ListChecks className="size-5" aria-hidden />
            </Link>
          </div>

          <FieldStatusBar />
        </header>

        <main className="flex-1">{children}</main>
      </div>
    </FieldProvider>
  );
}
