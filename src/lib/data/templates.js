/**
 * Project templates.
 *
 * A template is a starting configuration: study metadata, survey groups,
 * routes, survey instruments and fieldwork periods. It saves a project manager
 * from configuring a familiar study type from nothing.
 *
 * WHAT TEMPLATES DO NOT CONTAIN
 * -----------------------------
 * No survey observations, no student names, no measured route geometry, and no
 * clock times for the survey periods. Those are either real data that must be
 * collected, or decisions that belong to the project manager. Where the
 * governing brief does not specify something, the template leaves it blank and
 * says why rather than inventing a plausible value.
 *
 * Route alignments in particular are created WITHOUT geometry. The corridor
 * template records each route's number, name and ordered place sequence as
 * stated in the assignment brief, and the engineer then draws or imports the
 * actual alignment during reconnaissance. Traffix does not fabricate a line on
 * a map and present it as a surveyed route.
 */

/* -------------------------------------------------------------------------- */
/* Kanogo–Nyabugogo Corridor Transit Study                                    */
/* -------------------------------------------------------------------------- */

/**
 * The first real deployment: a Year 4 transportation engineering field study.
 *
 * Every value below is taken from the assignment brief. Nothing has been
 * added to make the configuration look more complete than the brief is.
 */
export const KANOGO_NYABUGOGO_TEMPLATE = {
  key: "kanogo_nyabugogo_corridor",
  label: "Kanogo–Nyabugogo Corridor Transit Study",
  category: "Academic field study",
  summary:
    "Empirical field study of passenger demand and the operational viability of rerouting selected bus routes via the upper road (DBL) rather than the lower road, while maintaining passenger access to Sopetrade, Péage, Rond-Point, Muhima and Nyabugogo.",

  project: {
    name: "Kanogo–Nyabugogo Corridor Transit Study",
    code: "TE80764-KN",
    client_name: "Ecofleet",
    study_type: "transit_corridor_study",
    status: "planning",
    study_area_name: "Kanogo–Nyabugogo corridor, Kigali",
    description:
      "An empirical field study establishing actual passenger demand along the Kanogo–Nyabugogo corridor, and assessing the operational viability of rerouting certain bus routes via the upper road (DBL) as opposed to the lower road. The study compares passenger access, traffic conditions, travel time, efficiency, delays, transfer penalties and walking penalties between the two alignments, and develops viable route configurations for comparison.",
    objectives: [
      "Establish stop-level passenger demand through boarding and alighting counts, including time-of-day variation across AM peak, PM peak and off-peak periods.",
      "Measure directional passenger flows and construct passenger load profiles for each study route.",
      "Compare accessibility on the lower road with accessibility on the upper road (DBL), particularly around Sopetrade, Péage and Muhima.",
      "Assess road traffic conditions and collect travel-time observations along both alignments.",
      "Assess the operational impacts of diverting selected routes via DBL, including efficiency, delays, transfer penalties and walking penalties.",
      "Develop viable route configurations and compare them on passenger demand, route coverage, access and operational efficiency.",
      "Produce a comprehensive technical research report for Ecofleet senior management with evidence-based recommendations.",
    ],

    /**
     * Academic context, held as structured metadata so the project dashboard
     * can display it and reports can cite it.
     */
    metadata: {
      academic: {
        moduleCode: "TE80764",
        moduleName: "Transport Project Design (Annual Pattern)",
        programme: "Y4 TRE",
        academicYear: "2026–2027",
        semester: "I",
        classSize: 29,
        groupCount: 5,
      },
      /**
       * Access points the study must preserve, from the brief. These are the
       * locations whose accessibility is compared between alignments.
       */
      keyAccessPoints: [
        "Sopetrade",
        "Péage",
        "Rond-Point (Lon Point)",
        "Muhima",
        "Nyabugogo",
      ],
      /**
       * Observation window. The brief specifies one week of observation but
       * does not state the clock times covered by each period, so those are
       * left for the project manager to set. Traffix will not attribute an
       * observation to a period on the strength of an invented time window.
       */
      observation: {
        durationDescription: "One week of observation, as specified in the assignment brief.",
        periodsRequired: ["am_peak", "pm_peak", "off_peak"],
        periodTimesConfigured: false,
        periodTimesNote:
          "The assignment brief specifies AM peak, PM peak and off-peak observation but does not state the clock times each period covers. Set them in Survey Management before fieldwork so observations are attributed correctly.",
      },
      /**
       * External reference named in the brief. Recorded as a reference only —
       * no integration is claimed or implemented.
       */
      externalReferences: [
        {
          name: "Ecofleet route and live bus tracking website",
          url: "https://bisi.ecofleet.rw",
          purpose:
            "Students are instructed to look up their group's route, stops and alignment before and during reconnaissance.",
          integrationStatus: "reference_only",
          note: "Traffix does not read from this site. No public API has been confirmed and no authorised data-access method has been established, so route and stop records are created manually or imported from GeoJSON.",
        },
      ],
      deliverable: {
        title: "Comprehensive Technical Research Report",
        audience: "Ecofleet senior management",
        requiredSections: [
          "Methodology and mobilisation plan, including survey design, sampling and team deployment",
          "Demand, accessibility and traffic findings, including lower versus DBL alignment comparison",
          "Comparative scenario evaluation, including baseline versus alternative route options",
          "Evidence-based recommendations, including prioritised route adjustments and implementation steps",
        ],
      },
    },
  },

  /**
   * The five survey groups and their route assignments, exactly as given in
   * the brief. `plannedSize` is the group size stated there; actual membership
   * is populated as students accept their invitations.
   *
   * The brief notes these must be the same groups formed for Construction
   * Planning and Equipment Management, so the lecturer assigns real people to
   * them. No student names are invented.
   */
  groups: [
    {
      name: "G1",
      label: "Group 1 — Route 102",
      plannedSize: 6,
      colour: "#2864a5",
      route: {
        route_number: "102",
        name: "Kabuga – Nyabugogo",
        origin_name: "Kabuga",
        destination_name: "Nyabugogo",
        direction: "bidirectional",
        operator_name: "Ecofleet",
        /**
         * Place sequence from the brief. These become stop records to be
         * verified and positioned during reconnaissance — they are not
         * surveyed coordinates.
         */
        alignmentSequence: [
          "Kabuga",
          "Mulindi",
          "Remera",
          "Sonatubes",
          "Rwandex",
          "Nyabugogo",
        ],
      },
    },
    {
      name: "G2",
      label: "Group 2 — Route 214",
      plannedSize: 5,
      colour: "#36866b",
      route: {
        route_number: "214",
        name: "Nyanza – Nyabugogo",
        origin_name: "Nyanza",
        destination_name: "Nyabugogo",
        direction: "bidirectional",
        operator_name: "Ecofleet",
        alignmentSequence: ["Nyanza", "Gatenga (Magerwa)", "Nyabugogo"],
      },
    },
    {
      name: "G3",
      label: "Group 3 — Route 212",
      plannedSize: 6,
      colour: "#d89b36",
      route: {
        route_number: "212",
        name: "St. Joseph – Nyabugogo",
        origin_name: "St. Joseph",
        destination_name: "Nyabugogo",
        direction: "bidirectional",
        operator_name: "Ecofleet",
        alignmentSequence: [
          "St. Joseph",
          "Kicukiro Centre de Santé",
          "Sonatubes",
          "Rwandex",
          "Nyabugogo",
        ],
      },
    },
    {
      name: "G4",
      label: "Group 4 — Route 206",
      plannedSize: 6,
      colour: "#6d87ac",
      route: {
        route_number: "206",
        name: "Bwerankoli – Nyabugogo",
        origin_name: "Bwerankoli",
        destination_name: "Nyabugogo",
        direction: "bidirectional",
        operator_name: "Ecofleet",
        alignmentSequence: [
          "Bwerankoli",
          "Gikondo (Nyenyeli)",
          "Rwampara",
          "Rugunga",
          "Nyabugogo",
        ],
      },
    },
    {
      name: "G5",
      label: "Group 5 — Route 419",
      plannedSize: 6,
      colour: "#a33227",
      route: {
        route_number: "419",
        name: "Nyabugogo – Miduha",
        origin_name: "Nyabugogo",
        destination_name: "Miduha",
        direction: "bidirectional",
        operator_name: "Ecofleet",
        alignmentSequence: [
          "Nyabugogo",
          "Kanogo",
          "Akarekare",
          "Cyumbati",
          "Miduha",
        ],
      },
    },
  ],

  /**
   * Alignments created for each route: the existing lower-road path and the
   * proposed upper-road (DBL) alternative. Both are created WITHOUT geometry —
   * the engineer draws or imports the real path during reconnaissance.
   */
  alignmentsPerRoute: [
    {
      name: "Lower road (existing)",
      kind: "baseline",
      is_active: true,
      description:
        "The alignment currently in service, following the lower road. Draw or import the geometry during reconnaissance.",
    },
    {
      name: "Upper road (DBL) — proposed",
      kind: "alternative",
      is_active: false,
      description:
        "Proposed alternative alignment via the upper road (DBL). Draw or import the geometry during reconnaissance, then compare against the baseline in Scenario Evaluation.",
    },
  ],

  /** Survey instruments to create, from the instrument templates. */
  instruments: [
    "boarding_alighting",
    "passenger_od",
    "speed_delay",
    "traffic_volume",
    "stop_observation",
  ],

  /**
   * Scenarios seeded for the comparison the brief asks for. Assumptions are
   * left empty: a transfer penalty or walking speed must be stated and
   * attributed by the engineer, not supplied by the template.
   */
  scenarios: [
    {
      name: "Baseline — existing lower road",
      code: "BASE",
      is_baseline: true,
      description:
        "Current service pattern with all study routes following the lower road. The reference against which alternatives are compared.",
      assumptions: {},
    },
    {
      name: "Alternative — selected routes via DBL",
      code: "ALT-DBL",
      is_baseline: false,
      description:
        "Selected routes diverted via the upper road (DBL). Choose which routes to divert and which stops each scenario serves, then record the operational and behavioural assumptions the comparison depends on.",
      assumptions: {},
    },
  ],

  /** Shown on the template card so the manager knows what they will get. */
  creates: [
    "1 project with the module details and study objectives",
    "5 survey groups with their planned sizes (6, 5, 6, 6, 6 — 29 students)",
    "5 routes with their stated place sequences",
    "10 route alignments (lower road baseline and upper road DBL alternative per route)",
    "Stop records for each named place, awaiting coordinates from reconnaissance",
    "5 survey instruments: boarding/alighting, passenger OD, speed-delay, traffic volume, stop observation",
    "2 scenarios: baseline and DBL alternative",
  ],

  /** Stated plainly on the template card, so nothing is implied. */
  excludes: [
    "No student names — invite students and assign them to their existing groups",
    "No route geometry — draw or import each alignment during reconnaissance",
    "No stop coordinates — position stops on the map during reconnaissance",
    "No survey observations — these come from fieldwork",
    "No survey period clock times, sample sizes or questionnaire quotas — the brief does not specify these, so set them to suit the study",
  ],
};

