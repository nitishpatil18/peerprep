import { test } from "node:test";
import assert from "node:assert/strict";
import {
  kFactor,
  peerFactor,
  difficultyFactor,
  ratingDelta,
  applyDelta,
} from "../src/services/skillRatingService.js";

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} !== ${b}`);

test("k decays by 2 per game from 32 and floors at 8", () => {
  assert.equal(kFactor(0), 32);
  assert.equal(kFactor(5), 22);
  assert.equal(kFactor(12), 8);
  assert.equal(kFactor(100), 8);
});

test("stars map to -1..1 around 3", () => {
  assert.equal(peerFactor(1), -1);
  assert.equal(peerFactor(3), 0);
  assert.equal(peerFactor(5), 1);
});

test("difficulty answers map to +1 / 0 / -1", () => {
  assert.equal(difficultyFactor("too_easy"), 1);
  assert.equal(difficultyFactor("right"), 0);
  assert.equal(difficultyFactor("too_hard"), -1);
});

test("a fresh user rated 5 stars gains 0.6 * 32", () => {
  close(ratingDelta({ gamesPlayed: 0, peerRating: 5 }), 19.2);
});

test("a fresh user who found it too hard loses 0.4 * 32", () => {
  close(ratingDelta({ gamesPlayed: 0, difficultyRating: "too_hard" }), -12.8);
});

test("both parts together use the full k", () => {
  close(ratingDelta({ gamesPlayed: 0, peerRating: 5, difficultyRating: "too_easy" }), 32);
});

test("a missing part contributes nothing", () => {
  assert.equal(ratingDelta({ gamesPlayed: 0 }), 0);
  assert.equal(ratingDelta({ gamesPlayed: 0, peerRating: 3, difficultyRating: "right" }), 0);
});

test("experienced users move less than new ones", () => {
  const fresh = ratingDelta({ gamesPlayed: 0, peerRating: 5 });
  const veteran = ratingDelta({ gamesPlayed: 30, peerRating: 5 });
  close(veteran, 0.6 * 8);
  assert.ok(veteran < fresh);
});

test("ratings are clamped to 400..2000", () => {
  assert.equal(applyDelta(1990, 50), 2000);
  assert.equal(applyDelta(410, -50), 400);
  assert.equal(applyDelta(1000, 10), 1010);
});
