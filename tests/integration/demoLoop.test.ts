import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { createKrikbuzzApp, type KrikbuzzRuntime } from '../../server/app.js';
import { loadConfig } from '../../server/config.js';

describe('Always-live demo match simulator loop (<3s)', () => {
  let runtime: KrikbuzzRuntime;
  let wsBase: string;

  beforeAll(async () => {
    const cfg = loadConfig();
    cfg.sqlitePath = ':memory:';
    cfg.redisUrl = null;
    cfg.llm = { provider: 'none', apiKey: null, model: '' };
    cfg.simulatorIntervalMs = 300;
    runtime = await createKrikbuzzApp(cfg, { startAutoSimulator: true });
    await new Promise<void>((resolve) => {
      runtime.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = runtime.server.address() as AddressInfo;
    wsBase = `ws://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await runtime.close();
  });

  it('automatically streams increasing seq balls on matchId=demo', async () => {
    const seqs: number[] = [];
    const ws = new WebSocket(`${wsBase}/ws?matchId=demo`);

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timed out waiting for auto-simulated balls')), 4000);
      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'ball') {
          seqs.push(msg.seq);
          if (seqs.length >= 3) {
            clearTimeout(timeout);
            resolve();
          }
        }
      });
    });

    expect(seqs.length).toBeGreaterThanOrEqual(3);
    expect(seqs[1]).toBe(seqs[0] + 1);
    expect(seqs[2]).toBe(seqs[1] + 1);
    ws.close();
  });

  it('keeps seq strictly increasing across match cycle reset', async () => {
    const before = await runtime.store.getMatch('demo');
    const lastSeqBeforeReset = before!.lastSeq;
    const resetMatch = await runtime.simulator.resetMatchCycle('demo');
    expect(resetMatch.cycle).toBe(before!.cycle + 1);
    expect(resetMatch.lastSeq).toBe(lastSeqBeforeReset);

    const stepped = await runtime.simulator.stepMatch('demo');
    expect(stepped.ball.cycle).toBe(resetMatch.cycle);
    expect(stepped.ball.seq).toBe(lastSeqBeforeReset + 1);
  });
});
