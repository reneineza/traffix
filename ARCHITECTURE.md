# Architecture

How Traffix is put together, and why.

---

## Layers

```
┌─────────────────────────────────────────────────────────────┐
│ PRESENTATION                                                │
│ Next.js App Router · React Server Components by default     │
│ Client components only where state or Leaflet require it    │
│                                                             │
│   (auth)/      sign-in, sign-up, reset                      │
│   (app)/       authenticated shell, project workspace       │
│   field/       mobile-first offline collection (PWA)        │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────────┐
│ APPLICATION                                                 │
│ Server Actions · Route Handlers · guards                    │
│                                                             │
│   lib/auth/guards.js        page and route authorisation    │
│   lib/data/queries.js       read model                      │
│   lib/data/analysis-runner  assembles pools, runs, persists │
│   lib/data/report-builder   assembles report sections       │
│   lib/survey/validation.js  shared with client and server   │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────────┐
│ ENGINEERING INTELLIGENCE                                    │
│ Pure JavaScript. No React, no Supabase, no DOM.             │
│                                                             │
│   boarding-alighting · passenger-load · od-matrix           │
│   speed-delay · traffic-volume · accessibility              │
│   route-performance · scenario · units · geo · result       │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────────┐
│ DATA                                                        │
│ PostgreSQL + PostGIS · Row Level Security · Supabase Auth   │
│                                                             │
│   Typed observation tables · append-only correction log     │
│   Analysis runs with source-observation links · audit log   │
└─────────────────────────────────────────────────────────────┘
```

### Why the engineering layer is isolated

The calculation modules import nothing but each other. That is the single most
important structural decision in the codebase:

- They are **verifiable**. 241 tests exercise them directly, with worked
  examples that can be checked by hand.
- A **methodology change** is a change to one pure function, not to a query or
  a component.
- The same code runs on the server for a report, in a Route Handler, and in a
  test — so a figure in a PDF cannot diverge from the figure on screen.

Nothing in `src/lib/engineering/` knows a database exists. The analysis runner
(`src/lib/data/analysis-runner.js`) is the only bridge: it assembles the
observation pool, calls the pure function, and optionally persists the result.

---

## Authorisation

Three layers, in order of authority.

### 1. Row Level Security — the real boundary

The `rls_policies` migration. Every application table has RLS enabled
**and forced**, so policies apply to the table owner too. A mistake in a
server route cannot quietly read across tenants.

Policies resolve through `security definer` helper functions:

| Function | Answers |
| --- | --- |
| `is_platform_admin()` | Platform-wide administrator? |
| `is_org_admin(org)` | Administers this organisation? |
| `project_role_of(project)` | Effective role on this project |
| `has_project_access(project)` | Any access at all? |
| `can_manage_project(project)` | Full control? |
| `can_edit_network(project)` | May edit routes and stops? |
| `can_run_analysis(project)` | May run analyses and build reports? |
| `can_collect_data(project)` | May submit observations? |
| `sees_all_project_data(project)` | Whole dataset, or only own records? |

These exist for two reasons. **Recursion:** a policy on `project_members` that
queried `project_members` would recurse; a `security definer` function reads
with RLS bypassed, breaking the cycle. **Plan reuse:** they are `stable`, so
Postgres evaluates them once per statement rather than once per row.

An organisation administrator resolves to `project_manager` on every project
in their organisation, without needing an explicit membership row.

### 2. Server guards — clean failures

`src/lib/auth/guards.js`. These sit in front of RLS rather than replacing it:
RLS stops a user reading another project's rows, while the guards give a
redirect or a 403 instead of an empty result set, and let a page state plainly
why access was refused.

```js
const ctx = await requireProject(projectId, "network.edit");
// ctx.project, ctx.role, ctx.can("...")
```

For Route Handlers and Server Actions, `assertProjectCapability()` throws with
a status code instead of redirecting.

### 3. Permission model — what the interface offers

`src/lib/auth/permissions.js`. **Not an enforcement point.** It decides which
navigation items appear and whether a button is shown. Hiding a control is a
courtesy, not a security boundary.

Every capability declares `enforcedBy`, naming the SQL function behind it. A
test asserts that every capability has one, which makes a client-only
permission with no server rule obvious in review.

### Roles

