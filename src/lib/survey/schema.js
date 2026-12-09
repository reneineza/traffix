/**
 * Survey instrument schema.
 *
 * Survey questions are DATA, not code. An instrument is a row in
 * `survey_instruments` with its questions in `survey_questions`, so a project
 * manager can define a new survey without a code change. This module holds the
 * vocabulary those rows are built from, plus the templates that seed a new
 * instrument with a sensible starting set of questions.
 *
 * TYPED COLUMNS vs GENERIC ANSWERS
 * --------------------------------
 * A question with `mapsTo` set writes into a typed column of a child
 * observation table (`boarding_alighting_observations.boardings`, say).
 * A question without it writes into `survey_observations.answers`, keyed by
 * the question's `code`.
 *
 * The split exists because the engineering calculations need real numeric
 * columns with constraints and indexes, while genuinely project-specific
 * questions need to be addable at will. `mapsTo` is what connects a
 * configurable form to a calculation that expects particular inputs.
 */

/* -------------------------------------------------------------------------- */
/* Question types                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Question types available to the instrument builder. Each entry declares how
 * the field is rendered, how its answer is coerced, and whether it can carry a
 * unit.
 */
export const QUESTION_TYPES = {
  integer: {
    label: "Whole number",
    control: "number",
    coerce: "integer",
    supportsUnit: true,
    supportsRange: true,
    description: "A count or whole quantity, e.g. passengers boarding.",
  },
  decimal: {
    label: "Decimal number",
    control: "number",
    coerce: "number",
    supportsUnit: true,
    supportsRange: true,
    description: "A measured quantity that may have a fractional part.",
  },
  counter: {
    label: "Tally counter",
    control: "counter",
    coerce: "integer",
    supportsUnit: true,
    supportsRange: true,
    description:
      "Large plus/minus buttons for counting in the field without a keyboard. Best for boarding and alighting counts.",
  },
  duration_seconds: {
    label: "Duration",
    control: "duration",
    coerce: "number",
    supportsUnit: false,
    supportsRange: true,
    unit: "s",
    description: "A time span entered as minutes and seconds, stored in seconds.",
  },
  text: {
    label: "Short text",
    control: "text",
    coerce: "text",
    supportsUnit: false,
    description: "A single line, e.g. a vehicle plate number.",
  },
  long_text: {
    label: "Long text",
    control: "textarea",
    coerce: "text",
    supportsUnit: false,
    description: "Free-form notes.",
  },
  boolean: {
    label: "Yes / No",
    control: "toggle",
    coerce: "boolean",
    supportsUnit: false,
  },
  single_select: {
    label: "Choose one",
    control: "select",
    coerce: "text",
    supportsUnit: false,
    requiresOptions: true,
  },
  multi_select: {
    label: "Choose several",
    control: "multiselect",
    coerce: "array",
    supportsUnit: false,
    requiresOptions: true,
  },
  time: {
    label: "Time of day",
    control: "time",
    coerce: "time",
    supportsUnit: false,
  },
  date: {
    label: "Date",
    control: "date",
    coerce: "date",
    supportsUnit: false,
  },
  datetime: {
    label: "Date and time",
    control: "datetime",
    coerce: "datetime",
    supportsUnit: false,
  },
  stop_reference: {
    label: "Stop",
    control: "stop_picker",
    coerce: "uuid",
    supportsUnit: false,
    description: "Pick a stop from the project's transport network.",
  },
  zone_reference: {
    label: "Zone",
    control: "zone_picker",
    coerce: "uuid",
    supportsUnit: false,
    description: "Pick an analysis zone, for origin-destination coding.",
  },
  geopoint: {
    label: "Map location",
    control: "geopoint",
    coerce: "geopoint",
    supportsUnit: false,
    description: "Capture a position from the device GPS or by tapping the map.",
  },
};

/* -------------------------------------------------------------------------- */
/* Typed column targets                                                       */
/* -------------------------------------------------------------------------- */

/**
 * The `mapsTo` values a question may use, and the typed column each writes to.
 *
 * `requiredFor` names the analyses that cannot run without this input, which
 * lets the instrument builder warn a manager who omits a question the analysis
 * they want depends on.
 */
