# Traffix

**Transportation Engineering, Research and Intelligence Platform**

*From Field Data to Engineering Decisions.*

Traffix connects the whole transportation study workflow: design the survey,
deploy the teams, collect observations offline, manage data quality, run the
engineering analysis, map the network, compare scenarios, and produce the
technical report — in one environment, with every derived figure traceable
back to the observations that produced it.

---

## What makes this different from a dashboard

Six rules are enforced in the calculation layer rather than left to the user
to remember. They are the reason the platform exists.

**An incomplete calculation is never presented as a complete measurement.**
Every analysis returns a confidence level (`measured`, `partial`, `estimated`,
`insufficient`), the limitations detected while computing it, and the
assumptions it depends on. The interface renders a metric together with its
qualifier; it has no way to show one without the other.

**Missing data is not zero.** An unanswered count and a count of zero are
stored differently and treated differently. Charts leave a gap rather than
drawing a line to zero, and tables show an em dash. A dashboard of zeroes
reads as a finding, which is exactly the misreading to avoid.

**Initial passenger load is not assumed.** The load profile recurrence
`L(i) = L(i-1) + B(i) − A(i)` needs a starting value. Where a ride check began
mid-route and the arriving load was not recorded, Traffix reports a *relative*
profile and a peak that is a *lower bound* — it does not quietly substitute
zero, because that would understate every load downstream and misstate the
figure that sizes the fleet.

**Straight-line catchments are not walking distances.** Stop catchments are
Euclidean buffers, labelled as such in the UI, the exports and the reports. On
a corridor where the upper and lower roads are separated by a steep grade,
describing a 400 m circle as a 400 m walk would materially overstate access.

**No invented reference values.** Free-flow speeds, vehicle capacities and
sampling weights are used only when someone supplies and attributes them.
Delay against a reference speed is simply absent until a sourced value exists.

**Results trace back to their sources.** Each analysis run records its filters,
its method version and the identifiers of every observation behind it, so a
number in a report can be followed back to the field records that produced it.

---

## Technology

| Layer | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router), React 19 |
| Language | JavaScript throughout — no TypeScript |
| Styling | Tailwind CSS v4, CSS-based design tokens |
| Database | Supabase (PostgreSQL + PostGIS) |
| Auth | Supabase Auth with Row Level Security |
| Mapping | Leaflet + React Leaflet, OpenStreetMap tiles (provider configurable) |
| Charts | Recharts |
| Offline | Progressive Web App — service worker, IndexedDB, sync queue |
| Files | CSV, XLSX, PDF, DOCX, GeoJSON |
| Tests | Vitest |

---

## Getting started

### 1. Install

```bash
npm install
```

### 2. Create a Supabase project

