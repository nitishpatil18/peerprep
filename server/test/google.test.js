import { test } from "node:test";
import assert from "node:assert/strict";
import { createGoogleLogin } from "../src/controllers/authController.js";

function setup({ payload, existing = null, verifyError = null } = {}) {
  const created = [];
  const User = {
    findOne: async () => existing,
    create: async (doc) => {
      created.push(doc);
      return { _id: "new-id", toSafeJSON: () => ({ id: "new-id" }), ...doc };
    },
  };
  const handler = createGoogleLogin({
    User,
    signToken: ({ sub }) => `token-for-${sub}`,
    verifyIdToken: async () => {
      if (verifyError) throw verifyError;
      return payload;
    },
  });
  return { handler, created };
}

function call(handler, body = { credential: "x" }) {
  const res = {
    code: 200,
    body: null,
    status(c) { this.code = c; return this; },
    json(b) { this.body = b; return this; },
  };
  return handler({ body }, res).then(() => res);
}

const verified = { sub: "g1", email: "a@x.com", name: "A", email_verified: true };

test("a verified google account creates a user and returns a token", async () => {
  const { handler, created } = setup({ payload: verified });
  const res = await call(handler);
  assert.equal(res.code, 200);
  assert.equal(res.body.token, "token-for-new-id");
  assert.equal(created.length, 1);
});

test("an unverified google email is refused, so it cannot take over a local account", async () => {
  const victim = { _id: "u1", googleId: null, toSafeJSON: () => ({}), save: async () => {} };
  const { handler, created } = setup({ payload: { ...verified, email_verified: false }, existing: victim });
  const res = await call(handler);
  assert.equal(res.code, 401);
  assert.equal(res.body.token, undefined);
  assert.equal(created.length, 0);
  assert.equal(victim.googleId, null);
});

test("a token with no email_verified field is refused", async () => {
  const { email_verified, ...noFlag } = verified;
  const { handler } = setup({ payload: noFlag });
  assert.equal((await call(handler)).code, 401);
});

test("an invalid google token is a 401", async () => {
  const { handler } = setup({ verifyError: new Error("bad") });
  assert.equal((await call(handler)).code, 401);
});

test("a missing credential is a 400", async () => {
  const { handler } = setup({ payload: verified });
  assert.equal((await call(handler, {})).code, 400);
});

test("a verified google login links an existing account", async () => {
  const existing = {
    _id: "u1",
    googleId: null,
    avatarUrl: null,
    toSafeJSON: () => ({ id: "u1" }),
    save: async function () { this.saved = true; },
  };
  const { handler, created } = setup({ payload: { ...verified, picture: "p.png" }, existing });
  const res = await call(handler);
  assert.equal(res.code, 200);
  assert.equal(existing.googleId, "g1");
  assert.equal(existing.saved, true);
  assert.equal(created.length, 0);
});
