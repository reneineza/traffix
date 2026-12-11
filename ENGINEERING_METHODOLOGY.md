# Engineering methodology

Every calculation Traffix performs, with its formula, inputs, units,
assumptions and limitations.

This document is the reference for what the numbers mean. The calculation
modules live in `src/lib/engineering/` and carry the same explanations in
their headers; this file collects them so a reviewer can assess the
methodology without reading the source.

---

## Conventions

| Quantity | Unit | Notes |
| --- | --- | --- |
| Distance | metres | Converted to km for display above 1 km |
| Duration | seconds | Displayed as m:ss or decimal minutes |
| Speed | km/h | |
| Passengers | whole people | |
| Vehicles | whole vehicles | |
| Flow | vehicles/hour | |
| Coordinates | WGS84 (EPSG:4326) | GeoJSON axis order: `[longitude, latitude]` |

Distances over geometry are computed by casting to PostGIS `geography`, which
returns metres on the WGS84 spheroid. Client-side geodesic distance uses the
haversine formula with the IUGG mean earth radius (6 371 008.8 m), which is
accurate to well under a metre over corridor-scale distances — far finer than
the positional accuracy of a phone GPS fix.

---

## The result envelope

Every analysis returns the same structure (`src/lib/engineering/result.js`):

```js
{
  methodRef:   "passenger_load@1.0.0",  // module + version, stored with the run
  kind:        "passenger_load",
  data:        { ... },                  // the computed payload
  confidence:  "measured" | "partial" | "estimated" | "insufficient",
  limitations: [ "plain-English caveat", ... ],
  assumptions: { name: { value, unit, source } },
  provenance:  { observationIds, includedCount, excludedCount, excludedReasons },
  filters:     { ... }                   // the filter set applied
}
```

### Confidence levels

| Level | Meaning |
| --- | --- |
| `measured` | Derived entirely from validated field observations |
| `partial` | Some required inputs were absent, so scope is reduced |
| `estimated` | Depends on a stated assumption rather than an observation |
| `insufficient` | Not enough data to report a defensible value at all |

Combining several inputs takes the **weakest** level: a result is only as
trustworthy as its least trustworthy input.

### Which observations are admitted

By default, only `validated` and `corrected` records. A raw submission has not
been reviewed; a flagged one has an open quality issue. A caller may widen the
pool to see incoming data mid-fieldwork, and the result then carries a
limitation saying the figures are provisional — a label that follows it into
any report built from it.

---

## 1. Boarding and alighting analysis

`src/lib/engineering/boarding-alighting.js` · `boarding_alighting@1.0.0`

### Method

Counts are aggregated by stop, route, direction and period. The arithmetic is
straight summation. No factoring or expansion is applied unless an explicit
weight is supplied, because inventing a scaling factor would turn a count into
an estimate without saying so.

**Net flow at a stop:**

```
net(i) = B(i) − A(i)
```

A positive net flow means the stop loads more passengers than it discharges.

### Repeated observations

A stop counted on several vehicle runs yields several rows. Both figures are
reported because they answer different questions and are easy to confuse:

- **Total** — all demand observed at that stop
- **Per run** — demand carried by each vehicle, which is what a capacity
  discussion needs

### Limitations detected

- Rows with a null count are excluded, **not** treated as zero.
- Where total boardings and alightings differ by more than 10%, a coverage
  caveat is raised: on a complete end-to-end survey these should approximately
  balance, and a large residual means stops were missed rather than that
  passengers vanished.
- Stops with no position in the route sequence cannot be placed on a demand
  profile and are reported as such.
- Observations with no survey period cannot be attributed to the peak/off-peak
  comparison.

---

## 2. Passenger load analysis

`src/lib/engineering/passenger-load.js` · `passenger_load@1.0.0`

### Method

The on-board load after stop *i* follows the continuity recurrence:

```
L(i) = L(i−1) + B(i) − A(i)
```

Applied in stop order along one direction of one vehicle run, this produces
the load profile — the curve of occupancy along the route, whose peak
determines the capacity the service must provide.

### The initial load problem

The recurrence needs `L(0)`, the load the vehicle carried when the survey
began. **Traffix does not default it to zero.** Assuming an empty vehicle on a
ride check that began mid-route understates every load downstream, and the
error never washes out — it shifts the whole profile and therefore the peak,
which is the number that sizes the fleet.