/* -------------------------------------------------------------------------- */
/* Generic templates                                                          */
/* -------------------------------------------------------------------------- */

export const BLANK_TEMPLATE = {
  key: "blank",
  label: "Blank project",
  category: "General",
  summary:
    "An empty project. Configure the transport network, survey instruments and teams yourself.",
  project: {
    study_type: "other",
    status: "planning",
    objectives: [],
    metadata: {},
  },
  groups: [],
  alignmentsPerRoute: [],
  instruments: [],
  scenarios: [],
  creates: ["1 empty project"],
  excludes: [],
};

export const PASSENGER_DEMAND_TEMPLATE = {
  key: "passenger_demand_study",
  label: "Passenger demand study",
  category: "Public transport",
  summary:
    "A route-level demand study: boarding and alighting counts with load profiles, plus optional origin-destination interviews.",
  project: {
    study_type: "passenger_demand_study",
    status: "planning",
    objectives: [
      "Establish stop-level boarding and alighting demand by time period and direction.",
      "Construct passenger load profiles and identify the peak load section.",
      "Identify the stops carrying the greatest share of demand.",
    ],
    metadata: {
      observation: {
        periodsRequired: ["am_peak", "pm_peak", "off_peak"],
        periodTimesConfigured: false,
        periodTimesNote:
          "Set the clock times for each survey period before fieldwork begins.",
      },
    },
  },
  groups: [],
  alignmentsPerRoute: [
    {
      name: "Existing alignment",
      kind: "baseline",
      is_active: true,
      description: "The alignment currently in service.",
    },
  ],
  instruments: ["boarding_alighting", "passenger_od"],
  scenarios: [],
  creates: [
    "1 project with demand study objectives",
    "2 survey instruments: boarding/alighting and passenger OD",
  ],
  excludes: [
    "No routes or stops — add them manually or import from GeoJSON",
    "No survey observations",
  ],
};

