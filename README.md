# Krikbuzz Live

**Live Demo:** https://krikbuzz-live-94p7.onrender.com  
**Repository:** https://github.com/Rimjhimv2/krikbuzz-live

A real-time, mobile-first cricket match centre engineered for sub-second ball-by-ball fan-out, lossless reconnect replay, over predictions, AI-moderated fan chat, and grounded match Q&A.

## Features Implemented

### Core Requirements (M1–M7)
- **M1 · Auth & Server-Enforced Roles**: Email/password signup and login (`scrypt` salted hashes + JWT Bearer tokens). Public `/api/auth/signup` always assigns `fan`, ignoring any client-supplied role; admin-only endpoints (`POST /api/matches/:id/simulate`) enforce `role === 'admin'`.
- **M2 · Cricket Scoring & Sequenced Feed**: Every ball receives an atomic, strictly increasing integer `seq` per match. Scoreboard computes runs, wickets, legal-ball overs (`wides` and `noballs` never advance overs), extras, run rates, required run rates, and full batting/bowling cards accurately to the ball.
- **M3 · Sub-Second WebSocket Fan-Out & Reconnect Replay**: `/ws?matchId=<id>&since=<seq>` buffers live deliveries during DB catch-up so reconnecting clients receive every missed ball in exact ascending `seq` order before live balls, with zero duplicates or gaps.
- **M4 · Over Predictions & Live Leaderboard**: One prediction per fan per over (`0-5`, `6-10`, `11+`), locked automatically once the over starts (including extras on ball 1). Scored automatically when the over concludes (`+10` exact, `+3` adjacent bucket, `0` miss).
- **M5 · Fan Chat, Rate Limiting & AI Moderation**: Real-time match chat room with sliding-window rate limit (`5` messages / `10s` → HTTP `429`) and dual-stage abuse moderation (deterministic filter + LLM classifier → HTTP `422` for abuse while preserving normal sports banter).
- **M6 · Grounded AI Commentary & Ask the Match**:
  - Single-line ball commentary generated asynchronously from **only** that delivery's data — never blocking the live ball feed.
  - `POST /api/matches/:id/ask` computes ground-truth match aggregates from DB balls, runs out-of-scope checks, and enforces post-generation numeric verification so the AI never invents stats and refuses unanswerable questions.
- **M7 · Mobile-First UI & Accessibility**: Sticky floodlight scoreboard, mobile bottom tab bar (`Live`, `Card`, `Predict`, `Chat`, `Ask AI`), desktop 3-column bento layout, skeleton loading, error/empty states, `aria-live` score announcements, and keyboard navigation.

### Scale & Extra Features (G1, G2 & Bonus)
- **G1 · Multi-Instance Scaling via Redis Pub/Sub**: Supports 2+ backend nodes behind Nginx (`docker-compose.yml`) sharing PostgreSQL, Redis Pub/Sub fan-out, Redis distributed rate limiting, and Redis leader lease so only one simulator drives `demo`.
- **G2 · AI Innings Summary**: Automatically creates and broadcasts an innings recap with 3 grounded highlights when an innings concludes.
- **Bonus · Offline PWA Scorecard**: Service Worker (`public/sw.js`) + `localStorage` snapshot caches app shell and latest scorecard/balls for offline viewing, automatically catching up via `?since=<lastSeq>` upon reconnect.
- **Bonus · Wicket Push Notifications**: Opt-in browser/Service Worker notifications + visual/haptic alerts on every live wicket.
- **Bonus · Voice "Ask the Match"**: Web Speech API voice query input (`SpeechRecognition`) and optional spoken replies (`speechSynthesis`).

## Quick Start (Local)

```bash
npm install
cp .env.example .env
npm run build
npm start
```

Open `http://localhost:3000`.
For development with hot reload: `npm run dev` (client `:5173`, API/WS `:3000`).

### Default Seeded Accounts
- **Demo Fan**: `fan@krikbuzz.live` / `Fan@1234`
- **Admin** (override via `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `.env`): `admin@krikbuzz.live` / `Admin@1234`

## Running Multi-Instance (G1: 2 App Nodes + Postgres + Redis + Nginx)

```bash
docker compose up --build
```
Access the load-balanced cluster at `http://localhost:8080`.

## API Contract

| Endpoint | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | Returns `{ "status": "ok", ... }` |
| `POST /api/auth/signup` | Public | `{email, password, name}` → `{token, user}` (`fan` role) |
| `POST /api/auth/login` | Public | `{email, password}` → `{token, user}` |
| `GET /api/matches` | Public | List matches with live scoreboards (`demo` always live) |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Returns `{balls}` strictly after `seq` |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Streams `{type:"ball", seq, ...}` with replay-before-live |
| `POST /api/matches/:id/predictions` | Bearer | `{innings, over, bucket}` (`0-5`, `6-10`, `11+`) |
| `GET /api/matches/:id/leaderboard` | Public | Live prediction leaderboard |
| `POST /api/matches/:id/chat` | Bearer | `{text}` (5 msgs/10s rate limit; HTTP 422 on abuse) |
| `POST /api/matches/:id/ask` | Public | `{question}` → `{answer, grounded, refused}` |
| `POST /api/matches/:id/simulate` | Admin | Simulate 1+ deliveries or scripted ball |

## Testing

```bash
npm test
```
Runs unit tests (cricket scoring laws, prediction scoring, moderation, AI numeric verification) and integration tests (full HTTP API contract, 50 concurrent WebSocket fan-out `<1s`, reconnect replay ordering, and always-live `demo` simulator loop).