export const MAPPED_FIELDS = {
  // --- Boarding / alighting ---
  boardings: {
    table: "boarding_alighting_observations",
    column: "boardings",
    payloadKey: "boardings",
    type: "integer",
    unit: "passengers",
    requiredFor: ["boarding_alighting", "passenger_load"],
  },
  alightings: {
    table: "boarding_alighting_observations",
    column: "alightings",
    payloadKey: "alightings",
    type: "integer",
    unit: "passengers",
    requiredFor: ["boarding_alighting", "passenger_load"],
  },
  observed_load: {
    table: "boarding_alighting_observations",
    column: "observed_load",
    payloadKey: "observedLoad",
    type: "integer",
    unit: "passengers",
    note: "A direct count of passengers on board, used to cross-check the computed load profile.",
  },
  arriving_load: {
    table: "boarding_alighting_observations",
    column: "arriving_load",
    payloadKey: "arrivingLoad",
    type: "integer",
    unit: "passengers",
    note: "Load on arrival at this stop. Recorded at the first stop of a run to establish L(0) instead of assuming an empty vehicle.",
    requiredFor: ["passenger_load"],
  },
  stop_sequence: {
    table: "boarding_alighting_observations",
    column: "stop_sequence",
    payloadKey: "stopSequence",
    type: "integer",
    requiredFor: ["passenger_load"],
  },
  run_ref: {
    table: "boarding_alighting_observations",
    column: "run_ref",
    payloadKey: "runRef",
    type: "text",
    note: "Identifies one vehicle run end to end. Without it, stop events cannot be chained into a load profile.",
    requiredFor: ["passenger_load"],
  },
  vehicle_ref: {
    table: "boarding_alighting_observations",
    column: "vehicle_ref",
    payloadKey: "vehicleRef",
    type: "text",
  },
  dwell_seconds: {
    table: "boarding_alighting_observations",
    column: "dwell_seconds",
    payloadKey: "dwellSeconds",
    type: "integer",
    unit: "s",
  },
  passengers_denied: {
    table: "boarding_alighting_observations",
    column: "passengers_denied",
    payloadKey: "passengersDenied",
    type: "integer",
    unit: "passengers",
    note: "Passengers left behind because the vehicle was full.",
  },
  arrival_time: {
    table: "boarding_alighting_observations",
    column: "arrival_time",
    payloadKey: "arrivalTime",
    type: "time",
  },
  departure_time: {
    table: "boarding_alighting_observations",
    column: "departure_time",
    payloadKey: "departureTime",
    type: "time",
  },

  // --- Origin / destination ---
  origin_stop_id: {
    table: "od_observations",
    column: "origin_stop_id",
    payloadKey: "originStopId",
    type: "uuid",
    requiredFor: ["od_matrix"],
  },
  destination_stop_id: {
    table: "od_observations",
    column: "destination_stop_id",
    payloadKey: "destinationStopId",
    type: "uuid",
    requiredFor: ["od_matrix"],
  },
  origin_zone_id: {
    table: "od_observations",
    column: "origin_zone_id",
    payloadKey: "originZoneId",
    type: "uuid",
  },
  destination_zone_id: {
    table: "od_observations",
    column: "destination_zone_id",
    payloadKey: "destinationZoneId",
    type: "uuid",
  },
  origin_label: {
    table: "od_observations",
    column: "origin_label",
    payloadKey: "originLabel",
    type: "text",
  },
  destination_label: {
    table: "od_observations",
    column: "destination_label",
    payloadKey: "destinationLabel",
    type: "text",
  },
  trip_purpose: {
    table: "od_observations",
    column: "trip_purpose",
    payloadKey: "tripPurpose",
    type: "text",
  },
  access_mode: {
    table: "od_observations",
    column: "access_mode",
    payloadKey: "accessMode",
    type: "text",
  },
  egress_mode: {
    table: "od_observations",
    column: "egress_mode",
    payloadKey: "egressMode",
    type: "text",
  },
  access_walk_m: {
    table: "od_observations",
    column: "access_walk_m",
    payloadKey: "accessWalkM",
    type: "decimal",
    unit: "m",
  },
  egress_walk_m: {
    table: "od_observations",
    column: "egress_walk_m",
    payloadKey: "egressWalkM",
    type: "decimal",
    unit: "m",
  },
  transfers: {
    table: "od_observations",
    column: "transfers",
    payloadKey: "transfers",
    type: "integer",
  },
  fare_paid: {
    table: "od_observations",
    column: "fare_paid",
    payloadKey: "farePaid",
    type: "decimal",
    unit: "RWF",
  },
  trip_frequency: {
    table: "od_observations",
    column: "trip_frequency",
    payloadKey: "tripFrequency",
    type: "text",
  },

  // --- Speed / delay ---
  travel_time_s: {
    table: "speed_delay_observations",
    column: "travel_time_s",
    payloadKey: "travelTimeS",
    type: "decimal",
    unit: "s",
    requiredFor: ["speed_delay"],
  },
  running_time_s: {
    table: "speed_delay_observations",
    column: "running_time_s",
    payloadKey: "runningTimeS",
    type: "decimal",
    unit: "s",
  },
  stopped_time_s: {
    table: "speed_delay_observations",
    column: "stopped_time_s",
    payloadKey: "stoppedTimeS",
    type: "decimal",
    unit: "s",
  },
  distance_m: {
    table: "speed_delay_observations",
    column: "distance_m",
    payloadKey: "distanceM",
    type: "decimal",
    unit: "m",
    note: "Measured segment distance. Without it, speed must be derived from mapped geometry and is reported as an estimate.",
  },
  distance_source: {
    table: "speed_delay_observations",
    column: "distance_source",
    payloadKey: "distanceSource",
    type: "text",
  },
  stop_count: {
    table: "speed_delay_observations",
    column: "stop_count",
    payloadKey: "stopCount",
    type: "integer",
  },
  signal_delay_s: {
    table: "speed_delay_observations",
    column: "signal_delay_s",
    payloadKey: "signalDelayS",
    type: "decimal",
    unit: "s",
  },
  congestion_delay_s: {
    table: "speed_delay_observations",
    column: "congestion_delay_s",
    payloadKey: "congestionDelayS",
    type: "decimal",
    unit: "s",
  },
  boarding_delay_s: {
    table: "speed_delay_observations",
    column: "boarding_delay_s",
    payloadKey: "boardingDelayS",
    type: "decimal",
    unit: "s",
  },
  other_delay_s: {
    table: "speed_delay_observations",
    column: "other_delay_s",
    payloadKey: "otherDelayS",
    type: "decimal",
    unit: "s",
  },
  delay_cause: {
    table: "speed_delay_observations",
    column: "delay_cause",
    payloadKey: "delayCause",
    type: "text",
  },
  from_stop_id: {
    table: "speed_delay_observations",
    column: "from_stop_id",
    payloadKey: "fromStopId",
    type: "uuid",
  },
  to_stop_id: {
    table: "speed_delay_observations",
    column: "to_stop_id",
    payloadKey: "toStopId",
    type: "uuid",
  },
  segment_sequence: {
    table: "speed_delay_observations",
    column: "segment_sequence",
    payloadKey: "segmentSequence",
    type: "integer",
  },

  // --- Traffic volume ---
  total_vehicles: {
    table: "traffic_volume_observations",
    column: "total_vehicles",
    payloadKey: "totalVehicles",
    type: "integer",
    unit: "vehicles",
    requiredFor: ["traffic_volume"],
  },
  interval_minutes: {
    table: "traffic_volume_observations",
    column: "interval_minutes",
    payloadKey: "intervalMinutes",
    type: "integer",
    unit: "min",
    requiredFor: ["traffic_volume"],
    note: "Length of the counting interval. Required to convert a count into an hourly flow rate.",
  },
  interval_start: {
    table: "traffic_volume_observations",
    column: "interval_start",
    payloadKey: "intervalStart",
    type: "datetime",
    requiredFor: ["traffic_volume"],
  },
  class_counts: {
    table: "traffic_volume_observations",
    column: "class_counts",
    payloadKey: "classCounts",
    type: "jsonb",
    note: "Counts keyed by vehicle class. The class list is configured per project.",
  },
  turning_movements: {
    table: "traffic_volume_observations",
    column: "turning_movements",
    payloadKey: "turningMovements",
    type: "jsonb",
  },
  approach_name: {
    table: "traffic_volume_observations",
    column: "approach_name",
    payloadKey: "approachName",
    type: "text",
  },
  weather: {
    table: "traffic_volume_observations",
    column: "weather",
    payloadKey: "weather",
    type: "text",
  },
};

