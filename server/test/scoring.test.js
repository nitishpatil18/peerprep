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
