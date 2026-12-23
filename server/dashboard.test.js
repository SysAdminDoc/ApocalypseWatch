const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const {
  computeAlertLevel,
  computeEmergencyLevel,
  computeGaugeValue,
  computeBaselineSignal,
  buildConcurrentPredictionContext,
  computeConcurrentPredictionModel,
  compactArchiveSeries,
  encodeRuns,
} = require("./dashboard");

describe("computeAlertLevel", () => {
  const threshold = 7;

  it("returns 'normal' below elevated threshold", () => {
    assert.equal(computeAlertLevel(0, threshold), "normal");
    assert.equal(computeAlertLevel(1, threshold), "normal");
    assert.equal(computeAlertLevel(3.4, threshold), "normal");
  });

  it("returns 'elevated' at or above half the alarm threshold", () => {
    assert.equal(computeAlertLevel(3.5, threshold), "elevated");
    assert.equal(computeAlertLevel(5, threshold), "elevated");
    assert.equal(computeAlertLevel(6.9, threshold), "elevated");
  });

  it("returns 'alarm' at or above alarm threshold", () => {
    assert.equal(computeAlertLevel(7, threshold), "alarm");
    assert.equal(computeAlertLevel(10, threshold), "alarm");
    assert.equal(computeAlertLevel(100, threshold), "alarm");
  });

  it("handles threshold of 4 (elevated at 2)", () => {
    assert.equal(computeAlertLevel(1.9, 4), "normal");
    assert.equal(computeAlertLevel(2, 4), "elevated");
    assert.equal(computeAlertLevel(4, 4), "alarm");
  });

  it("elevated threshold floors at 1.5 for very low alarm thresholds", () => {
    assert.equal(computeAlertLevel(1.4, 2), "normal");
    assert.equal(computeAlertLevel(1.5, 2), "elevated");
  });
});

describe("computeEmergencyLevel", () => {
  const threshold = 7;

  it("returns 1 for zero or negative sigma", () => {
    assert.equal(computeEmergencyLevel(0, threshold), 1);
    assert.equal(computeEmergencyLevel(-5, threshold), 1);
  });

  it("returns 5 at or above alarm threshold", () => {
    assert.equal(computeEmergencyLevel(7, threshold), 5);
    assert.equal(computeEmergencyLevel(7.1, threshold), 5);
    assert.equal(computeEmergencyLevel(100, threshold), 5);
  });

  it("returns levels 1-4 proportionally below threshold", () => {
    assert.equal(computeEmergencyLevel(0, threshold), 1);
    assert.equal(computeEmergencyLevel(1.7, threshold), 1);
    assert.equal(computeEmergencyLevel(1.8, threshold), 2);
    assert.equal(computeEmergencyLevel(3.4, threshold), 2);
    assert.equal(computeEmergencyLevel(3.5, threshold), 3);
    assert.equal(computeEmergencyLevel(5.2, threshold), 3);
    assert.equal(computeEmergencyLevel(5.3, threshold), 4);
    assert.equal(computeEmergencyLevel(6.9, threshold), 4);
  });

  it("returns 1 if alarm threshold is falsy", () => {
    assert.equal(computeEmergencyLevel(10, 0), 1);
    assert.equal(computeEmergencyLevel(10, null), 1);
  });

  it("handles falsy sigma shift", () => {
    assert.equal(computeEmergencyLevel(null, threshold), 1);
    assert.equal(computeEmergencyLevel(undefined, threshold), 1);
  });
});

describe("computeGaugeValue", () => {
  it("returns 0 for zero sigma", () => {
    assert.equal(computeGaugeValue(0, 7), 0);
  });

  it("returns 1 at alarm threshold", () => {
    assert.equal(computeGaugeValue(7, 7), 1);
  });

  it("clamps to 0-1 range", () => {
    assert.equal(computeGaugeValue(-5, 7), 0);
    assert.equal(computeGaugeValue(100, 7), 1);
  });

  it("returns 0 if threshold is falsy", () => {
    assert.equal(computeGaugeValue(5, 0), 0);
    assert.equal(computeGaugeValue(5, null), 0);
  });

  it("returns proportional value", () => {
    assert.equal(computeGaugeValue(3.5, 7), 0.5);
  });
});

