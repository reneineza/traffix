import { describe as group, expect, it } from "vitest";
import { CODING_BASIS, analyseOriginDestination } from "./od-matrix.js";
import { CONFIDENCE } from "./result.js";

function trip({
  o = null,
  d = null,
  oZone = null,
  dZone = null,
  oLabel = null,
  dLabel = null,
  weight = 1,
  purpose = null,
  accessWalkM = null,
  transfers = null,
  status = "validated",
  id = null,
  period = "am_peak",
}) {
  const key = id ?? `obs-${o ?? oLabel}-${d ?? dLabel}-${Math.random()}`;
  return {
    id: key,
    observation_id: key,
    status,
    period,
    observed_date: "2026-03-04",
    route_id: "route-102",
    route_number: "102",
    origin_stop_name: o ? `Name ${o}` : null,
    destination_stop_name: d ? `Name ${d}` : null,
    origin_zone_name: oZone ? `Zone ${oZone}` : null,
    destination_zone_name: dZone ? `Zone ${dZone}` : null,
    payload: {
      route_id: "route-102",
      origin_stop_id: o,
      destination_stop_id: d,
      origin_zone_id: oZone,
      destination_zone_id: dZone,
      origin_label: oLabel,
      destination_label: dLabel,
      trip_purpose: purpose,
      access_walk_m: accessWalkM,
      transfers,
      weight,
    },
  };
}

/** 30 identical trips, enough to clear the small-sample caution. */
function manyTrips(o, d, n) {
  return Array.from({ length: n }, (_, i) =>
    trip({ o, d, id: `obs-${o}-${d}-${i}` })
  );
}