/* -------------------------------------------------------------------------- */
/* Survey types                                                               */
/* -------------------------------------------------------------------------- */

export const SURVEY_TYPES = {
  boarding_alighting: {
    label: "Boarding and alighting survey",
    shortLabel: "Boarding / alighting",
    description:
      "Counts of passengers boarding and alighting at each stop. Run as a ride check on board a vehicle, or from a fixed position at a stop.",
    childTable: "boarding_alighting_observations",
    feedsAnalyses: ["boarding_alighting", "passenger_load"],
    entryMode: "sequence",
  },
  passenger_od: {
    label: "Passenger origin-destination survey",
    shortLabel: "Origin / destination",
    description:
      "Short interviews recording where each passenger's trip began and where it will end.",
    childTable: "od_observations",
    feedsAnalyses: ["od_matrix"],
    entryMode: "interview",
  },
  travel_behaviour: {
    label: "Passenger travel behaviour survey",
    shortLabel: "Travel behaviour",
    description:
      "Interviews on travel patterns, trip purpose, frequency and route choice.",
    childTable: "od_observations",
    feedsAnalyses: ["od_matrix"],
    entryMode: "interview",
  },
  speed_delay: {
    label: "Speed and delay survey",
    shortLabel: "Speed / delay",
    description:
      "Travel-time run recording the time taken over each segment and the causes of any delay.",
    childTable: "speed_delay_observations",
    feedsAnalyses: ["speed_delay"],
    entryMode: "run",
  },
  traffic_volume: {
    label: "Traffic volume survey",
    shortLabel: "Traffic volume",
    description: "Directional vehicle counts over fixed intervals.",
    childTable: "traffic_volume_observations",
    feedsAnalyses: ["traffic_volume"],
    entryMode: "interval",
  },
  classified_count: {
    label: "Classified vehicle count",
    shortLabel: "Classified count",
    description: "Vehicle counts broken down by vehicle class.",
    childTable: "traffic_volume_observations",
    feedsAnalyses: ["traffic_volume"],
    entryMode: "interval",
  },
  turning_movement: {
    label: "Intersection turning movement count",
    shortLabel: "Turning movements",
    description:
      "Counts of left, through, right and U-turn movements on each intersection approach.",
    childTable: "traffic_volume_observations",
    feedsAnalyses: ["traffic_volume"],
    entryMode: "interval",
  },
  stop_observation: {
    label: "Stop and station observation",
    shortLabel: "Stop observation",
    description:
      "Inventory and condition of stop infrastructure: shelter, seating, signage, step-free access.",
    childTable: null,
    feedsAnalyses: ["accessibility"],
    entryMode: "single",
  },
  custom: {
    label: "Custom survey",
    shortLabel: "Custom",
    description:
      "A survey built entirely from configured questions. Answers are stored generically and are available for export, but do not feed the built-in analyses.",
    childTable: null,
    feedsAnalyses: [],
    entryMode: "single",
  },
};