| Role | Capability |
| --- | --- |
| Project Manager | Everything: configuration, teams, review, correction |
| Transportation Engineer | Network, instruments, analysis, reports. Not membership |
| Data Analyst | Analysis, scenarios, reports. Not network or survey design |
| Field Surveyor | Own tasks and own observations only |
| Viewer | Read only |

Correction of submitted data and deletion of observations are reserved to
project managers alone — tested explicitly.

---

## Data model

### Tenancy

```
organisation
  └── project                 ← the primary authorisation boundary
        ├── survey_groups ── group_members
        ├── project_members
        ├── routes ── route_alignments ── route_stops ── stops
        ├── zones, road_segments
        ├── survey_instruments ── survey_questions
        ├── survey_assignments ── fieldwork_tasks
        ├── survey_observations ──┬── boarding_alighting_observations
        │                         ├── od_observations
        │                         ├── speed_delay_observations
        │                         └── traffic_volume_observations
        ├── observation_corrections   (append-only)
        ├── survey_validation_issues
        ├── scenarios ── scenario_routes
        ├── analysis_runs ── analysis_results, result_sources
        ├── reports
        └── audit_logs
```

### Why observations are split

`survey_observations` is the submission envelope: provenance (who, when,
where, which task, which device) and lifecycle status. The type-specific
numeric payload lives in typed child tables.

The split exists because the engineering calculations need **real numeric
columns** with constraints and indexes, not JSON extraction. A constraint like
`boardings >= 0` cannot be enforced on a JSON field, and a load profile over
50 000 stop events needs an indexed integer column.

Genuinely project-specific questions go in `survey_observations.answers`
(jsonb), keyed by question code. `survey_questions.maps_to` is what connects a
configurable form to a calculation expecting particular inputs.

### Route versus alignment

A **route** is the logical service. An **alignment** is a specific physical
path it can follow. Separating them is what makes the lower-road versus
upper-road (DBL) comparison expressible: both are alignments of the same
route, and a scenario selects between them.

`route_stops.cumulative_distance_m` is the chainage from the first stop, which
the load profile and stop-spacing analysis both depend on. It is computed by
`recompute_route_stop_chainage()`, which projects stops onto the alignment
with `ST_LineLocatePoint`.

### Geometry

All geometry is SRID 4326. Distances cast to `geography` to get metres.

Supabase serves geometry over REST as WKB hex, which the browser cannot use.
The `geojson_views` migration adds `*_geojson` views that project the same rows with geometry
as GeoJSON plus plain lon/lat. **Each view is declared with
`security_invoker = true`** — a view otherwise runs with its owner's
privileges, which would be a hole straight through the tenancy boundary.

---

## Offline fieldwork

The hardest requirement in the system: a surveyor may have no usable
connection for an entire shift, and must never lose an observation.

### Flow

```
Surveyor submits
      │
      ▼
IndexedDB write ─────────────► "Saved" shown immediately
      │                         (the record is now durable)
      ▼
Sync queue (separate concern)
      │
      ├── online?  ──► POST /api/observations
      │                      │
      │                      ├── 2xx       → mark synced
      │                      ├── 4xx       → mark REJECTED (permanent)
      │                      └── 5xx/net   → mark FAILED, backoff, retry
      │
      └── offline ──► stays pending; retried on reconnect
```

### Idempotency

Every record carries a `clientUuid` generated on the device **before the first
upload attempt**. The server treats it as an idempotency key: the unique
constraint on `(project_id, client_uuid)` means a replayed submission returns
the original row with `duplicate: true` instead of inserting again.

This is what makes the ambiguous failure safe. If a request times out, the
device cannot tell whether the server committed before the connection dropped.
Retrying is therefore always correct — either the record lands, or the server
recognises it.

Idempotency lives in the **database**, not the handler: two queued retries can
arrive concurrently from the same device, and only a unique constraint can
arbitrate between them. A check-then-insert in the handler would race.

### Permanent versus transient failure

A transient failure (offline, timeout, 5xx) is retried with exponential
backoff capped at five minutes. A permanent failure (400/422 validation,
403 permission) is **not** retried: the payload itself is unacceptable, so
retrying would loop forever. Those records are marked `rejected` and surfaced
to the surveyor to correct — never silently discarded.

### Three sync triggers

No single trigger is sufficient:

1. The `online` event — but it reports the network interface, not real
   reachability; a phone on a captive portal reports online while nothing gets
   through.
2. A periodic timer, covering the above and any missed event.
3. Tab visibility, which is when the surveyor has just picked the phone back
   up and is watching for the queue to clear.

Background Sync is registered where supported, as an enhancement on top.

### What the service worker does not cache

Anything under `/api`, and the auth flow. Serving a stale task list to a field
form could have a surveyor recording against the wrong stop. Submissions are
never intercepted either — they are queued in IndexedDB by the page, which is
the single source of truth for pending work.

### Saved versus uploaded

The interface keeps these distinct everywhere. A record can be safe on the
device for hours before it uploads. Telling a surveyor "submitted" when the
record is sitting in a queue would be a lie by the time it mattered.

---

## Next.js 16 specifics

This project uses Next.js 16, which differs from earlier versions in ways that
affect the code:

| Change | Effect here |
| --- | --- |
| `middleware` renamed to `proxy` | `src/proxy.js` exports `proxy`, runs on the Node.js runtime |
| Async request APIs are mandatory | `params`, `searchParams`, `cookies()`, `headers()` are all awaited |
| Turbopack by default | `next.config.mjs` configures the Tailwind loader under `turbopack` |
| PPR via `cacheComponents` | Deliberately **off**: every query is request-scoped by auth, so component caching would need a cache boundary on every data read |

### The pathname header

A layout cannot read the current pathname — it has no access to the params of
the pages nested inside it. The application shell needs it to know which
project is open. The proxy therefore forwards the path as the request header
`x-traffix-pathname`, which the shell reads via `headers()`.

It is set on the **request** (through `NextResponse.next({ request: { headers } })`),
not the response; a response header would never reach a Server Component.

---

## Data flow: an observation from field to report

```
1. Surveyor opens a task
   /field/task/[id] → caches instrument + stops in IndexedDB

2. Records an observation
   survey-form.js validates live (shared validation module)
   → enqueueObservation() → IndexedDB → "Saved"

3. Sync queue uploads
   POST /api/observations → validateObservation() again on the server
   → submit_observation() RPC, one transaction:
       envelope + typed payload + run_observation_checks()

4. Quality checks raise issues
   Error-level issues move the envelope raw → flagged
   Submitted values are untouched

5. Project manager reviews
   /data → validate, reject, or correct
   Correction → apply_observation_correction() writes the original to the
   append-only log first, with a mandatory reason

6. Analysis runs
   analysis-runner assembles the pool (validated + corrected by default)
   → pure calculation module → result with confidence, limitations,
     assumptions, provenance
   → optionally persisted with result_sources linking every source observation

7. Report generated
   report-builder composes sections from live analysis results
   Caveats travel into the PDF/DOCX
   Conclusions and recommendations are emitted as a brief, never fabricated
```

---

## Testing

```
src/lib/engineering/*.test.js   the calculations
src/lib/survey/validation.test.js  instrument validation and coverage
src/lib/auth/permissions.test.js   the permission matrix
```

241 tests. The engineering modules are tested with worked examples where a
figure can be checked by hand, and with explicit tests for the product rules —
that a mid-route ride check does not assume an empty vehicle, that a negative
load is retained rather than clipped, that accessibility never returns
`measured`, that scenario comparison never nominates a winner.

The permission tests include a structural assertion: every capability must
declare how it is enforced in the database. That catches a client-only
permission added without a backing policy.

---

## Extension points

Adding a new analysis:

1. Write a pure module in `src/lib/engineering/` returning `makeResult(...)`.
2. Register it in `METHODS` in `src/lib/engineering/index.js` with its
   `requires` list, so the UI can explain why it is unavailable.
3. Add a case to `runAnalysis()` to assemble its observation pool.
4. Add a view component under `analysis/views/`.
5. Add its metric rows to `flattenResultToRows()` for persistence.

Adding a new survey type:

1. Add the enum value in a migration, and a child table if it needs typed
   columns.
2. Add it to `SURVEY_TYPES` and `INSTRUMENT_TEMPLATES` in
   `src/lib/survey/schema.js`.
3. Map its typed fields in `MAPPED_FIELDS`.
4. Add a branch to `submit_observation()`.

The modularity is real: a new analysis touches five files, none of them the
existing calculation modules.
