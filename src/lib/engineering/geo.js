/**
 * Geodesic helpers for Traffix spatial calculations.
 *
 * These exist so that accessibility and route-geometry work can run in the
 * browser and in tests without a PostGIS round trip. Where a calculation is
 * better done in the database (spatial joins, buffer intersections over many
 * features), the PostGIS function is used instead — see
 * `public.stop_catchments` and `public.recompute_route_stop_chainage`.
 *
 * All coordinates are [longitude, latitude] in WGS84 degrees, matching GeoJSON
 * axis order. Distances are returned in metres.
 */

const EARTH_RADIUS_M = 6_371_008.8; // IUGG mean earth radius

const toRad = (deg) => (deg * Math.PI) / 180;

/**
 * Great-circle distance between two points, by the haversine formula.
 *
 *   a = sin²(Δφ/2) + cos φ1 · cos φ2 · sin²(Δλ/2)
 *   d = 2R · atan2(√a, √(1−a))
 *
 * Accurate to well under a metre over corridor-scale distances, which is far
 * finer than the positional accuracy of a phone GPS fix.
 */
export function haversineM([lon1, lat1], [lon2, lat2]) {
  if (![lon1, lat1, lon2, lat2].every((n) => Number.isFinite(n))) return null;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Total length of a LineString coordinate array, in metres. */
export function lineLengthM(coordinates) {
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  let total = 0;
  for (let i = 0; i < coordinates.length - 1; i += 1) {
    const d = haversineM(coordinates[i], coordinates[i + 1]);
    if (d === null) return null;
    total += d;
  }
  return total;
}

/**
 * Cumulative distance to each vertex of a LineString.
 * Returns an array the same length as `coordinates`, starting at 0.
 */
export function cumulativeLengths(coordinates) {
  if (!Array.isArray(coordinates) || coordinates.length === 0) return [];
  const out = [0];
  for (let i = 0; i < coordinates.length - 1; i += 1) {
    const d = haversineM(coordinates[i], coordinates[i + 1]) ?? 0;
    out.push(out[i] + d);
  }
  return out;
}

/**
 * Perpendicular distance from a point to a line segment, and the closest
 * point on that segment.
 *
 * Works in a local equirectangular projection centred on the point, which is
 * accurate for the short segments involved in snapping a stop to a route.
 */
export function pointToSegment(point, segStart, segEnd) {
  const [px, py] = point;
  const latScale = Math.cos(toRad(py));

  // Project to local metres so the vector maths is Euclidean.
  const toLocal = ([lon, lat]) => [
    (lon - px) * latScale * 111_320,
    (lat - py) * 110_540,
  ];

  const [ax, ay] = toLocal(segStart);
  const [bx, by] = toLocal(segEnd);

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  // Degenerate segment: both endpoints coincide.
  if (lenSq === 0) {
    return {
      distanceM: Math.hypot(ax, ay),
      t: 0,
      closest: segStart,
    };
  }

  // Projection parameter, clamped to the segment.
  let t = -(ax * dx + ay * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));

  const cx = ax + t * dx;
  const cy = ay + t * dy;

  return {
    distanceM: Math.hypot(cx, cy),
    t,
    closest: [
      segStart[0] + t * (segEnd[0] - segStart[0]),
      segStart[1] + t * (segEnd[1] - segStart[1]),
    ],
  };
}

/**
 * Snap a point onto a LineString: the nearest point on the line, its offset
 * from the line, and its chainage along the line.
 *
 * This is the client-side counterpart of `recompute_route_stop_chainage`, used
 * when a user drags a stop on the map and the UI needs to show the resulting
 * chainage before anything is saved.
 */