export const SURVEY_PERIODS = {
  am_peak: { label: "AM peak", description: "Morning peak period" },
  midday: { label: "Midday", description: "Inter-peak" },
  pm_peak: { label: "PM peak", description: "Evening peak period" },
  off_peak: { label: "Off-peak", description: "Outside the peak periods" },
  evening: { label: "Evening", description: "After the evening peak" },
  full_day: { label: "Full day", description: "Continuous observation" },
  custom: { label: "Custom period", description: "A period defined by the project" },
};

/**
 * Period clock times are NOT defined here.
 *
 * The assignment brief specifies AM peak, PM peak and off-peak observation but
 * does not state the clock times those cover, and they vary by corridor. The
 * project manager sets them per project (held in `projects.metadata.periods`),
 * so Traffix never attributes an observation to a period on the strength of an
 * invented time window.
 */
export const PERIOD_TIMES_ARE_PROJECT_CONFIGURED = true;

export const ROUTE_DIRECTIONS = {
  outbound: { label: "Outbound", description: "Away from the primary terminus" },
  inbound: { label: "Inbound", description: "Towards the primary terminus" },
  bidirectional: { label: "Both directions" },
  loop: { label: "Loop", description: "Circular service with no fixed direction" },
};

/* -------------------------------------------------------------------------- */
/* Instrument templates                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Starting question sets for each survey type.
 *
 * These are TEMPLATES: a manager instantiates one and then adds, removes or
 * edits questions. They are not a fixed schema, and nothing in the application
 * assumes a particular question is present — the analyses state what they need
 * and report a limitation when an input is missing.
 *
 * Deliberately NOT included: specific sample sizes, interview quotas, or clock
 * times for the survey periods. The brief does not specify them, so they are
 * left to the project manager rather than invented here.
 */
