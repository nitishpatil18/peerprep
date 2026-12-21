import { test, after } from "node:test";
import assert from "node:assert/strict";
import app from "../src/app.js";

const server = app.listen(0);
after(() => server.close());
const base = () => `http://127.0.0.1:${server.address().port}`;

const post = (path) =>
  fetch(base() + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });

test("repeated failed logins are rate limited, other routes are not", async () => {
  const codes = [];
  for (let i = 0; i < 22; i++) codes.push((await post("/api/auth/login")).status);
  // an empty body is a 400 each time, and the 21st failed attempt is blocked
  assert.equal(codes[0], 400);
  assert.equal(codes[19], 400);
  assert.equal(codes[20], 429);
  assert.equal(codes[21], 429);

  const health = await fetch(base() + "/api/health");
  assert.equal(health.status, 200);
});
