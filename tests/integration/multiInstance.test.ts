import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createKrikbuzzApp, type KrikbuzzRuntime } from '../../server/app.js';
import { loadConfig } from '../../server/config.js';
import type { RealtimeEvent } from '../../server/db/types.js';
import { SqliteStore } from '../../server/db/sqliteStore.js';
import { RealtimeHub } from '../../server/realtime/hub.js';
import type { PubSubBroker } from '../../server/realtime/pubsub.js';
import { TEAM_AUSTRALIA, TEAM_INDIA } from '../../server/cricket/players.js';

/** Shared pub/sub channel connecting two separate RealtimeHub instances (G1 test) */
function createSharedClusterBus(): [PubSubBroker, PubSubBroker] {
  const handlers = new Set<(e: RealtimeEvent) => void>();
  const makeNodeBroker = (): PubSubBroker => ({
    async publish(event) {
      for (const h of handlers) h(event);
    },
    subscribe(handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    async acquireLeaderLease() {
      return true;
    },
    async checkRateLimit() {
      return { allowed: true, retryAfterMs: 0 };
    },
    isRedisConnected() {
      return true;
    },
    async close() {},
  });
  return [makeNodeBroker(), makeNodeBroker()];
}

describe('G1 Multi-Instance Hub Fan-Out & G2 AI Innings Summary (3 Highlights)', () => {
  let runtime: KrikbuzzRuntime;
  let baseUrl: string;
  let adminToken: string;

  beforeAll(async () => {
    const cfg = loadConfig();
    cfg.sqlitePath = ':memory:';
    cfg.redisUrl = null;
    cfg.llm = { provider: 'none', apiKey: null, model: '' };
    runtime = await createKrikbuzzApp(cfg, { startAutoSimulator: false });
    await new Promise<void>((resolve) => {
      runtime.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = runtime.server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cfg.adminEmail, password: cfg.adminPassword }),
    });
    adminToken = (await login.json()).token;
  });

  afterAll(async () => {
    await runtime.close();
  });

  it('G2: generates an innings summary with 3 grounded highlights when innings 1 completes', async () => {
    // Bowl 60 legal balls (10 overs) on ind-eng-t10 via admin simulate
    const sim = await fetch(`${baseUrl}/api/matches/ind-eng-t10/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ count: 60, runsOffBat: 1 }),
    });
    expect(sim.status).toBe(201);

    // Give async summary hook a brief moment to persist
    await new Promise((r) => setTimeout(r, 100));

    const matchRes = await fetch(`${baseUrl}/api/matches/ind-eng-t10`);
    expect(matchRes.status).toBe(200);
    const data = await matchRes.json();

    expect(data.summaries.length).toBeGreaterThanOrEqual(1);
    const inn1Summary = data.summaries[0];
    expect(inn1Summary.innings).toBe(1);
    expect(inn1Summary.highlights).toHaveLength(3);
    expect(inn1Summary.summary.length).toBeGreaterThan(10);
  });

  it('G1: fans out balls published on instance A to WS clients connected to instance B via pub/sub', async () => {
    const store = new SqliteStore(':memory:');
    await store.init();
    await store.upsertMatch({
      id: 'cluster-demo',
      title: 'Cluster Match',
      shortTitle: 'CLU',
      venue: 'Test',
      format: 'T10',
      maxOvers: 10,
      teamA: TEAM_INDIA,
      teamB: TEAM_AUSTRALIA,
      status: 'live',
      cycle: 1,
      lastSeq: 0,
      currentInnings: 1,
      resultText: null,
      autoSimulate: false,
      createdAt: new Date().toISOString(),
    });

    const [brokerA, brokerB] = createSharedClusterBus();
    const hubA = new RealtimeHub(store, brokerA);
    const hubB = new RealtimeHub(store, brokerB);

    const serverB = http.createServer();
    serverB.on('upgrade', (req, sock, head) => hubB.handleUpgrade(req, sock, head));
    await new Promise<void>((r) => serverB.listen(0, '127.0.0.1', () => r()));
    const portB = (serverB.address() as AddressInfo).port;

    const clientOnB = new WebSocket(`ws://127.0.0.1:${portB}/ws?matchId=cluster-demo`);
    await new Promise<void>((r) => clientOnB.once('open', () => r()));

    const received = new Promise<{ seq: number }>((resolve) => {
      clientOnB.on('message', (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'ball') resolve(msg);
      });
    });

    // Publish ball on Hub A -> crosses pub/sub -> arrives on Client B!
    await hubA.publish({
      type: 'ball',
      matchId: 'cluster-demo',
      payload: {
        seq: 1,
        runs: 4,
        commentary: '0.1: Bumrah to Head, FOUR!',
      },
    });

    const ball = await received;
    expect(ball.seq).toBe(1);

    clientOnB.close();
    await hubA.close();
    await hubB.close();
    await new Promise<void>((r) => serverB.close(() => r()));
    await store.close();
  });
});