export const INSTRUMENT_TEMPLATES = {
  boarding_alighting: {
    title: "Boarding and alighting count",
    description:
      "Record passengers boarding and alighting at each stop along the route.",
    instructions: [
      "Record the run reference before you start, and keep it the same for every stop on this vehicle.",
      "At the FIRST stop of your run, record how many passengers were already on board when the vehicle arrived. If the vehicle starts empty at the terminus, enter 0.",
      "Count boardings and alightings separately at each stop. If you are unsure of a count, record your best count and add a note rather than leaving it blank.",
      "Keep the stops in the order the vehicle visits them.",
    ].join("\n"),
    questions: [
      {
        code: "run_ref",
        label: "Run reference",
        helpText:
          "Any label that identifies this vehicle journey, e.g. R102-AM-01. Use the same value for every stop on this run.",
        questionType: "text",
        isRequired: true,
        mapsTo: "run_ref",
        displayOrder: 10,
      },
      {
        code: "vehicle_ref",
        label: "Vehicle plate or fleet number",
        questionType: "text",
        isRequired: false,
        mapsTo: "vehicle_ref",
        displayOrder: 20,
      },
      {
        code: "stop_sequence",
        label: "Stop number along the route",
        helpText: "The position of this stop in the route order, starting at 1.",
        questionType: "integer",
        isRequired: true,
        mapsTo: "stop_sequence",
        validation: { min: 1, integerOnly: true },
        displayOrder: 30,
      },
      {
        code: "arriving_load",
        label: "Passengers already on board on arrival",
        helpText:
          "Required at the first stop of your run. At the terminus with an empty vehicle, enter 0. Leave blank at later stops.",
        questionType: "integer",
        isRequired: false,
        unit: "passengers",
        mapsTo: "arriving_load",
        validation: { min: 0, max: 300, integerOnly: true },
        displayOrder: 40,
      },
      {
        code: "boardings",
        label: "Passengers boarding",
        questionType: "counter",
        isRequired: true,
        unit: "passengers",
        mapsTo: "boardings",
        validation: { min: 0, max: 300, integerOnly: true },
        displayOrder: 50,
      },
      {
        code: "alightings",
        label: "Passengers alighting",
        questionType: "counter",
        isRequired: true,
        unit: "passengers",
        mapsTo: "alightings",
        validation: { min: 0, max: 300, integerOnly: true },
        displayOrder: 60,
      },
      {
        code: "observed_load",
        label: "Passengers on board after the stop",
        helpText:
          "Optional. A direct count here lets the system cross-check the calculated load profile.",
        questionType: "integer",
        isRequired: false,
        unit: "passengers",
        mapsTo: "observed_load",
        validation: { min: 0, max: 300, integerOnly: true },
        displayOrder: 70,
      },
      {
        code: "passengers_denied",
        label: "Passengers left behind (vehicle full)",
        questionType: "integer",
        isRequired: false,
        unit: "passengers",
        mapsTo: "passengers_denied",
        validation: { min: 0, integerOnly: true },
        displayOrder: 80,
      },
      {
        code: "arrival_time",
        label: "Arrival time at stop",
        questionType: "time",
        isRequired: false,
        mapsTo: "arrival_time",
        displayOrder: 90,
      },
      {
        code: "departure_time",
        label: "Departure time from stop",
        questionType: "time",
        isRequired: false,
        mapsTo: "departure_time",
        displayOrder: 100,
      },
    ],
  },

  passenger_od: {
    title: "Passenger origin-destination interview",
    description:
      "Short interview recording where the passenger's trip started and where it will end.",
    instructions: [
      "Ask about the WHOLE trip, not just the part on this vehicle: where they started from and where they are finally going.",
      "Record a stop where you can. Where the passenger names a place that is not a stop, type the place name instead.",
      "If a passenger declines, move on. Do not guess an answer.",
    ].join("\n"),
    questions: [
      {
        code: "origin_label",
        label: "Where did this trip start?",
        helpText: "The place the passenger left from, in their own words.",
        questionType: "text",
        isRequired: true,
        mapsTo: "origin_label",
        displayOrder: 10,
      },
      {
        code: "origin_stop_id",
        label: "Nearest stop to the origin",
        questionType: "stop_reference",
        isRequired: false,
        mapsTo: "origin_stop_id",
        displayOrder: 20,
      },
      {
        code: "destination_label",
        label: "Where is this trip going?",
        questionType: "text",
        isRequired: true,
        mapsTo: "destination_label",
        displayOrder: 30,
      },
      {
        code: "destination_stop_id",
        label: "Nearest stop to the destination",
        questionType: "stop_reference",
        isRequired: false,
        mapsTo: "destination_stop_id",
        displayOrder: 40,
      },
      {
        code: "trip_purpose",
        label: "Purpose of this trip",
        questionType: "single_select",
        isRequired: false,
        mapsTo: "trip_purpose",
        options: [
          { value: "work", label: "Work" },
          { value: "education", label: "School or college" },
          { value: "business", label: "Business" },
          { value: "shopping", label: "Shopping or market" },
          { value: "health", label: "Health" },
          { value: "social", label: "Visiting or social" },
          { value: "home", label: "Returning home" },
          { value: "other", label: "Other" },
        ],
        displayOrder: 50,
      },
      {
        code: "access_mode",
        label: "How did the passenger reach this stop?",
        questionType: "single_select",
        isRequired: false,
        mapsTo: "access_mode",
        options: [
          { value: "walk", label: "Walked" },
          { value: "moto", label: "Motorcycle taxi" },
          { value: "bicycle", label: "Bicycle" },
          { value: "another_bus", label: "Another bus" },
          { value: "private_car", label: "Private car" },
          { value: "other", label: "Other" },
        ],
        displayOrder: 60,
      },
      {
        code: "access_walk_m",
        label: "Approximate walking distance to this stop",
        helpText:
          "In metres. Ask how many minutes they walked if they do not know the distance, and record the distance you estimate from that.",
        questionType: "decimal",
        isRequired: false,
        unit: "m",
        mapsTo: "access_walk_m",
        validation: { min: 0, max: 10000 },
        visibleWhen: { questionCode: "access_mode", equals: "walk" },
        displayOrder: 70,
      },
      {
        code: "transfers",
        label: "Number of vehicle changes on this trip",
        questionType: "integer",
        isRequired: false,
        mapsTo: "transfers",
        validation: { min: 0, max: 10, integerOnly: true },
        displayOrder: 80,
      },
      {
        code: "fare_paid",
        label: "Fare paid for this leg",
        questionType: "decimal",
        isRequired: false,
        unit: "RWF",
        mapsTo: "fare_paid",
        validation: { min: 0 },
        displayOrder: 90,
      },
      {
        code: "trip_frequency",
        label: "How often is this trip made?",
        questionType: "single_select",
        isRequired: false,
        mapsTo: "trip_frequency",
        options: [
          { value: "daily", label: "Every day" },
          { value: "weekdays", label: "Weekdays only" },
          { value: "few_times_week", label: "A few times a week" },
          { value: "weekly", label: "About once a week" },
          { value: "occasionally", label: "Occasionally" },
          { value: "first_time", label: "First time" },
        ],
        displayOrder: 100,
      },
    ],
  },

  speed_delay: {
    title: "Speed and delay run",
    description:
      "Record the time taken over each segment of the route and the causes of any delay.",
    instructions: [
      "Use the same run reference for every segment of one journey.",
      "Start the timer as the vehicle passes the segment start point and stop it at the segment end point.",
      "Record the distance from the vehicle odometer where you can. If you cannot, leave it blank — the system will fall back to the mapped route distance and will mark the speed as an estimate.",
      "Record stopped time and what caused it. Itemising the delay is what allows it to be attributed later.",
    ].join("\n"),
    questions: [
      {
        code: "run_ref",
        label: "Run reference",
        questionType: "text",
        isRequired: true,
        mapsTo: "run_ref",
        displayOrder: 10,
      },
      {
        code: "segment_sequence",
        label: "Segment number along the route",
        questionType: "integer",
        isRequired: true,
        mapsTo: "segment_sequence",
        validation: { min: 1, integerOnly: true },
        displayOrder: 20,
      },
      {
        code: "travel_time_s",
        label: "Total time over the segment",
        helpText: "From the segment start point to the segment end point, including any stops.",
        questionType: "duration_seconds",
        isRequired: true,
        unit: "s",
        mapsTo: "travel_time_s",
        validation: { min: 1 },
        displayOrder: 30,
      },
      {
        code: "stopped_time_s",
        label: "Time stationary within the segment",
        questionType: "duration_seconds",
        isRequired: false,
        unit: "s",
        mapsTo: "stopped_time_s",
        validation: { min: 0 },
        displayOrder: 40,
      },
      {
        code: "distance_m",
        label: "Distance travelled (odometer)",
        helpText:
          "Leave blank if you have no odometer reading. The mapped route distance will be used and the resulting speed flagged as an estimate.",
        questionType: "decimal",
        isRequired: false,
        unit: "m",
        mapsTo: "distance_m",
        validation: { min: 1 },
        displayOrder: 50,
      },
      {
        code: "stop_count",
        label: "Number of times the vehicle stopped",
        questionType: "integer",
        isRequired: false,
        mapsTo: "stop_count",
        validation: { min: 0, integerOnly: true },
        displayOrder: 60,
      },
      {
        code: "signal_delay_s",
        label: "Delay at traffic signals or junctions",
        questionType: "duration_seconds",
        isRequired: false,
        unit: "s",
        mapsTo: "signal_delay_s",
        validation: { min: 0 },
        displayOrder: 70,
      },
      {
        code: "congestion_delay_s",
        label: "Delay in traffic congestion",
        questionType: "duration_seconds",
        isRequired: false,
        unit: "s",
        mapsTo: "congestion_delay_s",
        validation: { min: 0 },
        displayOrder: 80,
      },
      {
        code: "boarding_delay_s",
        label: "Time spent boarding and alighting passengers",
        questionType: "duration_seconds",
        isRequired: false,
        unit: "s",
        mapsTo: "boarding_delay_s",
        validation: { min: 0 },
        displayOrder: 90,
      },
      {
        code: "delay_cause",
        label: "Main cause of delay on this segment",
        questionType: "single_select",
        isRequired: false,
        mapsTo: "delay_cause",
        options: [
          { value: "none", label: "No significant delay" },
          { value: "congestion", label: "Traffic congestion" },
          { value: "signal", label: "Traffic signal or junction" },
          { value: "boarding", label: "Passenger boarding and alighting" },
          { value: "road_condition", label: "Road surface or works" },
          { value: "parking", label: "Parked or stopped vehicles" },
          { value: "pedestrians", label: "Pedestrian activity" },
          { value: "other", label: "Other" },
        ],
        displayOrder: 100,
      },
    ],
  },

  traffic_volume: {
    title: "Traffic volume count",
    description: "Directional vehicle counts over fixed intervals.",
    instructions: [
      "Set the interval length before you start and keep it the same throughout the count.",
      "Count only vehicles travelling in the direction recorded on your task.",
      "Start a new record for each interval. Do not merge two intervals into one.",
    ].join("\n"),
    questions: [
      {
        code: "interval_start",
        label: "Interval start time",
        questionType: "datetime",
        isRequired: true,
        mapsTo: "interval_start",
        displayOrder: 10,
      },
      {
        code: "interval_minutes",
        label: "Interval length",
        helpText: "Needed to convert the count into an hourly flow rate.",
        questionType: "single_select",
        isRequired: true,
        unit: "min",
        mapsTo: "interval_minutes",
        options: [
          { value: "5", label: "5 minutes" },
          { value: "10", label: "10 minutes" },
          { value: "15", label: "15 minutes" },
          { value: "30", label: "30 minutes" },
          { value: "60", label: "60 minutes" },
        ],
        displayOrder: 20,
      },
      {
        code: "class_counts",
        label: "Vehicle counts by class",
        helpText: "Tally each class separately. The total is calculated for you.",
        questionType: "integer",
        isRequired: true,
        unit: "vehicles",
        mapsTo: "class_counts",
        displayOrder: 30,
      },
      {
        code: "weather",
        label: "Weather during the interval",
        questionType: "single_select",
        isRequired: false,
        mapsTo: "weather",
        options: [
          { value: "dry", label: "Dry" },
          { value: "light_rain", label: "Light rain" },
          { value: "heavy_rain", label: "Heavy rain" },
        ],
        displayOrder: 40,
      },
    ],
  },

  stop_observation: {
    title: "Stop observation",
    description: "Record the infrastructure and condition of a stop.",
    instructions: [
      "Record what is physically present at the stop, not what should be there.",
      "Note anything that would stop a wheelchair user, someone with luggage or a parent with a pushchair from boarding.",
    ].join("\n"),
    questions: [
      {
        code: "has_shelter",
        label: "Is there a shelter?",
        questionType: "boolean",
        isRequired: true,
        displayOrder: 10,
      },
      {
        code: "has_seating",
        label: "Is there seating?",
        questionType: "boolean",
        isRequired: true,
        displayOrder: 20,
      },
      {
        code: "has_signage",
        label: "Is the stop signed?",
        questionType: "boolean",
        isRequired: true,
        displayOrder: 30,
      },
      {
        code: "step_free_access",
        label: "Is boarding step-free?",
        questionType: "boolean",
        isRequired: true,
        displayOrder: 40,
      },
      {
        code: "has_lighting",
        label: "Is there lighting?",
        questionType: "boolean",
        isRequired: false,
        displayOrder: 50,
      },
      {
        code: "surface_condition",
        label: "Condition of the waiting area surface",
        questionType: "single_select",
        isRequired: false,
        options: [
          { value: "paved_good", label: "Paved, good condition" },
          { value: "paved_poor", label: "Paved, poor condition" },
          { value: "unpaved", label: "Unpaved" },
          { value: "none", label: "No defined waiting area" },
        ],
        displayOrder: 60,
      },
      {
        code: "pedestrian_crossing",
        label: "Is there a pedestrian crossing nearby?",
        questionType: "single_select",
        isRequired: false,
        helpText:
          "Important where passengers must cross the road to reach this stop.",
        options: [
          { value: "signalised", label: "Signalised crossing" },
          { value: "marked", label: "Marked crossing, unsignalised" },
          { value: "footbridge", label: "Footbridge or underpass" },
          { value: "none", label: "No crossing provision" },
        ],
        displayOrder: 70,
      },
      {
        code: "observed_waiting_passengers",
        label: "Passengers waiting at the time of observation",
        questionType: "integer",
        isRequired: false,
        unit: "passengers",
        validation: { min: 0, integerOnly: true },
        displayOrder: 80,
      },
      {
        code: "access_notes",
        label: "Notes on access to this stop",
        questionType: "long_text",
        isRequired: false,
        displayOrder: 90,
      },
    ],
  },
};