export function snapToLine(point, coordinates) {
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;

  const cumulative = cumulativeLengths(coordinates);
  let best = null;

  for (let i = 0; i < coordinates.length - 1; i += 1) {
    const result = pointToSegment(point, coordinates[i], coordinates[i + 1]);
    const segLength = haversineM(coordinates[i], coordinates[i + 1]) ?? 0;
    const chainage = cumulative[i] + result.t * segLength;

    if (!best || result.distanceM < best.offsetM) {
      best = {
        offsetM: result.distanceM,
        chainageM: chainage,
        closest: result.closest,
        segmentIndex: i,
      };
    }
  }

  return best;
}

/**
 * Approximate a geodesic circle as a GeoJSON Polygon.
 *
 * Used for straight-line stop catchments. The result is a POLYGON of
 * `steps` vertices; 64 is visually smooth at city zoom levels while staying
 * light enough to render dozens of catchments at once.
 *
 * This is an as-the-crow-flies buffer. It is NOT a pedestrian-network walking
 * area, and callers must label it as such — see `accessibility.js`.
 */
export function circlePolygon([lon, lat], radiusM, steps = 64) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || !(radiusM > 0)) return null;

  const coords = [];
  const latScale = Math.cos(toRad(lat));

  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * 2 * Math.PI;
    // Convert the metre offset back to degrees at this latitude.
    const dLat = (radiusM * Math.sin(theta)) / 110_540;
    const dLon = (radiusM * Math.cos(theta)) / (111_320 * (latScale || 1e-6));
    coords.push([lon + dLon, lat + dLat]);
  }

  return { type: "Polygon", coordinates: [coords] };
}

/** Axis-aligned bounding box of a set of [lon, lat] points. */
export function boundsOf(points) {
  const valid = points.filter(
    (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])
  );
  if (valid.length === 0) return null;

  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;

  for (const [lon, lat] of valid) {
    if (lon < minLon) minLon = lon;
    if (lat < minLat) minLat = lat;
    if (lon > maxLon) maxLon = lon;
    if (lat > maxLat) maxLat = lat;
  }

  return { minLon, minLat, maxLon, maxLat };
}

/**
 * Leaflet-style bounds [[south, west], [north, east]] from [lon, lat] points.
 * Leaflet takes latitude first, which is the opposite of GeoJSON.
 */
export function leafletBounds(points, { padding = 0 } = {}) {
  const b = boundsOf(points);
  if (!b) return null;
  return [
    [b.minLat - padding, b.minLon - padding],
    [b.maxLat + padding, b.maxLon + padding],
  ];
}

/**
 * Point-in-polygon test by ray casting. `polygon` is a GeoJSON Polygon
 * coordinate array (first ring is the exterior, any others are holes).
 */
export function pointInPolygon([x, y], rings) {
  if (!Array.isArray(rings) || rings.length === 0) return false;

  const inRing = (ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      const intersects =
        yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
      if (intersects) inside = !inside;
    }
    return inside;
  };

  if (!inRing(rings[0])) return false;
  // Inside the exterior ring, but a hole excludes it.
  for (let h = 1; h < rings.length; h += 1) {
    if (inRing(rings[h])) return false;
  }
  return true;
}

/** Convert a PostGIS GeoJSON geometry (string or object) to coordinates. */
export function parseGeometry(geom) {
  if (!geom) return null;
  if (typeof geom === "string") {
    try {
      return JSON.parse(geom);
    } catch {
      return null;
    }
  }
  return geom;
}

/** Extract [lon, lat] from a GeoJSON Point, whatever form it arrives in. */
export function pointCoords(geom) {
  const parsed = parseGeometry(geom);
  if (parsed?.type === "Point" && Array.isArray(parsed.coordinates)) {
    return parsed.coordinates;
  }
  return null;
}

/** Extract the coordinate array from a GeoJSON LineString. */
export function lineCoords(geom) {
  const parsed = parseGeometry(geom);
  if (parsed?.type === "LineString" && Array.isArray(parsed.coordinates)) {
    return parsed.coordinates;
  }
  // Accept a MultiLineString by concatenating its parts in order.
  if (parsed?.type === "MultiLineString" && Array.isArray(parsed.coordinates)) {
    return parsed.coordinates.flat();
  }
  return null;
}
