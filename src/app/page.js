import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  ClipboardList,
  Database,
  LineChart,
  Map as MapIcon,
  Route as RouteIcon,
  WifiOff,
} from "lucide-react";

import { getCurrentUser } from "@/lib/auth/guards.js";
import { isSupabaseConfigured } from "@/lib/supabase/config.js";
import { TraffixLogo } from "@/components/layout/brand.js";
import { Alert, LinkButton } from "@/components/ui/index.js";

export const metadata = {
  title: "Traffix — From Field Data to Engineering Decisions",
};

/**
 * Landing page.
 *
 * A signed-in user goes straight to their dashboard. Everyone else sees what
 * the platform does, and — when the database is not yet connected — exactly
 * what to configure.
 */
export default async function HomePage() {
  const configured = isSupabaseConfigured();

  if (configured) {
    const user = await getCurrentUser();
    if (user) redirect("/overview");
  }

  return (
    <div className="min-h-screen bg-surface">
      {/* Header */}
      <header className="border-b border-border-subtle">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <TraffixLogo />
          <nav className="flex items-center gap-2">
            <LinkButton href="/login" variant="ghost" size="sm">
              Sign in
            </LinkButton>
            <LinkButton href="/signup" variant="primary" size="sm">
              Create account
            </LinkButton>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
        {!configured ? (
          <Alert tone="warning" title="Setup required" className="mb-10">
            <p>
              Traffix is running without a database connection, so you are
              seeing the interface only. To use the platform, create a Supabase
              project, copy <code className="font-mono">.env.example</code> to{" "}
              <code className="font-mono">.env.local</code>, add your project
              URL and anon key, run the migrations in{" "}
              <code className="font-mono">supabase/migrations/</code>, and
              restart the development server.
            </p>
            <p className="mt-2">
              <Link
                href="/setup"
                className="font-medium text-amber-900 underline underline-offset-2"
              >
                Open the setup guide
              </Link>
            </p>
          </Alert>
        ) : null}

        {/* Hero */}
        <section className="max-w-3xl">
          <p className="text-data-sm font-semibold uppercase tracking-wide text-engineering-600">
            Transportation Engineering &amp; Intelligence Platform
          </p>
          <h1 className="mt-3 text-4xl font-semibold leading-tight tracking-tight text-navy-900 sm:text-5xl">
            From field data to engineering decisions.
          </h1>
          <p className="mt-5 text-base leading-relaxed text-ink-600">
            Traffix connects the whole transportation study workflow: design the
            survey, deploy the teams, collect observations offline, manage data
            quality, run the engineering analysis, map the network, compare
            scenarios, and produce the technical report — in one environment,
            with every derived figure traceable back to the observations that
            produced it.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <LinkButton href="/signup" variant="primary" size="lg">
              Get started
              <ArrowRight className="size-4" aria-hidden />
            </LinkButton>
            <LinkButton href="/login" variant="secondary" size="lg">
              Sign in
            </LinkButton>
          </div>
        </section>

        {/* Capabilities */}
        <section className="mt-16">
          <h2 className="text-lg font-semibold text-navy-900">
            What the platform does
          </h2>
          <div className="mt-5 grid gap-px overflow-hidden rounded-panel border border-border-subtle bg-border-subtle sm:grid-cols-2 lg:grid-cols-3">
            {CAPABILITIES.map((c) => (
              <div key={c.title} className="bg-surface p-5">
                <c.icon className="size-5 text-engineering-600" aria-hidden />
                <h3 className="mt-3 text-sm font-semibold text-navy-900">
                  {c.title}
                </h3>
                <p className="mt-1.5 text-data-sm leading-relaxed text-ink-600">
                  {c.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Engineering principles — the product's actual differentiator */}
        <section className="mt-16 rounded-panel border border-border-subtle bg-surface-sunken p-6 sm:p-8">
          <h2 className="text-lg font-semibold text-navy-900">
            How Traffix treats engineering data
          </h2>
          <p className="mt-2 max-w-3xl text-data-sm leading-relaxed text-ink-600">
            These are design rules, enforced in the calculation layer rather
            than left to the user to remember.
          </p>
          <dl className="mt-6 grid gap-6 sm:grid-cols-2">
            {PRINCIPLES.map((p) => (
              <div key={p.title}>
                <dt className="text-data-sm font-semibold text-navy-900">
                  {p.title}
                </dt>
                <dd className="mt-1 text-data-sm leading-relaxed text-ink-600">
                  {p.body}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        {/* First deployment */}
        <section className="mt-16">
          <h2 className="text-lg font-semibold text-navy-900">First deployment</h2>
          <p className="mt-2 max-w-3xl text-data-sm leading-relaxed text-ink-600">
            Traffix is being deployed initially to support the Kanogo–Nyabugogo
            Corridor Transit Study — an empirical field study of passenger
            demand and the operational viability of rerouting services via the
            upper road (DBL), covering routes 102, 214, 212, 206 and 419. The
            platform organises five survey groups, their route assignments,
            fieldwork tasks, data review and the final technical report.
          </p>
        </section>
      </main>

      <footer className="border-t border-border-subtle">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
          <p className="text-data-xs text-ink-500">
            Traffix — Transportation Engineering, Research and Intelligence
            Platform.
          </p>
        </div>
      </footer>
    </div>
  );
}

const CAPABILITIES = [
  {
    icon: ClipboardList,
    title: "Configurable survey design",
    description:
      "Build boarding and alighting counts, origin-destination interviews, speed-delay runs and traffic counts from configurable question sets. Survey questions are data, not code.",
  },
  {
    icon: WifiOff,
    title: "Offline field collection",
    description:
      "A progressive web app that keeps working with no connection. Observations are stored on the device and synchronised when a signal returns, with duplicate-safe submission.",
  },
  {
    icon: Database,
    title: "Data quality management",
    description:
      "Automatic checks for missing, contradictory and implausible values. Raw submissions are never silently altered; corrections are logged against the original value.",
  },
  {
    icon: LineChart,
    title: "Engineering analysis",
    description:
      "Passenger demand, load profiles, OD matrices, journey time and delay, traffic volumes and route performance — each with documented method, units and assumptions.",
  },
  {
    icon: MapIcon,
    title: "Integrated GIS",
    description:
      "Routes, stops, alignments, catchments and zones on an interactive map backed by PostGIS, connected to the project data rather than a separate map page.",
  },
  {
    icon: RouteIcon,
    title: "Scenario evaluation",
    description:
      "Compare a baseline against alternative alignments on demand, access, journey time and walking penalties, with the trade-offs stated rather than reduced to one score.",
  },
];

const PRINCIPLES = [
  {
    title: "An incomplete calculation is never shown as a complete measurement",
    body: "Every result carries a confidence level, the limitations detected while computing it, and the assumptions it depends on. Where the data cannot support a figure, Traffix says so instead of filling the gap.",
  },
  {
    title: "Missing data is not zero",
    body: "An unanswered count and a count of zero are different facts and are stored differently. Charts and tables show a missing value as a dash, because a dashboard of zeroes reads as a finding.",
  },
  {
    title: "Initial passenger load is not assumed",
    body: "A load profile needs the load a vehicle was already carrying. Where a ride check began mid-route and that was not recorded, the profile is reported as relative and the peak as a lower bound.",
  },
  {
    title: "Straight-line catchments are not walking distances",
    body: "Stop catchments are Euclidean buffers and are labelled as such everywhere they appear. Describing them as walking isochrones would overstate access, particularly across a corridor with a steep grade separation.",
  },
  {
    title: "No invented reference values",
    body: "Free-flow speeds, vehicle capacities and sampling weights are only used when someone supplies and attributes them. Delay against a reference speed is simply absent until a sourced value exists.",
  },
  {
    title: "Results trace back to their sources",
    body: "Each analysis run records its filters, its method version and the identifiers of every observation behind it, so a number in a report can be followed back to the field records that produced it.",
  },
];