/** Default vehicle classification. Editable per project. */
export const DEFAULT_VEHICLE_CLASSES = [
  { key: "motorcycle", label: "Motorcycle" },
  { key: "car", label: "Car / taxi" },
  { key: "minibus", label: "Minibus" },
  { key: "bus", label: "Bus / coach" },
  { key: "light_truck", label: "Light goods vehicle" },
  { key: "heavy_truck", label: "Heavy goods vehicle" },
  { key: "bicycle", label: "Bicycle" },
  { key: "other", label: "Other" },
];

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

/** Instantiate a template as insertable instrument + question rows. */
export function instrumentFromTemplate(surveyType, { projectId, createdBy } = {}) {
  const template = INSTRUMENT_TEMPLATES[surveyType];
  if (!template) return null;

  return {
    instrument: {
      project_id: projectId,
      title: template.title,
      description: template.description,
      instructions: template.instructions,
      survey_type: surveyType,
      version: 1,
      is_published: false,
      created_by: createdBy ?? null,
    },
    questions: template.questions.map((q) => ({
      code: q.code,
      label: q.label,
      help_text: q.helpText ?? null,
      question_type: q.questionType,
      unit: q.unit ?? null,
      is_required: q.isRequired ?? false,
      display_order: q.displayOrder ?? 0,
      options: q.options ?? [],
      validation: q.validation ?? {},
      visible_when: q.visibleWhen ?? null,
      maps_to: q.mapsTo ?? null,
    })),
  };
}

