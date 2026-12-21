# peerprep

peer-paired mock interview platform. get matched with an engineer at your level, solve a real interview question together over live video and a shared code editor.

**live demo**: https://peerprep-rho.vercel.app

---

## architecture

```text
 browser: react + vite  (vercel)
   |  https (rest)  +  wss (socket.io, y-websocket)
   v
 backend: node + express  (render)
   |-- rest api: auth, profile, matchmaking, sessions, questions, feedback, skills
   |-- socket.io: match proposals, webrtc signaling
   |-- y-websocket: shared code editor + whiteboard (yjs)
   |-- mongodb atlas: users, profiles, sessions, questions, feedback, ratings
   |-- redis (upstash): matchmaking queue, proposals, locks
   |
   |  http (recommendations)
   v
 ml service: python + fastapi  (render)
   '-- tf-idf question recommender

 video and audio go peer to peer over webrtc, not through the backend
```

---

## tech stack

**frontend**: react, vite, tailwindcss, zustand, react-router, socket.io-client, yjs, y-websocket, monaco editor, excalidraw, webrtc

**backend**: node 20, express, socket.io, mongoose, ioredis, jsonwebtoken, y-websocket (vendored), bcryptjs

**ml service**: python 3.12, fastapi, scikit-learn (tfidf), numpy, uvicorn

**infrastructure**: mongodb atlas, upstash redis, vercel (frontend), render (backend + ml)

---

## key engineering decisions

### webrtc with deterministic offer roles
1:1 peer-to-peer video using webrtc. to avoid both sides sending an offer at once, the roles are fixed: whoever joins a session room that already has a peer sends the offer, and the first one waits and answers. so there is no glare to resolve and no rollback logic (this is simpler than the polite-peer pattern, and fine for exactly two people). signaling goes over the existing authenticated socket.io connection, and the server only forwards a signal to a socket in the same session room. ice candidates that arrive before the remote description is set are buffered. stun (google) plus a public turn relay (openrelay) for nat traversal.

### yjs crdts for collaborative editing
code editor (monaco) and whiteboard (excalidraw) both sync via yjs, a crdt library. concurrent edits merge mathematically, no conflicts. two separate y-websocket rooms per session: one for code (`session:<id>:code`), one for whiteboard (`session:<id>:whiteboard`). namespaced to avoid protocol collisions. y-websocket vendored directly into the server to resolve a yjs v13/v14 version mismatch with `@y/websocket-server`.