Three cases, handled explicitly:

| Case | Basis | Confidence |
| --- | --- | --- |
| `arriving_load` recorded at the first observed stop | `observed` | measured |
| First observed stop is sequence 1 (the terminus) | `terminus` | measured, with the inference recorded as a stated assumption |
| Run begins mid-route, no arriving load recorded | `unknown` | **estimated** — profile is relative, peak is a lower bound |

In case 3 the profile is computed from zero but reported as a **relative**
profile (change in load from the start of observation), the peak is labelled a
**lower bound**, and the limitation says so in plain words. An unknown constant
offset is never silently set to zero.

The aggregate profile averages only runs with an absolute basis: mixing an
absolute profile with a relative one produces a curve that is neither.

### Negative loads

If the cumulative arithmetic drives the load below zero, the data are
internally inconsistent — more passengers alighted than could have been
aboard. The negative value is **retained** in the output rather than clipped,
because clipping would hide the error, and a data-quality finding is raised.

### Cross-check against observed load

Where a surveyor counted the on-board load directly, it is compared with the
computed value. A gap above 5 passengers raises a caveat: a discrepancy that
size usually means a stop event was missed during the ride check.

### Passenger-kilometres

```
passenger-km = Σ  L(i) × d(i → i+1)
```

Requires chainage on every stop in the run. Where any is missing, the figure
is withheld for that run rather than computed over a partial route.

### Load factor

```
load factor = L(i) / vehicle capacity
```

Reported only when a vehicle capacity is recorded against the route. Traffix
holds no default capacity.

---

## 3. Origin–destination analysis

`src/lib/engineering/od-matrix.js` · `od_matrix@1.0.0`

### Method

Each interviewed trip contributes one movement to a matrix `T[o][d]`. The
coding basis is chosen by the project manager, not fixed by the platform,
because a corridor study codes to stops while a city-wide study codes to zones:

- `stop` — origin/destination coded to a surveyed stop
- `zone` — coded to an analysis zone
- `label` — free-text place name, normalised for case and whitespace

### Expansion weights

`weight` on each observation is the expansion factor from sample to
population. It defaults to **1**, meaning the observation represents only
itself. Traffix does not derive weights: a weight requires a known sampling
rate, which the platform cannot infer.

When every weight is 1, the result states that the matrix is an **unexpanded
count of interviews**, not an estimate of total travel. Applying weights
downgrades confidence to `estimated` and records the expansion as an
assumption.

### Limitations detected

- Trips that cannot be coded on the chosen basis are counted and excluded, with
  a suggestion to try a different basis.
- Cells resting on fewer than 5 interviews are flagged: at that sample size
  individual cells are indicative only, though the marginals are more robust.
- A total sample below 30 interviews downgrades confidence to `partial`.

---

## 4. Speed and delay analysis

`src/lib/engineering/speed-delay.js` · `speed_delay@1.0.0`

### Method

```
journey speed (km/h) = (distance_m / 1000) / (travel_time_s / 3600)
running speed (km/h) = (distance_m / 1000) / (running_time_s / 3600)
```

Journey speed includes stopped time; running speed excludes it.

**Run-level speed is computed from summed distance over summed time**, not as
the mean of segment speeds. Averaging segment speeds weights a 200 m segment
the same as a 3 km one and produces a figure that corresponds to no actual
journey.

Worked check: a 3000 m segment in 300 s (36 km/h) followed by a 200 m segment
in 200 s (3.6 km/h) gives a run speed of 3200 m / 500 s = **23.04 km/h**, not
the 19.8 km/h a naive mean would give.

### Two kinds of delay, kept apart

**Observed delay** — stopped time and the itemised causes the surveyor
recorded (signal, congestion, boarding, other). This is measurement.

**Reference delay** — excess travel time relative to a reference speed:

```
delay_s = travel_time_s − (distance_m / v_ref)
```

This requires a free-flow or reference speed. **Traffix holds no defaults for
one.** It is computed only when the caller supplies a value, and the result is
then labelled `estimated` with the reference and its source recorded as an
assumption. Supplying a reference without a source raises a limitation.

Inventing a free-flow speed would convert a measurement into a fabricated
comparison, so reference delay is simply absent until someone supplies and
attributes the value.

### Distance provenance