Sign in at [supabase.com/dashboard](https://supabase.com/dashboard) and create
a project. Choose the region closest to where fieldwork will happen, so survey
submissions have the lowest latency.

Then enable PostGIS: **Database → Extensions**, search for `postgis`, enable.
(The first migration also enables it, so this is belt and braces.)

### 3. Configure the environment

```bash
cp .env.example .env.local
```

Fill in the three values from **Project Settings → API**:

```
NEXT_PUBLIC_SUPABASE_URL=https://your-ref.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...
SUPABASE_SERVICE_ROLE_KEY=eyJ...
```

> The service role key bypasses Row Level Security. Keep it out of version
> control and never expose it through a `NEXT_PUBLIC_` variable. It is used
> only by privileged server routes.

Map tiles default to the public OpenStreetMap service. Every tile setting is
overridable, so the platform is never locked to one mapping vendor — see
`.env.example`.

### 4. Apply the migrations

In **filename order**. The first migration declares the enum types the later files
depend on, so order matters.

Either paste each file from `supabase/migrations/` into the SQL editor, or use
the CLI:

```bash
supabase link --project-ref your-ref
supabase db push
```

### 5. Run

```bash
npm run dev
```

Open <http://localhost:3000>, create your account, then create an
organisation and your first project.

> Traffix runs without a database connection — navigation, layouts and empty
> states all render, and data-backed pages show a setup notice. That means the
> interface can be reviewed before any infrastructure exists.

### 6. Load the corridor study (optional)

To set up the Kanogo–Nyabugogo Corridor Transit Study with its five survey
groups and route assignments, either choose that template in
**Projects → New project**, or edit `supabase/seed/kanogo_nyabugogo.sql`
(set `v_owner_email` to your account's address) and run it.

---

## Commands

| Command | Does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm test` | Run the test suite once |
| `npm run test:watch` | Tests in watch mode |
| `npm run test:coverage` | Tests with coverage over the engineering, survey and auth layers |

---

## Project layout

```
src/
  app/
    (auth)/              sign-in, sign-up, password reset
    (app)/               authenticated application shell
      overview/          cross-project dashboard
      projects/[id]/     project workspace
        network/         routes, alignments, stops, zones
        surveys/         instrument design and assignment
        fieldwork/       task monitoring
        gis/             map workspace
        data/            review, validation, correction
        analysis/        the engineering analyses
        scenarios/       baseline vs alternative comparison
        reports/         report builder and generation
        settings/        members, groups, survey periods
    field/               mobile-first offline collection (PWA)
    api/observations/    idempotent submission endpoint
    setup/               setup guide, reachable without auth
  components/
    ui/                  design-system primitives
    layout/              shell, navigation, branding
    charts/              Recharts wrappers
    map/                 Leaflet components
    field/               field-specific components
  lib/
    engineering/         the calculation engine — pure, tested, no React
    survey/              configurable instrument schema and validation
    offline/             IndexedDB storage and the sync queue
    auth/                permission model and server guards
    data/                queries, analysis runner, report builder, templates
    export/              CSV, XLSX, PDF, DOCX, GeoJSON
    supabase/            browser, server, admin and proxy clients
  proxy.js               session refresh (Next.js 16 renamed middleware → proxy)

supabase/
  migrations/            0001–0009, applied in order
  seed/                  the Kanogo–Nyabugogo corridor study
```

---

## Documentation

| File | Covers |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System design, data flow, authorisation model |
| [ENGINEERING_METHODOLOGY.md](ENGINEERING_METHODOLOGY.md) | Every calculation: formula, units, assumptions, limitations |
| [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) | What is built, what is not, known limitations, next steps |

---

## Testing

```bash
npm test
```

241 tests covering the engineering calculations, survey validation and the
permission model. The calculation modules are pure JavaScript with no React,
Supabase or DOM dependency, which is what makes them verifiable in isolation.

Worked examples are used where a figure can be checked by hand — a 1000 m
segment in 120 s is 30 km/h; a 15-minute count of 120 vehicles is 480 veh/h;
a four-interval peak hour of 480 vehicles with a 150-vehicle busiest quarter
gives a peak hour factor of 0.8.

---

## Deployment

The application is a standard Next.js build and deploys to any host that runs
Node.js.

Set the same environment variables on the host. Set `NEXT_PUBLIC_SITE_URL` to
the public origin so password-reset links resolve correctly.

```bash
npm run build
npm start
```

**Serve over HTTPS.** The service worker, geolocation and IndexedDB all
require a secure context; without one, offline fieldwork will not work.

---

## Field use

The collection interface lives at `/field` and installs as a progressive web
app. On a phone, open it in the browser and choose **Add to Home Screen**.

Open each assigned task once while online — that caches the task and its
survey instrument, after which the screen keeps working with no signal.

Observations are written to IndexedDB before anything is sent. The surveyor is
told their record is **saved**; whether it has **uploaded** is reported
separately, because those are different facts. A failed upload is retried with
exponential backoff and is never discarded. Each record carries a
device-generated identifier that the server treats as an idempotency key, so a
retry after an ambiguous failure cannot create a duplicate.

---

## Licence

Not yet determined.
