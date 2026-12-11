import Link from "next/link";
import { CheckCircle2, Circle } from "lucide-react";

import { isSupabaseConfigured } from "@/lib/supabase/config.js";
import { hasAdminCredentials } from "@/lib/supabase/admin.js";
import { TraffixLogo } from "@/components/layout/brand.js";
import { Alert, Panel, PanelBody, PanelHeader, PanelTitle } from "@/components/ui/index.js";

export const metadata = { title: "Setup" };

/**
 * Setup guide.
 *
 * Reports what is configured and what is not, and gives the exact steps for
 * the rest. This page is deliberately reachable without authentication —
 * someone whose database is not yet connected cannot sign in to read it.
 */
export default function SetupPage() {
  const supabaseReady = isSupabaseConfigured();
  const adminReady = hasAdminCredentials();

  return (
    <div className="min-h-screen bg-surface-sunken">
      <header className="border-b border-border-subtle bg-surface">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4 sm:px-6">
          <Link href="/">
            <TraffixLogo />
          </Link>
          <Link
            href="/"
            className="text-data-sm font-medium text-engineering-600 underline underline-offset-2"
          >
            Back to home
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <h1 className="text-2xl font-semibold tracking-tight text-navy-900">
          Setting up Traffix
        </h1>
        <p className="mt-2 max-w-2xl text-data-sm leading-relaxed text-ink-600">
          Traffix needs a Supabase project with PostGIS for its database,
          authentication and file storage. These steps take about ten minutes.
        </p>

        {/* Status */}
        <Panel className="mt-7">
          <PanelHeader>
            <PanelTitle>Current status</PanelTitle>
          </PanelHeader>
          <PanelBody className="space-y-2.5">
            <StatusLine
              ready={supabaseReady}
              label="Supabase connection"
              readyText="Project URL and anon key are configured."
              missingText="NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are not set."
            />
            <StatusLine
              ready={adminReady}
              label="Privileged operations"
              readyText="Service role key is configured. Member invitations are available."
              missingText="SUPABASE_SERVICE_ROLE_KEY is not set. Everything works except inviting people who do not yet have an account."
              optional
            />
          </PanelBody>
        </Panel>

        {!supabaseReady ? (
          <Alert tone="info" className="mt-5">
            The interface is fully browsable without a database — navigation,
            layouts and empty states all render. Data-backed pages show a setup
            notice until the connection is configured.
          </Alert>
        ) : null}

        {/* Steps */}
        <div className="mt-8 space-y-5">
          <Step n={1} title="Create a Supabase project">
            <p>
              Sign in at{" "}
              <a
                href="https://supabase.com/dashboard"
                target="_blank"
                rel="noreferrer noopener"
                className="font-medium text-engineering-600 underline underline-offset-2"
              >
                supabase.com/dashboard
              </a>{" "}
              and create a new project. Choose the region closest to where
              fieldwork will happen, so that survey submissions have the lowest
              latency.
            </p>
          </Step>

          <Step n={2} title="Enable the PostGIS extension">
            <p>
              In the Supabase dashboard, go to{" "}
              <strong>Database → Extensions</strong>, search for{" "}
              <code className="font-mono text-data-xs">postgis</code> and enable
              it. Traffix stores routes, stops and study areas as PostGIS
              geometry, and uses spatial indexes for map queries. The first
              migration also enables it, so this step is belt and braces.
            </p>
          </Step>

          <Step n={3} title="Add your credentials">
            <p>
              Copy <code className="font-mono text-data-xs">.env.example</code>{" "}
              to <code className="font-mono text-data-xs">.env.local</code> and
              fill in the three values from{" "}
              <strong>Project Settings → API</strong>:
            </p>
            <pre className="scroll-thin mt-3 overflow-x-auto rounded-control border border-border-subtle bg-navy-900 px-3 py-2.5 font-mono text-data-xs leading-relaxed text-navy-100">
{`NEXT_PUBLIC_SUPABASE_URL=https://your-ref.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...
SUPABASE_SERVICE_ROLE_KEY=eyJ...`}
            </pre>
            <p className="mt-3">
              The service role key bypasses Row Level Security. Keep it out of
              version control and never expose it through a{" "}
              <code className="font-mono text-data-xs">NEXT_PUBLIC_</code>{" "}
              variable.
            </p>
          </Step>

          <Step n={4} title="Apply the migrations">
            <p>
              The schema lives in{" "}
              <code className="font-mono text-data-xs">supabase/migrations/</code>.
              Files are named with the Supabase timestamp convention, and
              filename order is apply order &mdash; the first migration declares
              the enum types every later file depends on.
            </p>
            <p className="mt-3">
              <strong>If you have connected this repository</strong> under
              Supabase &rarr; Settings &rarr; Integrations &rarr; GitHub, with
              &ldquo;Deploy to production&rdquo; enabled, migrations are applied
              automatically when you push to the configured production branch.
              Check the result under Database &rarr; Migrations.
            </p>
            <p className="mt-3">
              <strong>Otherwise</strong>, apply them with the CLI, or paste each
              file into the SQL editor in filename order:
            </p>
            <pre className="scroll-thin mt-3 overflow-x-auto rounded-control border border-border-subtle bg-navy-900 px-3 py-2.5 font-mono text-data-xs leading-relaxed text-navy-100">
{`supabase link --project-ref your-ref
supabase db push`}
            </pre>
          </Step>

          <Step n={5} title="Restart and create your account">
            <p>
              Stop and restart the development server so the new environment
              variables are picked up, then{" "}
              <Link
                href="/signup"
                className="font-medium text-engineering-600 underline underline-offset-2"
              >
                create your account
              </Link>
              . The first account becomes the organisation administrator when
              you create an organisation.
            </p>
          </Step>

          <Step n={6} title="Load the corridor study (optional)">
            <p>
              To set up the Kanogo–Nyabugogo Corridor Transit Study with its
              five survey groups and route assignments, run{" "}
              <code className="font-mono text-data-xs">
                supabase/seed/kanogo_nyabugogo.sql
              </code>{" "}
              after creating your organisation, or use{" "}
              <strong>Projects → New project → From template</strong> in the
              application.
            </p>
          </Step>
        </div>

        <Alert tone="neutral" className="mt-8" title="A note on demonstration data">
          Traffix ships with no survey observations. Route and stop records
          created from the corridor template are a starting structure to be
          verified during reconnaissance, not measured field data. Anything
          generated for demonstration is labelled as such in the interface.
        </Alert>
      </main>
    </div>
  );
}

function StatusLine({ ready, label, readyText, missingText, optional = false }) {
  const Icon = ready ? CheckCircle2 : Circle;
  return (
    <div className="flex items-start gap-2.5">
      <Icon
        className={`mt-0.5 size-4 shrink-0 ${ready ? "text-moss-500" : "text-ink-400"}`}
        aria-hidden
      />
      <div className="min-w-0">
        <p className="text-data-sm font-medium text-navy-900">
          {label}
          {optional && !ready ? (
            <span className="ml-1.5 font-normal text-ink-500">(optional)</span>
          ) : null}
        </p>
        <p className="mt-0.5 text-data-sm leading-relaxed text-ink-600">
          {ready ? readyText : missingText}
        </p>
      </div>
    </div>
  );
}

function Step({ n, title, children }) {
  return (
    <Panel>
      <PanelBody>
        <div className="flex gap-3.5">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-engineering-600 text-data-sm font-semibold text-white">
            {n}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-navy-900">{title}</h2>
            <div className="mt-1.5 space-y-1 text-data-sm leading-relaxed text-ink-600">
              {children}
            </div>
          </div>
        </div>
      </PanelBody>
    </Panel>
  );
}