| Source | Treated as |
| --- | --- |
| `odometer`, `gps` | Measured |
| `segment_geometry`, `alignment_geometry` | **Estimated** — the vehicle's actual path may differ from the digitised line |

A traversal with no distance at all reports its travel time but no speed.

### Reliability

Travel-time reliability is reported as the coefficient of variation
(standard deviation / mean) across runs. The 85th-percentile journey time is
reported as the figure a schedule must accommodate if most runs are to arrive
on time.

Fewer than three runs downgrades confidence: travel time varies substantially
between runs, so a small number gives a weak estimate of typical conditions.

---

## 5. Traffic volume analysis

`src/lib/engineering/traffic-volume.js` · `traffic_volume@1.0.0`

### Flow rate

```
flow (veh/h) = count × (60 / interval_minutes)
```

A 15-minute count of 120 vehicles is 480 veh/h.

### Peak hour

Found by a **moving sum over consecutive intervals spanning 60 minutes** — not
by taking the busiest single interval and scaling it up, which overstates the
hourly flow whenever demand is uneven within the hour.

Intervals must be contiguous. A gap means the hour was not counted
continuously, and no peak hour is reported rather than one stitched across the
gap.

### Peak hour factor

```
PHF = V(hour) / (n × V(max sub-interval))
```

where *n* is the number of sub-intervals in the hour (4 for 15-minute counts).
PHF ranges from 1/n to 1; a low value means demand is concentrated in a short
surge, which matters for capacity design.

Worked check: intervals of 100, 150, 120, 110 give V = 480, V_max = 150, so
PHF = 480 / (4 × 150) = **0.8**.

PHF is reported only when the intervals genuinely tile the hour.

### Partial hours

An hour counted for less than 60 minutes is scaled to an hourly equivalent and
reported **separately from counted hours**, with confidence downgraded to
`estimated`. A scaled figure is an estimate, and the chart plots the two as
distinct series.

### Composition

Vehicle classes come from the project's configured classification scheme, not
from a fixed platform list — schemes differ between jurisdictions and study
types. Where a declared total disagrees with the class sum, both are reported
and the discrepancy is flagged.

---

## 6. Accessibility analysis

`src/lib/engineering/accessibility.js` · `accessibility@1.0.0`

### Method

Accessibility is assessed through stop catchments: the area within a stated
walking distance of a stop. Traffix computes **straight-line (Euclidean)**
catchments and is explicit everywhere that this is what they are.

### Why the Euclidean caveat is kept visible

A 400 m straight-line radius is not a 400 m walk. Real walking routes follow
streets and paths, so the area genuinely reachable on foot within 400 m is
typically 50–75% of the circle's area, and far less where a river, railway,
wall or steep bank intervenes.

On the Kanogo–Nyabugogo corridor this matters directly: the upper road (DBL)
and the lower road may be a short straight-line distance apart while the
actual walk involves a substantial climb or a long detour to a crossing. A
Euclidean catchment would show the two roads serving almost the same area,
which would be wrong.

Traffix therefore:

- labels every catchment as a straight-line radius, in the UI, exports and
  reports;
- sets `networkDistanceAvailable: false` on every result;
- never describes a Euclidean catchment as a walking isochrone;
- **never returns `measured`** for an accessibility result — the best available
  level is `estimated`, because the method approximates walking access by
  construction.

Pedestrian-network routing requires a routable footway network, which this
deployment does not have. That is a stated limitation, not a silent gap.

### Circuity factor

Where the caller supplies a circuity factor *c* (> 1), the straight-line radius
for a target walking distance *d* is approximated as:

```
r_euclidean = d / c
```

A factor of 1.3 means walking routes are typically 30% longer than the direct
line. The value is a local empirical parameter; **Traffix holds no default for
it** because it varies with street pattern and terrain. It is recorded as a
stated assumption with its source.

### Stop spacing

Measured along the route from chainage, because the straight-line gap between
consecutive stops understates the distance a vehicle travels between them. The
ratio of the two is reported as a directness indicator.

### Overlapping catchments

Stops closer together than twice the radius have overlapping catchments, so
the union area is less than the sum of the individual areas. Overlapping pairs
are counted and a caveat raised, to prevent double-counted coverage claims.

### Population coverage

Reported **only** for zones carrying both a population figure and a citation
for it. Zones without a source are excluded and counted.