export const TRAFFIC_STUDY_TEMPLATE = {
  key: "traffic_volume_study",
  label: "Traffic volume study",
  category: "Traffic engineering",
  summary:
    "Classified vehicle counts with hourly flow profiles, peak hour analysis and traffic composition.",
  project: {
    study_type: "traffic_volume_study",
    status: "planning",
    objectives: [
      "Measure directional traffic volumes by vehicle class over the study period.",
      "Establish hourly flow profiles and identify the peak hour.",
      "Determine traffic composition and the directional split.",
    ],
    metadata: {},
  },
  groups: [],
  alignmentsPerRoute: [],
  instruments: ["traffic_volume"],
  scenarios: [],
  creates: [
    "1 project with traffic study objectives",
    "1 traffic volume survey instrument",
  ],
  excludes: [
    "No road segments or count locations — add them manually",
    "No survey observations",
  ],
};

export const SPEED_DELAY_TEMPLATE = {
  key: "speed_delay_study",
  label: "Speed and delay study",
  category: "Traffic engineering",
  summary:
    "Travel-time runs producing journey times, segment speeds, delay attribution and travel-time reliability.",
  project: {
    study_type: "speed_delay_study",
    status: "planning",
    objectives: [
      "Measure end-to-end journey times and segment travel times by direction and period.",
      "Attribute delay to signals, congestion and passenger boarding.",
      "Assess travel-time reliability across repeated runs.",
    ],
    metadata: {},
  },
  groups: [],
  alignmentsPerRoute: [
    {
      name: "Existing alignment",
      kind: "baseline",
      is_active: true,
      description: "The alignment currently in service.",
    },
  ],
  instruments: ["speed_delay"],
  scenarios: [],
  creates: [
    "1 project with speed and delay objectives",
    "1 speed-delay survey instrument",
  ],
  excludes: [
    "No routes or road segments — add them manually",
    "No survey observations",
    "No reference free-flow speed — supply and attribute one to report delay against free-flow conditions",
  ],
};

export const TEMPLATES = [
  KANOGO_NYABUGOGO_TEMPLATE,
  PASSENGER_DEMAND_TEMPLATE,
  TRAFFIC_STUDY_TEMPLATE,
  SPEED_DELAY_TEMPLATE,
  BLANK_TEMPLATE,
];

export function templateByKey(key) {
  return TEMPLATES.find((t) => t.key === key) ?? null;
}
