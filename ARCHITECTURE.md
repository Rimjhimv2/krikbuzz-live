# Architecture — Krikbuzz Live

## System Topology

```mermaid
flowchart LR
  Clients["Mobile PWA Clients (WS + HTTPS)"] --> LB["Nginx / Edge Proxy"]
  LB --> Node1["App Instance 1 (Express + ws)"]
  LB --> Node2["App Instance 2 (Express + ws)"]
  Node1 <--> Redis["Redis Pub/Sub + Leader Lock + Rate Limit"]
  Node2 <--> Redis
  Node1 --> DB["PostgreSQL (Prod) / SQLite WAL (Local)"]
  Node2 --> DB
  Node1 -. "Async Non-Blocking" .-> LLM["Gemini / Groq / OpenRouter"]
```

## 1. Lossless Reconnect Replay (`/ws?matchId=<id>&since=<seq>`)

When a mobile fan drops off cellular connectivity at `seq = 41` and reconnects 15 seconds later at `/ws?matchId=demo&since=41`:

1. **Buffer First (`mode = 'replaying'`)**: Immediately upon upgrade, `RealtimeHub` registers the socket in the match room in `'replaying'` mode with an empty per-socket buffer, **before** querying the database. Any live ball emitted while the DB query is in flight is pushed into `client.buffer` rather than written directly to the socket.
2. **Ordered Historical Catch-Up**: The hub queries `getBallsSince(matchId, 41)` (`SELECT ... WHERE seq > 41 ORDER BY seq ASC`) and streams each missed delivery (`42`, `43`, `44`, ...) as `{ "type": "ball", "seq": ... }`, tracking `highestSentSeq`.
3. **Atomic Drain & Transition to Live**: On the single-threaded Node event loop after the DB await finishes, `RealtimeHub` synchronously drains `client.buffer`, skipping any buffered event with `seq <= highestSentSeq` (eliminating duplicates) and emitting any newer ball (`45`), then flips `client.mode = 'live'`.
4. **Infinite Demo Loop Without Sequence Resets**: When `demo` finishes Innings 2 and cycles to a new match (`cycle` increments from `N` to `N+1`), `lastSeq` **never resets to 0** — sequence numbers remain strictly monotonic forever while the scoreboard computes from the active `cycle`. Old cycle balls (`< cycle - 2`) are pruned asynchronously to keep storage bounded.

## 2. Stopping AI From Inventing Stats ("Ask the Match" & Commentary)

1. **Delivery-Only Scope for Commentary (`M6a`)**: Ball commentary receives *only* the single `BallRecord` JSON (`displayOver`, `batter`, `bowler`, `runs`, `extraType`, `isWicket`, `shotDescription`)—never match totals or player career data—and runs asynchronously *after* the ball is already broadcast over WebSocket so LLM latency never blocks the `<1s` live feed. Output numbers are checked against numbers present in that delivery.
2. **Grounded Aggregates First (`M6b`)**: Before calling the LLM, `askMatch.ts` computes a complete `MatchFactSheet` directly from stored DB balls (every batter's runs/balls/4s/6s/SR, every bowler's overs/runs/wickets/economy, extras, fall of wickets, target, RRR).
3. **Pre-Filter + Post-Generation Numeric Verifier**:
   - Known out-of-scope topics (weather, pitch, salaries, career history, future predictions) are refused before calling an LLM.
   - An `allowedNumbers` set is extracted from every number in `MatchFactSheet` and the cycle's deliveries.
   - After LLM completion, `verifyAnswerNumbers()` parses every numeric token (`\d+(\.\d+)?`) in the LLM's output. If *any* number is absent from `allowedNumbers`, the LLM response is discarded and replaced by the deterministic fact resolver or a safe refusal.

## 3. What Breaks First at 100,000 Concurrent Fans?

At 100,000 concurrent fans watching the same match:

1. **First bottleneck — Single-Process Event Loop & Fan-Out Serialization / Socket Memory**:
   - Even with `perMessageDeflate: false` and pre-serialized JSON buffers, iterating 100,000 `ws.send()` calls on a single Node.js event loop creates a multi-hundred-millisecond CPU/syscall spike per ball (~70 MB outbound per ball across 100k sockets = ~28 MB/s sustained egress) and ~1–2 GB RAM in kernel/user socket buffers.
   - **Mitigation**: Scale out horizontally across 8–16 WebSocket edge gateway nodes (already enabled by our **Redis Pub/Sub** hub in `server/realtime/pubsub.ts`) or push edge fan-out onto dedicated Rust/Go/uWebSockets fan-out gateways behind L4 load balancers (`SO_REUSEPORT`, epoll/kqueue).
2. **Second bottleneck — Database Read Amplification on Reconnect Storms**:
   - If a cellular tower flaps or a match resumes from break, 20,000 fans reconnecting simultaneously all hit `GET /api/matches/:id/balls?since=...` against PostgreSQL.
   - **Mitigation**: Cache the active cycle's ball array (and serialized recent slice) in Redis (`LRANGE` / `ZRANGEBYSCORE` or in-process LRU cache per node invalidated by the Redis ball event) so reconnect replay serves 99% of catch-ups directly from memory without touching Postgres.
3. **Third bottleneck — Per-Ball Full Scoreboard Recompute & LLM Quota**:
   - Recomputing `computeScoreboard` across 240 balls on every request or invoking an external LLM on uncached requests hits CPU/API rate limits fast.
   - **Mitigation**: Maintain incremental scoreboard state cached in Redis per `(matchId, seq)` and rate-limit/cache identical "Ask the match" questions per `asOfSeq`.
