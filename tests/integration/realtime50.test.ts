import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { createKrikbuzzApp, type KrikbuzzRuntime } from '../../server/app.js';
import { loadConfig } from '../../server/config.js';

function connectWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

describe('Realtime 50-Client WebSocket Fan-Out (<1s) & Reconnect Replay', () => {
  let runtime: KrikbuzzRuntime;
  let baseUrl: string;
  let wsBase: string;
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
    wsBase = `ws://127.0.0.1:${addr.port}`;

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

  it('delivers every ball to 50 concurrent WS clients within 1 second', async () => {
    const clients = await Promise.all(
      Array.from({ length: 50 }, () => connectWs(`${wsBase}/ws?matchId=ind-eng-t10`)),
    );

    const ballReceivedPromises = clients.map(
      (ws) =>
        new Promise<{ seq: number; receivedAt: number }>((resolve) => {
          ws.on('message', (raw) => {
            const msg = JSON.parse(String(raw));
            if (msg.type === 'ball') {
              resolve({ seq: msg.seq, receivedAt: Date.now() });
            }
          });
        }),
    );

    const t0 = Date.now();
    const simRes = await fetch(`${baseUrl}/api/matches/ind-eng-t10/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ runsOffBat: 6 }),
    });
    expect(simRes.status).toBe(201);
    const simBody = await simRes.json();

    const receipts = await Promise.all(ballReceivedPromises);
    const maxDelayMs = Math.max(...receipts.map((r) => r.receivedAt - t0));

    expect(receipts.length).toBe(50);
    for (const r of receipts) {
      expect(r.seq).toBe(simBody.ball.seq);
    }
    expect(maxDelayMs).toBeLessThan(1000);

    for (const ws of clients) ws.close();
  });

  it('replays missed balls in exact order before live balls on reconnect with ?since=<seq>', async () => {
    // Bowl ball seq=2..4 while client is disconnected (client last saw seq=1)
    for (let i = 0; i < 3; i++) {
      await fetch(`${baseUrl}/api/matches/ind-eng-t10/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ runsOffBat: 1 }),
      });
    }

    const receivedSeqs: number[] = [];
    const reconnected = new WebSocket(`${wsBase}/ws?matchId=ind-eng-t10&since=1`);

    await new Promise<void>((resolve) => {
      reconnected.on('message', (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'ball') {
          receivedSeqs.push(msg.seq);
          if (receivedSeqs.length === 4) {
            resolve();
          }
        }
      });

      reconnected.once('open', () => {
        // Trigger a live ball immediately as reconnect opens to verify replay-before-live ordering
        void fetch(`${baseUrl}/api/matches/ind-eng-t10/simulate`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ runsOffBat: 4 }),
        });
      });
    });

    expect(receivedSeqs).toEqual([2, 3, 4, 5]);
    reconnected.close();
  });
});