/**
 * Check an instrument against the analyses it is meant to feed, and report any
 * required input it is missing.
 *
 * This is how a manager finds out at design time that their instrument will not
 * support a load profile, rather than discovering it after a week of fieldwork.
 */
export function checkInstrumentCoverage(surveyType, questions = []) {
  const type = SURVEY_TYPES[surveyType];
  if (!type) return { analyses: [], warnings: [] };

  const mapped = new Set(questions.map((q) => q.maps_to ?? q.mapsTo).filter(Boolean));
  const warnings = [];

  const analyses = type.feedsAnalyses.map((analysisKind) => {
    const required = Object.entries(MAPPED_FIELDS)
      .filter(([, def]) => def.requiredFor?.includes(analysisKind))
      .map(([key, def]) => ({ key, ...def }));

    const missing = required.filter((r) => !mapped.has(r.key));

    if (missing.length > 0) {
      warnings.push({
        analysisKind,
        missing: missing.map((m) => m.key),
        message: `This instrument cannot support ${analysisKind.replace(/_/g, " ")} analysis: no question is mapped to ${missing
          .map((m) => m.column)
          .join(", ")}.${missing.some((m) => m.note) ? ` ${missing.find((m) => m.note).note}` : ""}`,
      });
    }

    return {
      analysisKind,
      supported: missing.length === 0,
      requiredFields: required.map((r) => r.key),
      missingFields: missing.map((m) => m.key),
    };
  });

  return { analyses, warnings };
}

/** Group questions for display, respecting display_order. */
export function orderQuestions(questions = []) {
  return [...questions].sort(
    (a, b) =>
      (a.display_order ?? a.displayOrder ?? 0) - (b.display_order ?? b.displayOrder ?? 0)
  );
}

/**
 * Decide whether a conditional question should be shown, given the answers so
 * far. A question with no `visible_when` is always shown.
 */
export function isQuestionVisible(question, answers = {}) {
  const condition = question.visible_when ?? question.visibleWhen;
  if (!condition) return true;
  const { questionCode, equals, notEquals, isAnswered } = condition;
  const value = answers[questionCode];

  if (isAnswered !== undefined) {
    const answered = value !== null && value !== undefined && value !== "";
    return isAnswered ? answered : !answered;
  }
  if (equals !== undefined) return value === equals;
  if (notEquals !== undefined) return value !== notEquals;
  return true;
}
