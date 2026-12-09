# Development plan

Status of the Traffix build: what works, what does not, and what is next.

Last updated: 8 December 2026

---

## Current state

Phases 1–5 of the roadmap are implemented. The application builds clean, lints
clean, and passes 241 tests.

```
28 routes · 9 migrations · 241 tests passing
```

---

## Built and working

### Foundation

- Next.js 16 App Router, JavaScript throughout, Tailwind v4 design tokens
- Supabase auth with session refresh in `proxy.js`
- Row Level Security on every table, with `force row level security`
- Permission model mirrored between database, server guards and UI
- Runs without a database connection, showing a setup guide instead of errors

### Organisation and projects

- Organisation creation, membership, administrator role
- Project creation from templates, with each template stating plainly what it
  does **and does not** create
- Project settings, objectives, archiving
- Member invitation by email list, resolved automatically on sign-up
- Survey groups with planned size versus actual membership
- Survey period definitions — collected rather than assumed

### Transport network

- Routes, with alignments held separately so alternatives are comparable
- GeoJSON import accepting a geometry, Feature or FeatureCollection
- Automatic chainage recomputation after import or stop repositioning
- Stop management with explicit positioning of template placeholders
- Analysis zones, with population refused unless a source is cited
- Road segments
- GeoJSON export

### Survey design

- Configurable instruments — questions are database rows, not code
- Templates for all five standard survey types
- Design-time coverage check: an instrument missing an input the analysis
  needs is flagged before fieldwork, not after
- Question builder with types, units, validation rules, conditional visibility
- Assignment to groups, generating one task per member

### Field collection (PWA)

- Installable progressive web app at `/field`
- Service worker caching the shell and `/field` routes, never the API
- IndexedDB storage, written before anything is sent
- Sync queue with exponential backoff, three triggers, background sync
- Device-generated `clientUuid` as the server's idempotency key
- Permanent versus transient failure handled differently
- Queue screen distinguishing saved, uploading, retrying, rejected, uploaded
- Large touch targets, tally counters with haptic feedback, carried-forward run
  context

### Data quality

- Automatic checks on submission, in the database
- The same validation module runs in the form, the queue and the server
- Errors block; warnings never do
- Review workflow: validate, reject, flag
- Corrections through an append-only log with a mandatory reason
- Correction log table has no UPDATE or DELETE policy
- Raw and validated dataset exports, clearly distinguished

### Engineering analysis

All eight analyses implemented, documented and tested:

| Analysis | Status |
| --- | --- |
| Boarding and alighting | Working |
| Passenger load profile | Working, with the initial-load problem handled explicitly |
| Origin–destination | Working, three coding bases |
| Speed and delay | Working, no invented free-flow speeds |
| Traffic volume | Working, moving-sum peak hour with PHF |
| Accessibility | Working, Euclidean caveat enforced |
| Route performance | Working, no composite score |
| Scenario comparison | Working, no winner nominated |

### GIS

- Leaflet map with layer control
- Routes, alignments, stops, zones, segments, catchments
- Demand overlay with markers scaled by observed boardings
- Unpositioned stops drawn distinctly
- Connected to project data, not a separate viewer

### Reporting

- Twenty-one configurable sections
- Sections generated from live analysis results
- Caveats carried into the generated document
- Conclusions and recommendations emitted as a **brief**, never fabricated
- PDF, DOCX, CSV, XLSX, GeoJSON export, all carrying provenance

---

## Not built

Stated plainly rather than implied.

### Deferred by design

**Billing and subscriptions.** `organisations.plan_tier` exists as a column so
plan gating can be added without a migration against live data. No billing
logic is implemented, and the roadmap says not to implement it prematurely.

**Transactional email.** Invitations are created in the database and resolved
on sign-up by matching the address. Traffix does not send the invitation
email, and the interface says so rather than implying one was sent. Wiring an
email provider is a configuration task, not a code change to the invitation
flow.

**Drawing alignments on the map.** Geometry is imported from GeoJSON.
Interactive drawing needs `leaflet-draw` or equivalent and is a Phase 6 item.

### Genuinely missing

| Gap | Consequence |
| --- | --- |
| No pedestrian-network routing | Catchments are Euclidean. Stated everywhere they appear |
| No mode-choice model | Scenario comparison reports observed demand at retained stops; it does not model behavioural response |
| No automatic sampling expansion | Interview counts are counts unless weights are recorded |
| No capacity or level-of-service analysis | Traffic volumes are flows and compositions only |
| No chart images in PDF/DOCX | Generated documents contain tables, not rendered charts |
| No Supabase Storage for report files | Documents download to the browser; `reports.file_path` is unused |
| No turning-movement survey form | The schema and analysis support it; no instrument template yet |
| No bulk stop import | Stops are added one at a time or by template |
| No offline map tiles | The map needs a connection; forms do not |

---

## Known limitations

### Methodological