describe("computeBaselineSignal", () => {
  it("returns safe defaults when stddev is 0/falsy", () => {
    const result = computeBaselineSignal(100, 80, 0, 7);
    assert.equal(result.sigmaShift, 0);
    assert.equal(result.emergencyLevel, 1);
    assert.equal(result.alertLevel, "normal");
  });

  it("computes the excess and correct sigma shift", () => {
    const result = computeBaselineSignal(100, 80, 10, 70);
    assert.equal(result.excess, 20);
    assert.equal(result.sigmaShift, 2);
    assert.equal(result.alertLevel, "normal");
  });

  it("triggers alarm when the excess reaches the threshold", () => {
    const result = computeBaselineSignal(150, 80, 10, 70);
    assert.equal(result.sigmaShift, 7);
    assert.equal(result.alertLevel, "alarm");
    assert.equal(result.emergencyLevel, 5);
  });
});

function buildRows(startIso, days, countAt) {
  const startMs = Date.parse(startIso);
  return Array.from({ length: days * 48 }, (_, index) => {
    const sampledAt = new Date(startMs + index * 1_800_000).toISOString();
    return { sampledAt, concurrentCount: countAt(sampledAt) };
  });
}

describe("slots beside midnight", () => {
  // Saturday 2026-01-10 is inflated and every other day is flat.
  const countAt = (sampledAt) => (sampledAt.startsWith("2026-01-10") ? 1000 : 500);

  it("reads the earlier neighbor of slot 0 from the previous weekday", () => {
    const context = buildConcurrentPredictionContext(buildRows("2025-12-14T00:00:00Z", 28, countAt));
    const sundayMidnight = computeConcurrentPredictionModel("2026-01-11T00:00:00.000Z", 500, context);
    assert.ok(sundayMidnight.timeOfWeekExpected > 600, `expected ${sundayMidnight.timeOfWeekExpected}`);
  });

  it("reads the later neighbor of slot 47 from the next weekday", () => {
    const rows = buildRows("2025-12-14T00:00:00Z", 34, countAt).slice(0, -1);
    const context = buildConcurrentPredictionContext(rows);
    const fridayNight = computeConcurrentPredictionModel("2026-01-16T23:30:00.000Z", 500, context);
    assert.ok(fridayNight.timeOfWeekExpected > 600, `expected ${fridayNight.timeOfWeekExpected}`);
  });
});

describe("excess level scale", () => {
  const spikes = {
    "2025-03-01T12:00:00.000Z": 540, // day 60, still provisional
    "2025-05-10T12:00:00.000Z": 700, // day 130, the largest so far
    "2025-07-19T12:00:00.000Z": 650, // day 200, three quarters of it
    "2026-06-01T12:00:00.000Z": 640, // day 517, after the largest one is over a year old
  };
  const rows = buildRows("2024-12-31T00:00:00Z", 520, (sampledAt) => spikes[sampledAt] ?? 500);
  const context = buildConcurrentPredictionContext(rows);
  const at = (sampledAt) => context.bySampledAt.get(sampledAt);

  it("marks the scale provisional and holds its top up below 90 days of history", () => {
    const early = at("2025-03-01T12:00:00.000Z");
    assert.equal(early.scaleProvisional, true);
    assert.equal(early.alarmExcessThreshold, 56);
    assert.equal(early.emergencyLevel, 3);
    assert.equal(at("2025-05-10T12:00:00.000Z").scaleProvisional, false);
  });

  it("gives Level 5 to an excess above every earlier one", () => {
    const largest = at("2025-05-10T12:00:00.000Z");
    assert.equal(largest.emergencyLevel, 5);
    assert.ok(largest.alarmExcessThreshold < 60, `threshold ${largest.alarmExcessThreshold}`);
  });

  it("splits Levels 1 to 4 into quarters below the past year's largest excess", () => {
    const smaller = at("2025-07-19T12:00:00.000Z");
    assert.ok(Math.abs(smaller.alarmExcessThreshold - 200) < 1, `threshold ${smaller.alarmExcessThreshold}`);
    assert.equal(smaller.emergencyLevel, 4);
    assert.equal(at("2025-09-01T12:00:00.000Z").emergencyLevel, 1);
  });

  it("forgets an excess after 365 days", () => {
    const later = at("2026-06-01T12:00:00.000Z");
    assert.ok(Math.abs(later.alarmExcessThreshold - 150) < 1, `threshold ${later.alarmExcessThreshold}`);
  });

  it("never judges a sample against later ones", () => {
    const cut = rows.findIndex((row) => row.sampledAt === "2025-05-10T12:00:00.000Z") + 1;
    const truncated = buildConcurrentPredictionContext(rows.slice(0, cut));
    assert.deepEqual(truncated.records.at(-1), at("2025-05-10T12:00:00.000Z"));
  });
});

