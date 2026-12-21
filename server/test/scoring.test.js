import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreMatch, MATCH_THRESHOLD } from "../src/services/scoringService.js";

const base = {
  topics: ["arrays", "dp"],
  skills: ["js"],
  preferredLanguages: ["python"],
  experienceLevel: "mid",
  targetRole: "sde",
};

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} !== ${b}`);

test("identical profiles score high and clear the threshold", () => {
  const { score, breakdown } = scoreMatch(base, base);
  // 0.30 + 0.20 + 0.15 + 0.15 + 0.10 + 0.10 * 0.7 (nobody has availability set)
  close(score, 0.97);
  assert.equal(breakdown.topicSim, 1);
  assert.ok(score > MATCH_THRESHOLD);
});

test("nothing in common scores below the threshold", () => {
  const other = {
    topics: ["graphs"],
    skills: ["go"],
    preferredLanguages: ["rust"],
    experienceLevel: "student",
    targetRole: "ds",
  };
  const far = { ...base, experienceLevel: "senior" };
  const { score } = scoreMatch(far, other);
  // only the role (0.2 * 0.15) and the availability floor (0.07) remain
  close(score, 0.1);
  assert.ok(score < MATCH_THRESHOLD);
});

test("score is symmetric", () => {
  const b = { ...base, topics: ["dp", "trees"], experienceLevel: "junior", targetRole: "backend" };
  close(scoreMatch(base, b).score, scoreMatch(b, base).score);
});

test("topic overlap is jaccard: 1 shared of 3 distinct = 1/3", () => {
  const b = { ...base, topics: ["dp", "trees"] };
  close(scoreMatch(base, b).breakdown.topicSim, 1 / 3);
});

test("level similarity falls off with distance and is 0 at two steps", () => {
  const at = (level) => scoreMatch(base, { ...base, experienceLevel: level }).breakdown.levelSim;
  assert.equal(at("mid"), 1);
  assert.equal(at("junior"), 0.5);
  assert.equal(at("intern"), 0);
});

test("unknown level gives a neutral 0.5", () => {
  const { breakdown } = scoreMatch(base, { ...base, experienceLevel: "wizard" });
  assert.equal(breakdown.levelSim, 0.5);
});

test("role similarity: same 1, adjacent 0.6, unrelated 0.2", () => {
  const at = (role) => scoreMatch(base, { ...base, targetRole: role }).breakdown.roleSim;
  assert.equal(at("sde"), 1);
  assert.equal(at("backend"), 0.6);
  assert.equal(at("ds"), 0.2);
});

test("empty topic lists do not count as a match", () => {
  const { breakdown } = scoreMatch({ ...base, topics: [] }, { ...base, topics: [] });
  assert.equal(breakdown.topicSim, 0);
});

// availability uses the user's own time zone
import { localDayMinute } from "../src/services/scoringService.js";

// Monday 21 Dec 2026, 10:00 UTC = 15:30 in Asia/Kolkata
const MON_1000_UTC = new Date("2026-12-21T10:00:00Z");
const slot = { dayOfWeek: 1, startMinute: 15 * 60, endMinute: 16 * 60 };

test("localDayMinute converts to the given time zone", () => {
  assert.deepEqual(localDayMinute(MON_1000_UTC, "Asia/Kolkata"), { day: 1, minute: 930 });
  assert.deepEqual(localDayMinute(MON_1000_UTC, "UTC"), { day: 1, minute: 600 });
});

test("localDayMinute rolls the weekday over with the time zone", () => {
  // 20:00 UTC Monday is 01:30 Tuesday in India
  const d = new Date("2026-12-21T20:00:00Z");
  assert.deepEqual(localDayMinute(d, "Asia/Kolkata"), { day: 2, minute: 90 });
});

test("an invalid time zone falls back instead of throwing", () => {
  const r = localDayMinute(MON_1000_UTC, "Not/AZone");
  assert.equal(typeof r.day, "number");
  assert.equal(typeof r.minute, "number");
});

test("a slot counts when it matches the user's local time, not the server's", () => {
  const india = { ...base, timezone: "Asia/Kolkata", availability: [slot] };
  const utc = { ...base, timezone: "UTC", availability: [slot] };
  // both free "now" in India (15:30 local): full availability weight
  const both = scoreMatch(india, india, MON_1000_UTC).breakdown.bothAvailNow;
  assert.equal(both, 1);
  // the same hours read as UTC (10:00) are not free
  assert.equal(scoreMatch(utc, utc, MON_1000_UTC).breakdown.bothAvailNow, 0.7);
});