### redis-backed matchmaking with race-condition-safe proposals
matchmaking queue stored in redis sorted set. matchmaker ticks every 2s, scores all waiting pairs using a weighted compatibility function (topic overlap 0.30, experience level 0.20, language overlap 0.15, role similarity 0.15, skills 0.10, availability right now 0.10, judged in each user's own time zone), proposes the best match above a 0.4 threshold. proposal accept flow uses a per-proposal redis lock (`SET NX`) to prevent double-matching when both users accept simultaneously.

### feedback-driven per-topic skill rating
each user has a rating per topic (start 1000, clamped to 400-2000). after a session, the stars your partner gave you and how you found the question's difficulty (too easy / right / too hard) move your ratings for the topics of the question you attempted. the step size is a k-factor that decays from 32 to 8 as you play more. it borrows elo's k-factor idea but has no expected-score term, so it is not full elo. ratings change on the first feedback submission only: editing feedback later updates what is stored but does not re-apply the change.

### two-stage question recommender
node proxy calls python fastapi ml service. ml service fits a tfidf vectorizer over all 45 questions. user's weak topics (rating < 1000) form a query string, cosine similarity scores candidates. final score: `0.35 * semantic + 0.40 * topic_overlap + 0.25 * difficulty_fit`. if the ml service is cold or down, the node proxy falls back to the first five questions you have not attempted.

---

## features

- **smart matching**: scored on topics, experience level, programming languages, role, and availability
- **live video**: webrtc p2p video call with screen share, mute, camera toggle, voice activity indicator
- **collaborative editor**: monaco editor with real-time yjs sync, shared cursors, language switcher
- **collaborative whiteboard**: excalidraw with real-time yjs sync
- **question bank**: 45 curated problems across dsa, system design, behavioral, and ml fundamentals
- **session history**: code snapshot, question attempted, duration saved at session end
- **feedback system**: post-session peer rating and difficulty feedback
- **auth hardening**: google sign-in only trusts verified emails, failed logins are rate limited, and video signals only reach peers in the same session
- **skill ratings**: per-topic ratings updated from feedback after every session
- **recommendations**: personalized question recommendations based on skill ratings and history

---

## running locally

### prerequisites
- node 20+
- python 3.12
- mongodb atlas account (free tier)
- upstash redis account (free tier)
- google cloud project with oauth credentials

### backend
```bash
cd server
npm install
cp .env.example .env
# fill in MONGO_URI, JWT_SECRET, GOOGLE_CLIENT_ID, REDIS_URL, ML_SERVICE_URL
npm run dev
```

### ml service
```bash
cd ml
python3.12 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

### frontend
```bash
cd client
npm install
cp .env.example .env
# fill in VITE_API_URL=http://localhost:4000, VITE_GOOGLE_CLIENT_ID
npm run dev
```

### tests
```bash
cd server && npm test                 # node's built-in test runner
cd ml && pip install -r requirements-dev.txt && pytest
```
ci runs both on every push (`.github/workflows/ci.yml`). the server tests cover match scoring (including time zones), the rating math, feedback rules, google sign-in, signaling and the login rate limit without a database; the ml tests cover the recommender through its http api.

### seed questions
```bash
cd server
node scripts/seedQuestions.mjs
```

---

## project structure

```text
peerprep/
|-- client/                  react + vite frontend
|   '-- src/
|       |-- pages/           landing, login, profile, find peer, session, feedback, insights
|       |-- components/      editor, whiteboard, video tile, call controls, proposal modal
|       |-- hooks/           useWebRTC, useVoiceActivity
|       |-- store/           zustand stores (auth, match, profile)
|       '-- api/             axios clients
|-- server/                  node + express backend
|   |-- src/
|   |   |-- config/          mongodb, redis
|   |   |-- controllers/     auth, profile, matchmaking, sessions, feedback, skills, recommendations
|   |   |-- middleware/      auth, errors
|   |   |-- models/          user, profile, session, question, feedback, skill rating
|   |   |-- routes/
|   |   |-- services/        matchmaker, scoring, queue, skill rating, session doc store
|   |   '-- sockets/         socket.io, signaling, y-websocket (vendored)
|   |-- test/                unit tests (node --test)
|   '-- scripts/             seed questions
|-- ml/                      python fastapi ml service
|   |-- main.py              tf-idf recommender
|   '-- tests/               pytest
'-- .github/workflows/       ci (server and ml tests)
```

---

## known limitations

- ml service cold starts in ~5s on render free tier after 15min inactivity
- backend free tier spins down after 15min inactivity (first request takes ~30s)
- webrtc works on localhost and most networks. the turn relay is the free public openrelay server, which is shared and not guaranteed, so use your own turn server for anything serious
- whiteboard sync has a 250ms debounce to avoid mid-stroke interference
- skill ratings require at least one completed session with a question selected

---

## what i would do differently at scale

- replace o(n²) matchmaker with bucketed pre-filtering by topic and level
- use a proper sfu (livekit or mediasoup) instead of mesh webrtc for 3+ participants
- run the ml service on a machine with >512mb ram to use sentence-transformers instead of tfidf
- add a proper job queue (bullmq) for the matchmaker instead of setinterval
- replace the yjs in-memory doc store with redis for horizontal scaling

---

built by nitish patil, ramaiah institute of technology, bengaluru