Documented in full in [ENGINEERING_METHODOLOGY.md](ENGINEERING_METHODOLOGY.md#known-methodological-limitations).
In summary: Euclidean catchments, centroid-based population coverage, no
demand model, no sampling expansion, period attribution by task rather than
timestamp, chainage by perpendicular projection.

### Technical

**Template instantiation is not transactional.** The Supabase REST client has
no multi-statement transaction, so creating a project from a template is a
sequence of inserts. Each step is independently safe and a partial failure
leaves a usable project with the gap reported on the dashboard — but it is not
atomic.

**Analysis results are recomputed on each page load.** Runs can be persisted
for citation, but the analysis pages compute live. For a corridor study this
is fast; a city-wide dataset would want caching.

**The field task lookup scans the user's projects.** `/field/task/[id]` checks
each accessible project for the task, because the id alone does not say which
project it belongs to. Fine for a handful of projects, wasteful for many.

**No automated end-to-end test.** The workflow below has been verified by
construction and by unit tests of each layer, but there is no Playwright suite
driving a browser through it.

---

## Testing performed

### Automated — 241 tests, all passing

| Suite | Tests | Covers |
| --- | --- | --- |
| `units.test.js` | 28 | Conversions, statistics, formatting, numeric guards |
| `boarding-alighting.test.js` | 14 | Aggregation, net flow, missing-count handling |
| `passenger-load.test.js` | 24 | The L(i) recurrence, all three initial-load cases, negative loads |
| `od-matrix.test.js` | 16 | Coding bases, expansion weights, thin cells |
| `speed-delay.test.js` | 17 | Speed from totals, reference delay, distance provenance |
| `traffic-volume.test.js` | 14 | Flow rates, moving-sum peak hour, PHF, partial hours |
| `accessibility.test.js` | 26 | Geodesic helpers, Euclidean caveat, population citation rule, walking penalty |
| `scenario.test.js` | 18 | Deltas, direction of benefit, trade-off detection, no-winner rule |
| `validation.test.js` | 50 | Per-question, cross-field, whole-observation, instrument coverage |
| `permissions.test.js` | 32 | Role matrix, navigation filtering, enforcement declarations |

Worked examples where a figure can be checked by hand: 1000 m in 120 s is
30 km/h; a 15-minute count of 120 vehicles is 480 veh/h; intervals of
100/150/120/110 give a peak hour of 480 with PHF 0.80; a two-segment run of
3000 m/300 s and 200 m/200 s gives 23.04 km/h, not the 19.8 km/h a naive mean
would produce.

Product rules are tested as rules, not just as code paths:

- A ride check starting mid-route does **not** assume an empty vehicle
- A negative computed load is **retained**, not clipped
- Accessibility never returns `measured`
- Scenario comparison never sets `recommendation`
- Every capability declares how it is enforced in the database
- `data.correct` and `data.delete` are held by project managers alone

### Build and lint

```
npx next build   ✓ 28 routes compiled
npx eslint src   ✓ clean
npm test         ✓ 241 passed
```

### Not yet tested

- No live Supabase instance has been exercised; migrations are written but
  have not been applied to a real project
- No browser testing on a physical phone
- No test of the service worker under genuine network loss
- No load testing

---

## The workflow this supports

The sequence the brief asks for, and where each step lives:

1. Administrator creates a project — `/projects/new`, corridor template
2. Groups configured — created by the template, edited at `/settings/groups`
3. Students invited — `/settings/members`, bulk email paste
4. Students assigned to groups — automatic on sign-up, or manual
5. Routes and stops configured — `/network`, GeoJSON import and positioning
6. Survey tasks assigned — `/surveys`, one task per group member
7. Surveyors submit — `/field`, offline-capable
8. Manager reviews — `/data`, validate/reject/correct
9. Analysis uses validated observations — `/analysis`
10. Results exported — CSV, XLSX, PDF, DOCX, GeoJSON

---

## Next steps

### Immediate — before the corridor study runs

1. **Apply the migrations to a live Supabase project** and work through the
   full sequence above. Nothing here has met a real database yet.
2. **Set the survey period clock times.** The brief does not state them, so
   the platform asks; until they are set, reports cannot say what "AM peak"
   covered.
3. **Position the stops and import the alignments** from reconnaissance. Until
   then every stop carries a placeholder and is excluded from accessibility
   analysis.
4. **Test the field app on a real phone**, with the network genuinely off, for
   a full session.

### Short term

5. Chart images in generated PDFs — render Recharts to SVG server-side
6. Report persistence to Supabase Storage, using the existing `file_path`
7. Bulk stop import from CSV or GeoJSON
8. Interactive alignment drawing on the map
9. Turning-movement instrument template
10. Playwright end-to-end suite over the ten-step workflow

### Medium term

11. Cache analysis results with invalidation on observation change
12. Offline map tiles for the field app
13. Transactional email for invitations
14. Headway and frequency analysis from observed departures
15. Intersection capacity and level of service

### Phase 6 — commercial expansion

The architecture supports these without rewriting; none is implemented.

- Multiple concurrent projects per organisation — already supported
- Organisation-level administration beyond membership
- Subscription gating on `plan_tier`
- Consultancy workflows: client access, deliverable sign-off
- External integrations where an authorised data-access method exists
- Further survey types: road condition, pavement, safety, asset inventory

---

## A note on what was deliberately not done

Several things would have made the application look more complete and been
faster to build. They were left out on purpose, and each is a decision worth
re-examining rather than an oversight:

- **No demonstration observations.** The platform ships with no survey data.
  Seeding a few hundred plausible boarding counts would have made every chart
  populated and every analysis demonstrable — and would have put fabricated
  engineering data into a tool whose purpose is to keep data trustworthy.

- **No student names.** The corridor template creates five groups with the
  sizes from the brief and no members. The brief states these must be the same
  groups formed for another module, so the real names come from the lecturer.

- **No route geometry.** The brief directs students to an external tracking
  site during reconnaissance. No authorised data-access method exists for it,
  so alignments are created empty. Digitising a plausible line and presenting
  it as the route would be fabricating survey data.

- **No invented period times, sample sizes or questionnaire quotas.** The brief
  does not specify them. They are configurable, and the dashboard flags their
  absence rather than filling it.