The method is centroid containment: a zone counts as served when its centroid
falls inside a catchment. This is coarse and appropriate only where zones are
small relative to the catchment radius — the result says so.

### Walking penalty

For a scenario that drops stops, the nearest retained stop is found for each
dropped one and the additional straight-line walking distance reported. Where
per-stop demand is available, the **passenger-weighted** mean is also given,
which reflects aggregate inconvenience rather than the per-stop figure.

### Excluded stops

Stops still carrying a template placeholder position are **excluded**.
Including them would put a catchment around a position nobody has surveyed,
and a coverage figure built on that is worse than none.

---

## 7. Route performance analysis

`src/lib/engineering/route-performance.js` · `route_performance@1.0.0`

Composes the other analyses into one indicator set per route. Nothing is
recomputed here; this module derives the indicators that depend on more than
one analysis.

| Indicator | Formula |
| --- | --- |
| Stop density | stops / route-km |
| Mean stop spacing | route length / (stops − 1), or measured chainage |
| Boardings per km | total boardings / route-km |
| Average trip length | passenger-km / boardings |
| Load factor at peak | peak load / vehicle capacity |
| Commercial speed | route length / mean journey time |
| Offered capacity | (60 / headway) × vehicle capacity |

### Average trip length

Withheld unless **both** passenger-km and boardings are complete. An average
computed from a partial numerator over a complete denominator understates the
figure with no signal that it has done so, and is not comparable with one
computed from a complete profile.

### Commercial speed coverage check

Where the travel-time runs covered less than 85% of the route length, a caveat
is raised: dividing the full route length by a partial journey time overstates
the speed, so the segment speeds are the reliable figures.

### No composite score

Traffix does not combine these indicators into a single route score. A
weighted index would bury the trade-offs the engineer is being asked to judge,
and the weights would be the software's opinion rather than the project's.
Indicators are reported side by side, each with the basis on which it was
computed, and an unavailable indicator states **why**.

---

## 8. Scenario evaluation

`src/lib/engineering/scenario.js` · `scenario_comparison@1.0.0`

Compares a baseline network configuration against alternatives across several
dimensions at once.

### Why there is no "best scenario" output

This module deliberately does not rank scenarios or declare a winner.
Rerouting decisions involve genuine trade-offs between parties: a faster
journey for through passengers may mean a longer walk for people near the
stops that are dropped. Those are not commensurable on one axis, and the
weighting between them is a policy judgement belonging to the engineer and the
client, not to the software.

What the engine does instead:

- computes each metric for every scenario;
- reports the delta against the baseline with its **direction of benefit**;
- identifies which scenario leads on each **individual** metric;
- states explicitly where scenarios conflict, so the trade-off is visible;
- lists the assumptions each scenario rests on.

`metricLeaders` says which option is ahead on a single metric. That is a
statement about one metric, not a recommendation, and the interface labels it
as exactly that.

### Comparison metrics

| Metric | Better when |
| --- | --- |
| Route length | **context** — shorter is cheaper but may serve fewer passengers |
| Stops served | higher |
| Stops no longer served | lower |
| Observed boardings at served stops | higher |
| Share of observed demand retained | higher |
| Mean journey time | lower |
| Commercial speed | higher |
| Observed delay | lower |
| Additional walking distance, passenger-weighted | lower |
| Worst-case additional walking distance | lower |
| Transfer penalty | lower (only where supplied as a stated assumption) |
| Combined stop catchment area | higher |

A metric marked **context** gets no leader and no improvement colouring: there
is no single direction of benefit.

### Access versus operations

The specific tension the corridor study turns on is surfaced by name when the
data show it: where one scenario retains more observed demand and another
gives the shorter journey time, the engine states the conflict in plain
language and says that choosing between them requires a stated policy position
on how much additional walking is acceptable for how much time saving.

### Assumption divergence

Scenarios resting on different assumptions are not directly comparable. Where
their assumptions differ, a limitation says so: part of the difference in
outcome reflects the difference in assumption rather than in the configuration
being tested.

---

## Data quality rules

Enforced in three places with identical behaviour: the field form (immediate
feedback), the offline queue (before a record is queued), and the server
(`run_observation_checks`, in the `submission_rpc` migration). The database rules are the
authority; the client mirrors them so a surveyor is not sent away with a record
that will be rejected.

