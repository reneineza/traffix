import Link from "next/link";
import { Database } from "lucide-react";

import { TraffixLogo } from "./brand.js";
import { Alert, LinkButton } from "@/components/ui/index.js";
import { SETUP_MESSAGE } from "@/lib/supabase/config.js";

/**
 * Shown in place of a data-backed page when Supabase is not configured.
 *
 * This is deliberately a full, explanatory screen rather than a thrown error.
 * Someone evaluating Traffix should be able to browse the interface before
 * standing up a database, and someone who has misconfigured their environment
 * should be told which variable is missing rather than shown a stack trace.
 */
export function SetupNotice() {
  return (
    <div className="flex min-h-screen flex-col bg-surface-sunken">
      <header className="border-b border-border-subtle bg-surface">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4 sm:px-6">
          <Link href="/">
            <TraffixLogo />
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-12 sm:px-6">
        <div className="flex size-12 items-center justify-center rounded-panel bg-engineering-50 text-engineering-600">
          <Database className="size-6" aria-hidden />
        </div>

        <h1 className="mt-5 text-2xl font-semibold tracking-tight text-navy-900">
          Connect a database to continue
        </h1>
        <p className="mt-3 max-w-xl text-data-sm leading-relaxed text-ink-600">
          {SETUP_MESSAGE}
        </p>

        <Alert tone="info" className="mt-6">
          The interface is browsable without a database: navigation, layouts and
          empty states all render. Only pages that read or write project data
          need the connection.
        </Alert>

        <div className="mt-7 flex flex-wrap gap-3">
          <LinkButton href="/setup" variant="primary" size="lg">
            Open the setup guide
          </LinkButton>
          <LinkButton href="/" variant="secondary" size="lg">
            Back to home
          </LinkButton>
        </div>
      </main>
    </div>
  );
}