describe("encodeRuns", () => {
  it("encodes consecutive identical values into [value, count] runs", () => {
    const result = encodeRuns([1800000, 1800000, 1800000]);
    assert.deepEqual(result, [[1800000, 3]]);
  });

  it("handles mixed values", () => {
    const result = encodeRuns([1800000, 1800000, 3600000, 3600000, 3600000]);
    assert.deepEqual(result, [
      [1800000, 2],
      [3600000, 3],
    ]);
  });

  it("handles empty input", () => {
    assert.deepEqual(encodeRuns([]), []);
  });

  it("handles single value", () => {
    assert.deepEqual(encodeRuns([42]), [[42, 1]]);
  });

  it("all unique values produce runs of 1", () => {
    assert.deepEqual(encodeRuns([1, 2, 3]), [
      [1, 1],
      [2, 1],
      [3, 1],
    ]);
  });
});

describe("compactArchiveSeries", () => {
  it("returns empty archive for empty records", () => {
    const result = compactArchiveSeries([]);
    assert.deepEqual(result, { v: 1, t0: null, tr: [], c: [], p: [], s: [] });
  });

  it("encodes records with uniform 30-min spacing", () => {
    const base = new Date("2026-01-01T00:00:00Z");
    const records = Array.from({ length: 3 }, (_, i) => ({
      sampledAt: new Date(base.getTime() + i * 1800000).toISOString(),
      concurrentCount: 10 + i,
      expectedConcurrentCount: 9.5 + i,
      expectedConcurrentStdDev: 2.1,
    }));

    const result = compactArchiveSeries(records);
    assert.equal(result.v, 1);
    assert.equal(result.t0, records[0].sampledAt);
    assert.deepEqual(result.tr, [[1800000, 2]]);
    assert.deepEqual(result.c, [10, 11, 12]);
    assert.equal(result.p.length, 3);
    assert.equal(result.s.length, 3);
  });

  it("round-trips: decode(encode(records)) preserves count values", () => {
    const base = new Date("2026-06-01T12:00:00Z");
    const records = Array.from({ length: 5 }, (_, i) => ({
      sampledAt: new Date(base.getTime() + i * 1800000).toISOString(),
      concurrentCount: 20 + i * 3,
      expectedConcurrentCount: 18 + i * 3,
      expectedConcurrentStdDev: 5,
    }));

    const encoded = compactArchiveSeries(records);
    assert.equal(encoded.v, 1);
    assert.deepEqual(encoded.c, records.map((r) => r.concurrentCount));

    const startMs = Date.parse(encoded.t0);
    let cursor = startMs;
    const timestamps = [startMs];
    for (const [delta, count] of encoded.tr) {
      for (let j = 0; j < count; j++) {
        cursor += delta;
        timestamps.push(cursor);
      }
    }
    assert.equal(timestamps.length, records.length);
    for (let i = 0; i < records.length; i++) {
      assert.equal(timestamps[i], Date.parse(records[i].sampledAt));
    }
  });
});