### Errors — block submission

| Rule | Condition |
| --- | --- |
| `MISSING_REQUIRED` | A required field was left empty |
| `MISSING_TIMESTAMP` | No observation time recorded |
| `LOAD_BELOW_BOARDINGS` | Observed load < boardings at that stop |
| `ALIGHTINGS_EXCEED_LOAD` | Alightings > load on arrival |
| `DEPARTURE_BEFORE_ARRIVAL` | Departure precedes arrival |
| `STOP_NOT_ON_ROUTE` | Stop is not on the route in that direction |
| `SPEED_IMPLAUSIBLE_HIGH` | Implied speed > 120 km/h |
| `DELAY_EXCEEDS_TRAVEL_TIME` | Itemised delays exceed total travel time |
| `TIME_COMPONENTS_EXCEED_TOTAL` | Running + stopped > total |
| `OD_ORIGIN_UNCODED` / `OD_DESTINATION_UNCODED` | No origin/destination in any codeable form |
| `INTERVAL_MISSING` | No counting interval length |
| `NO_COUNT_RECORDED` | No vehicles counted and no explicit zero |

### Warnings — do not block

| Rule | Condition |
| --- | --- |
| `ABOVE_EXPECTED_MAXIMUM` | Count above the configured plausibility limit |
| `INITIAL_LOAD_NOT_RECORDED` | First stop of a run with no arriving load |
| `COUNT_IMPLAUSIBLE` | > 300 passengers at a single stop |
| `SPEED_IMPLAUSIBLE_LOW` | Implied speed < 1 km/h |
| `DISTANCE_MISSING` | No odometer distance — speed will be an estimate |
| `TIMESTAMP_IN_FUTURE` | Device clock is probably wrong |
| `COORDS_OUT_OF_AREA` | GPS fix outside the study area |
| `SEQUENCE_MISMATCH` | Recorded sequence differs from the configured one |
| `OD_SAME_ORIGIN_DESTINATION` | Origin and destination are the same stop |
| `CLASS_SUM_MISMATCH` | Class counts disagree with the declared total |

**Why warnings never block:** a surveyor watching an unusually busy stop must
be able to record what they actually saw. The warning travels with the record
for a reviewer to consider. Blocking would push people into entering a
plausible-looking fiction, which is worse than an outlier.

---

## Observation lifecycle

```
raw ──────► flagged ──────► corrected ──────► validated
 │             │                                  │
 └─────────────┴──────────────────────────────────┴──► rejected
```

| Status | In analysis? |
| --- | --- |
| `raw` | No — not yet reviewed |
| `flagged` | No — open quality issue |
| `corrected` | Yes |
| `validated` | Yes |
| `rejected` | Never |

**Raw submitted values are never altered in place.** Review changes status
only. A correction goes through `apply_observation_correction`, which writes
the original value to the append-only `observation_corrections` log, together
with a mandatory reason, before writing the new value. That table has no
UPDATE or DELETE policy, so the log cannot be edited or erased.

---

## Known methodological limitations

Stated plainly rather than buried:

1. **No pedestrian-network routing.** Catchments are Euclidean. Network-distance
   isochrones need a routable footway network, which is not available for this
   study area.

2. **Population coverage uses centroid containment.** Coarse, and appropriate
   only where zones are small relative to the catchment radius.

3. **No mode-choice or demand model.** Scenario comparison reports demand
   observed at the stops each scenario retains. It does not model how
   passengers would change behaviour in response to a reroute — that needs a
   calibrated choice model and stated-preference data.

4. **No automatic sampling expansion.** Interview counts are counts. Expanding
   to population totals requires a known sampling rate, which the platform
   cannot infer and does not guess.

5. **Period attribution comes from the task, not the timestamp.** An
   observation is attributed to AM peak because it was collected under an
   AM peak task. Until the period clock times are configured, a report cannot
   state what that covered.

6. **Chainage by perpendicular projection.** Stops are projected onto the
   alignment with `ST_LineLocatePoint`. This is an approximation where a stop
   sits well off the digitised line; the offset is small for correctly
   digitised corridors.

7. **No capacity or level-of-service analysis.** Traffic volumes are reported
   as flows and compositions. Converting those into a volume-to-capacity ratio
   or an HCM level of service needs facility geometry and a capacity
   methodology that are out of scope for this release.