group("analyseOriginDestination", () => {
  it("tallies trips into matrix cells", () => {
    const result = analyseOriginDestination([
      trip({ o: "A", d: "B", id: "1" }),
      trip({ o: "A", d: "B", id: "2" }),
      trip({ o: "A", d: "C", id: "3" }),
    ]);

    const cells = Object.fromEntries(
      result.data.cells.map((c) => [`${c.originKey}-${c.destinationKey}`, c.trips])
    );
    expect(cells["A-B"]).toBe(2);
    expect(cells["A-C"]).toBe(1);
    expect(result.data.totals.trips).toBe(3);
    expect(result.data.totals.interviews).toBe(3);
  });

  it("computes productions and attractions", () => {
    const result = analyseOriginDestination([
      trip({ o: "A", d: "C", id: "1" }),
      trip({ o: "A", d: "C", id: "2" }),
      trip({ o: "B", d: "C", id: "3" }),
    ]);

    const prod = Object.fromEntries(result.data.productions.map((p) => [p.key, p.trips]));
    const attr = Object.fromEntries(result.data.attractions.map((a) => [a.key, a.trips]));
    expect(prod.A).toBe(2);
    expect(prod.B).toBe(1);
    expect(attr.C).toBe(3);
  });

  it("reports cell shares of total movement", () => {
    const result = analyseOriginDestination([
      ...manyTrips("A", "B", 75),
      ...manyTrips("A", "C", 25),
    ]);
    const ab = result.data.cells.find((c) => c.destinationKey === "B");
    expect(ab.share).toBeCloseTo(0.75, 4);
  });

  it("does not expand the sample unless weights were requested and present", () => {
    const result = analyseOriginDestination(manyTrips("A", "B", 30));

    expect(result.data.weighted).toBe(false);
    expect(result.data.totals.trips).toBe(30);
    expect(result.limitations.join(" ")).toMatch(/not an estimate of total travel/i);
    expect(result.confidence).toBe(CONFIDENCE.MEASURED);
  });

  it("applies expansion weights when asked, and marks the result estimated", () => {
    const result = analyseOriginDestination(
      Array.from({ length: 30 }, (_, i) =>
        trip({ o: "A", d: "B", weight: 4, id: `w-${i}` })
      ),
      { applyWeights: true }
    );

    expect(result.data.weighted).toBe(true);
    expect(result.data.totals.trips).toBe(120);
    expect(result.data.totals.interviews).toBe(30);
    expect(result.confidence).toBe(CONFIDENCE.ESTIMATED);
    expect(result.assumptions.expansionWeights).toBeDefined();
  });

  it("says so when expansion is requested but every weight is 1", () => {
    const result = analyseOriginDestination(manyTrips("A", "B", 30), {
      applyWeights: true,
    });
    expect(result.data.weighted).toBe(false);
    expect(result.limitations.join(" ")).toMatch(/every observation carries a weight of 1/i);
  });

  it("counts trips it cannot code rather than dropping them silently", () => {
    const result = analyseOriginDestination([
      ...manyTrips("A", "B", 30),
      trip({ o: "A", d: null, id: "uncodable" }),
    ]);

    expect(result.data.totals.uncoded).toBe(1);
    expect(result.limitations.join(" ")).toMatch(/could not be coded/i);
    expect(result.confidence).toBe(CONFIDENCE.PARTIAL);
  });

  it("codes to zones when the zone basis is chosen", () => {
    const result = analyseOriginDestination(
      [
        trip({ oZone: "Z1", dZone: "Z2", id: "1" }),
        trip({ oZone: "Z1", dZone: "Z2", id: "2" }),
      ],
      { basis: CODING_BASIS.ZONE }
    );

    expect(result.data.basis).toBe("zone");
    expect(result.data.cells[0].trips).toBe(2);
    expect(result.data.cells[0].originLabel).toBe("Zone Z1");
  });

  it("merges place names that differ only by case and whitespace", () => {
    const result = analyseOriginDestination(
      [
        trip({ oLabel: "Muhima", dLabel: "Nyabugogo", id: "1" }),
        trip({ oLabel: " muhima ", dLabel: "nyabugogo", id: "2" }),
      ],
      { basis: CODING_BASIS.LABEL }
    );

    expect(result.data.cells).toHaveLength(1);
    expect(result.data.cells[0].trips).toBe(2);
  });

  it("returns insufficient when nothing can be coded on the chosen basis", () => {
    const result = analyseOriginDestination(
      [trip({ oLabel: "Muhima", dLabel: "Nyabugogo", id: "1" })],
      { basis: CODING_BASIS.STOP }
    );

    expect(result.confidence).toBe(CONFIDENCE.INSUFFICIENT);
    expect(result.limitations.join(" ")).toMatch(/coding basis/i);
  });

  it("builds a dense matrix ordered by movement weight", () => {
    const result = analyseOriginDestination([
      ...manyTrips("A", "X", 50),
      ...manyTrips("B", "X", 10),
      ...manyTrips("A", "Y", 5),
    ]);

    // A produces the most, so it is the first matrix row.
    expect(result.data.matrix[0].originKey).toBe("A");
    expect(result.data.matrix[0].rowTotal).toBe(55);
    // X attracts the most, so it is the first column.
    expect(result.data.destinationOrder[0].key).toBe("X");
  });

  it("summarises trip characteristics", () => {
    const result = analyseOriginDestination([
      trip({ o: "A", d: "B", purpose: "work", accessWalkM: 200, transfers: 0, id: "1" }),
      trip({ o: "A", d: "B", purpose: "work", accessWalkM: 400, transfers: 1, id: "2" }),
      trip({ o: "A", d: "B", purpose: "education", accessWalkM: 600, transfers: 0, id: "3" }),
    ]);

    const tc = result.data.tripCharacteristics;
    expect(tc.accessWalkM.mean).toBeCloseTo(400, 2);
    expect(tc.transfers.mean).toBeCloseTo(1 / 3, 4);
    const byPurpose = Object.fromEntries(tc.byPurpose.map((p) => [p.category, p.trips]));
    expect(byPurpose.work).toBe(2);
    expect(byPurpose.education).toBe(1);
  });

  it("notes the absence of walking distances", () => {
    const result = analyseOriginDestination(manyTrips("A", "B", 30));
    expect(result.limitations.join(" ")).toMatch(/no access or egress walking distances/i);
  });

  it("cautions on a small overall sample", () => {
    const result = analyseOriginDestination([
      trip({ o: "A", d: "B", id: "1" }),
      trip({ o: "A", d: "B", id: "2" }),
    ]);
    expect(result.limitations.join(" ")).toMatch(/small sample/i);
    expect(result.confidence).toBe(CONFIDENCE.PARTIAL);
  });

  it("cautions on thin individual cells", () => {
    const result = analyseOriginDestination([
      ...manyTrips("A", "B", 30),
      trip({ o: "C", d: "D", id: "thin" }),
    ]);
    expect(result.limitations.join(" ")).toMatch(/fewer than 5 interviews/i);
  });

  it("marks a group of uncoded rows as the reason for insufficiency", () => {
    const result = analyseOriginDestination([]);
    expect(result.confidence).toBe(CONFIDENCE.INSUFFICIENT);
    expect(result.data).toBeNull();
  });
});
