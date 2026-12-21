import { test } from "node:test";
import assert from "node:assert/strict";
import { registerSessionHandlers } from "../src/sockets/sessionSignaling.js";

function setup(roomMembers) {
  const sent = [];
  const handlers = {};
  const io = {
    sockets: { adapter: { rooms: new Map([["session:s1", new Set(roomMembers)]]) } },
    to: (target) => ({ emit: (event, payload) => sent.push({ target, event, payload }) }),
  };
  const socket = {
    id: "sock-me",
    userId: "u-me",
    sessionId: "s1",
    on: (event, fn) => { handlers[event] = fn; },
  };
  registerSessionHandlers(io, socket);
  return { handlers, sent, socket };
}

const signal = (to, sessionId = "s1") => ({ sessionId, to, type: "offer", data: { sdp: "x" } });

test("a signal reaches a peer in the same session room", () => {
  const { handlers, sent } = setup(["sock-me", "sock-peer"]);
  handlers["rtc:signal"](signal("sock-peer"));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].target, "sock-peer");
  assert.equal(sent[0].payload.from, "sock-me");
});

test("a signal aimed at a socket outside the room is dropped", () => {
  const { handlers, sent } = setup(["sock-me", "sock-peer"]);
  handlers["rtc:signal"](signal("sock-of-a-stranger"));
  assert.equal(sent.length, 0);
});

test("a signal to yourself is dropped", () => {
  const { handlers, sent } = setup(["sock-me", "sock-peer"]);
  handlers["rtc:signal"](signal("sock-me"));
  assert.equal(sent.length, 0);
});

test("a signal for a session the socket has not joined is dropped", () => {
  const { handlers, sent } = setup(["sock-me", "sock-peer"]);
  handlers["rtc:signal"](signal("sock-peer", "other-session"));
  assert.equal(sent.length, 0);
});
