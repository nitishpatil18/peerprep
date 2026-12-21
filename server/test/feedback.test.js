import { test } from "node:test";
import assert from "node:assert/strict";
import { createFeedbackHandlers } from "../src/controllers/feedbackController.js";

const ME = "u-me";
const PEER = "u-peer";

function setup({ participants = [ME, PEER], existing = null, createError = null } = {}) {
  const calls = [];
  const created = [];
  const saved = [];
  if (existing) {
    existing.set = (fields) => Object.assign(existing, fields);
    existing.save = async () => saved.push({ ...existing });
  }
  const deps = {
    Session: {
      findById: async () => ({
        participants: participants.map((id) => ({ toString: () => id })),
        finalQuestionSlug: "two-sum",
      }),
    },
    SessionFeedback: {
      findOne: async () => existing,
      create: async (doc) => {
        if (createError) throw createError;
        created.push(doc);
        return doc;
      },
    },
    updateSkillRatings: async (userId, args) => {
      calls.push({ userId, ...args });
      return [{ topic: "arrays" }];
    },
  };
  return { handlers: createFeedbackHandlers(deps), calls, created, saved };
}

function call(handler, body, userId = ME) {
  const res = {
    code: 200,
    body: null,
    status(c) { this.code = c; return this; },
    json(b) { this.body = b; return this; },
  };
  const req = { params: { sessionId: "s1" }, body, user: { id: userId } };
  return handler(req, res).then(() => res);
}

const good = { peerRating: 5, difficultyRating: "too_easy", notes: "nice" };

test("stars move the partner, difficulty moves the rater", async () => {
  const { handlers, calls } = setup();
  const res = await call(handlers.submitFeedback, good);
  assert.equal(res.code, 200);
  assert.deepEqual(calls, [
    { userId: PEER, peerRating: 5, questionSlug: "two-sum" },
    { userId: ME, difficultyRating: "too_easy", questionSlug: "two-sum" },
  ]);
});

test("the rater's own ratings are never moved by the stars they give", async () => {
  const { handlers, calls } = setup();
  await call(handlers.submitFeedback, good);
  const mine = calls.filter((c) => c.userId === ME);
  assert.ok(mine.every((c) => c.peerRating === undefined));
});

test("editing feedback updates what is stored but does not touch ratings", async () => {
  const existing = { _id: "f1", peerRating: 2, difficultyRating: "too_hard", notes: "" };
  const { handlers, calls, created, saved } = setup({ existing });
  const res = await call(handlers.submitFeedback, good);
  assert.equal(res.code, 200);
  assert.equal(calls.length, 0);
  assert.equal(created.length, 0);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].peerRating, 5);
  assert.deepEqual(res.body.skillUpdates, []);
});

test("losing a race to the unique index is a 409 and changes no ratings", async () => {
  const { handlers, calls } = setup({ createError: Object.assign(new Error("dup"), { code: 11000 }) });
  const res = await call(handlers.submitFeedback, good);
  assert.equal(res.code, 409);
  assert.equal(calls.length, 0);
});

test("the stored feedback names the partner as ratee", async () => {
  const { handlers, created } = setup();
  await call(handlers.submitFeedback, good);
  assert.equal(created[0].rater, ME);
  assert.equal(created[0].ratee, PEER);
});

test("validation: stars must be an integer 1-5", async () => {
  const { handlers, calls } = setup();
  for (const bad of [0, 6, 3.5, "5", null]) {
    const res = await call(handlers.submitFeedback, { ...good, peerRating: bad });
    assert.equal(res.code, 400, `peerRating=${bad}`);
  }
  assert.equal(calls.length, 0);
});

test("validation: difficulty must be a known value", async () => {
  const { handlers } = setup();
  const res = await call(handlers.submitFeedback, { ...good, difficultyRating: "impossible" });
  assert.equal(res.code, 400);
});

test("non-participants get 403", async () => {
  const { handlers, calls } = setup();
  const res = await call(handlers.submitFeedback, good, "u-stranger");
  assert.equal(res.code, 403);
  assert.equal(calls.length, 0);
});

test("a session with nobody else in it is a 400", async () => {
  const { handlers } = setup({ participants: [ME] });
  const res = await call(handlers.submitFeedback, good);
  assert.equal(res.code, 400);
});
