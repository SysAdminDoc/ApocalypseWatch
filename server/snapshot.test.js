const { after, describe, it } = require("node:test");
const assert = require("node:assert/strict");

const { makeDataDir, removeDataDir } = require("./test-server");

const dataDir = makeDataDir();
process.env.EWS_DATA_DIR = dataDir;
process.env.LOG_LEVEL = "silent";

const { getDb, upsertTrackedAircraft } = require("./db");
const { buildDashboardSnapshot } = require("./dashboard");

after(() => {
  getDb().close();
  removeDataDir(dataDir);
});

function insertHistory(days, count) {
  const insert = getDb().prepare(
    "INSERT INTO rolling_metrics (sampled_at, rolling_24h_count, concurrent_count) VALUES (?, 0, ?)",
  );
  const endMs = Math.floor(Date.now() / 1_800_000) * 1_800_000;
  getDb().transaction(() => {
    for (let index = days * 48; index >= 0; index -= 1) {
      insert.run(new Date(endMs - index * 1_800_000).toISOString(), count);
    }
  })();
}

describe("dashboard snapshot", () => {
  it("sends the excess scale and says when it is provisional", () => {
    upsertTrackedAircraft([{ hex: "a00001", registration: "N1", label: null, source: "custom", notes: null }]);
    insertHistory(30, 500);
    const snapshot = buildDashboardSnapshot();

    for (const reading of [snapshot.current, snapshot.signals.composite]) {
      assert.equal(reading.alarmExcessThreshold, 56);
      assert.equal(reading.elevatedExcessThreshold, 28);
      assert.equal(reading.scaleProvisional, true);
      assert.equal(reading.scaleHistoryDays, 23);
      assert.equal(reading.scaleHistoryDaysNeeded, 90);
      assert.equal(reading.divergence, -500);
      assert.equal(reading.alarmSigmaThreshold, undefined);
    }
  });
});
