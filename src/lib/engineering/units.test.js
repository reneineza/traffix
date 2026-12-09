import { describe as group, expect, it } from "vitest";
import {
  coefficientOfVariation,
  describe,
  formatDistance,
  formatDuration,
  formatNumber,
  mean,
  median,
  percentile,
  round,
  speedKph,
  stdDev,
  toCount,
  toHourlyRate,
  toNumber,
  travelTimeS,
} from "./units.js";

group("speedKph", () => {
  it("computes a known speed correctly", () => {
    // 1000 m in 120 s = 1 km in 2 min = 30 km/h
    expect(speedKph(1000, 120)).toBeCloseTo(30, 6);
  });

  it("handles a worked corridor example", () => {
    // 4.2 km covered in 14 minutes (840 s) -> 18 km/h
    expect(speedKph(4200, 840)).toBeCloseTo(18, 6);
  });

  it("refuses to produce a speed from a zero or negative duration", () => {
    expect(speedKph(1000, 0)).toBeNull();
    expect(speedKph(1000, -5)).toBeNull();
  });

  it("returns null rather than guessing when an input is missing", () => {
    expect(speedKph(null, 120)).toBeNull();
    expect(speedKph(1000, null)).toBeNull();
    expect(speedKph(undefined, undefined)).toBeNull();
  });

  it("rejects a negative distance", () => {
    expect(speedKph(-100, 60)).toBeNull();
  });
});

group("travelTimeS", () => {
  it("inverts speedKph", () => {
    const t = travelTimeS(4200, 18);
    expect(t).toBeCloseTo(840, 6);
    expect(speedKph(4200, t)).toBeCloseTo(18, 6);
  });

  it("returns null for a non-positive speed", () => {
    expect(travelTimeS(1000, 0)).toBeNull();
    expect(travelTimeS(1000, -10)).toBeNull();
  });
});

group("toHourlyRate", () => {
  it("scales a 15-minute count to an hourly flow", () => {
    expect(toHourlyRate(120, 15)).toBe(480);
  });

  it("leaves a 60-minute count unchanged", () => {
    expect(toHourlyRate(350, 60)).toBe(350);
  });

  it("scales a 5-minute count", () => {
    expect(toHourlyRate(10, 5)).toBe(120);
  });

  it("rejects a zero interval", () => {
    expect(toHourlyRate(100, 0)).toBeNull();
  });
});

group("toNumber", () => {
  it("keeps an empty string distinct from zero", () => {
    // "not answered" must never become 0 passengers.
    expect(toNumber("")).toBeNull();
    expect(toNumber(null)).toBeNull();
    expect(toNumber(undefined)).toBeNull();
    expect(toNumber("0")).toBe(0);
    expect(toNumber(0)).toBe(0);
  });

  it("parses numeric strings with surrounding whitespace", () => {
    expect(toNumber(" 42 ")).toBe(42);
    expect(toNumber("3.5")).toBe(3.5);
  });

  it("rejects non-numeric text", () => {
    expect(toNumber("abc")).toBeNull();
    expect(toNumber("12abc")).toBeNull();
  });

  it("rejects NaN and Infinity", () => {
    expect(toNumber(NaN)).toBeNull();
    expect(toNumber(Infinity)).toBeNull();
  });
});

group("toCount", () => {
  it("rounds to a whole number of people", () => {
    expect(toCount("12")).toBe(12);
    expect(toCount(12.4)).toBe(12);
    expect(toCount(12.6)).toBe(13);
  });

  it("rejects negative passenger counts", () => {
    expect(toCount(-1)).toBeNull();
    expect(toCount("-5")).toBeNull();
  });

  it("accepts zero", () => {
    expect(toCount(0)).toBe(0);
  });
});

group("descriptive statistics", () => {
  const sample = [10, 12, 14, 16, 18];

  it("computes the mean", () => {
    expect(mean(sample)).toBe(14);
  });

  it("computes the median for odd and even counts", () => {
    expect(median(sample)).toBe(14);
    expect(median([10, 20, 30, 40])).toBe(25);
  });

  it("uses the Bessel-corrected sample standard deviation", () => {
    // variance = (16+4+0+4+16)/4 = 10 ; sd = sqrt(10)
    expect(stdDev(sample)).toBeCloseTo(Math.sqrt(10), 10);
  });

  it("returns null for the standard deviation of a single observation", () => {
    // One observation says nothing about spread.
    expect(stdDev([5])).toBeNull();
    expect(stdDev([])).toBeNull();
  });

  it("computes the coefficient of variation", () => {
    expect(coefficientOfVariation(sample)).toBeCloseTo(Math.sqrt(10) / 14, 10);
  });

  it("returns null for CV when the mean is zero", () => {
    expect(coefficientOfVariation([-5, 5])).toBeNull();
  });

  it("ignores non-finite values rather than propagating NaN", () => {
    expect(mean([10, NaN, 20, null, undefined, 30])).toBe(20);
  });

  it("computes linear-interpolated percentiles (R-7)", () => {
    const v = [1, 2, 3, 4, 5];
    expect(percentile(v, 0)).toBe(1);
    expect(percentile(v, 1)).toBe(5);
    expect(percentile(v, 0.5)).toBe(3);
    // index = 0.25 * 4 = 1 -> exactly the second element
    expect(percentile(v, 0.25)).toBe(2);
    // index = 0.85 * 4 = 3.4 -> 4 + 0.4*(5-4) = 4.4
    expect(percentile(v, 0.85)).toBeCloseTo(4.4, 10);
  });

  it("returns a full describe() envelope", () => {
    const d = describe(sample);
    expect(d.n).toBe(5);
    expect(d.sum).toBe(70);
    expect(d.min).toBe(10);
    expect(d.max).toBe(18);
    expect(d.mean).toBe(14);
  });

  it("describes an empty sample without throwing", () => {
    const d = describe([]);
    expect(d.n).toBe(0);
    expect(d.mean).toBeNull();
    expect(d.sum).toBeNull();
  });
});

group("rounding and formatting", () => {
  it("rounds half away from zero at the requested precision", () => {
    expect(round(2.345, 2)).toBe(2.35);
    expect(round(18.0, 1)).toBe(18);
    expect(round(null)).toBeNull();
  });

  it("marks missing values distinctly from zero", () => {
    expect(formatNumber(null)).toBe("—");
    expect(formatNumber(0)).toBe("0");
  });

  it("switches distance units at one kilometre", () => {
    expect(formatDistance(400)).toBe("400 m");
    // Kilometre values keep a fixed 2 dp so columns of distances align.
    expect(formatDistance(1500)).toBe("1.50 km");
    expect(formatDistance(null)).toBe("—");
  });

  it("formats durations as m:ss and h:mm:ss", () => {
    expect(formatDuration(95)).toBe("1:35");
    expect(formatDuration(3725)).toBe("1:02:05");
    expect(formatDuration(null)).toBe("—");
  });
});
