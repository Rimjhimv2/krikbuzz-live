import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { createKrikbuzzApp, type KrikbuzzRuntime } from '../../server/app.js';
import { loadConfig } from '../../server/config.js';

describe('API Contract & Security Integration Tests', () => {
  let runtime: KrikbuzzRuntime;
  let baseUrl: string;
  let fanToken: string;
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
  });

  afterAll(async () => {
    await runtime.close();
  });

  it('GET /api/health returns { status: "ok" }', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ok');
  });

  it('enforces auth signup (always fan role), login, and admin-only simulate', async () => {
    // Attempt privilege escalation on signup
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'rohit@fan.test',
        password: 'password123',
        name: 'Rohit Fan',
        role: 'admin',
      }),
    });
    expect(signupRes.status).toBe(201);
    const signupData = await signupRes.json();
    expect(signupData.token).toBeTypeOf('string');
    expect(signupData.user.role).toBe('fan'); // role escalation blocked!
    fanToken = signupData.token;

    // Unauthenticated simulate -> 401
    const unauthSim = await fetch(`${baseUrl}/api/matches/ind-eng-t10/simulate`, { method: 'POST' });
    expect(unauthSim.status).toBe(401);

    // Fan simulate -> 403
    const fanSim = await fetch(`${baseUrl}/api/matches/ind-eng-t10/simulate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    expect(fanSim.status).toBe(403);

    // Login as seeded admin
    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: runtime.config.adminEmail,
        password: runtime.config.adminPassword,
      }),
    });
    expect(adminLogin.status).toBe(200);
    const adminData = await adminLogin.json();
    expect(adminData.user.role).toBe('admin');
    adminToken = adminData.token;
  });

  it('handles predictions locking, duplicate prevention, over scoring, and leaderboard', async () => {
    // Predict Over 1 of Innings 1 (bucket 11+)
    const p1 = await fetch(`${baseUrl}/api/matches/ind-eng-t10/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '11+' }),
    });
    expect(p1.status).toBe(201);

    // Duplicate prediction for same over -> 409
    const pDup = await fetch(`${baseUrl}/api/matches/ind-eng-t10/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
    });
    expect(pDup.status).toBe(409);

    // Simulate 1st ball (4 runs) -> Over 1 is now started and locked!
    const b1 = await fetch(`${baseUrl}/api/matches/ind-eng-t10/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ runsOffBat: 4 }),
    });
    expect(b1.status).toBe(201);

    // Another user cannot predict Over 1 anymore (locked!)
    const u2Signup = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'late@fan.test', password: 'password123', name: 'Late Fan' }),
    });
    const u2 = await u2Signup.json();
    const latePred = await fetch(`${baseUrl}/api/matches/ind-eng-t10/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${u2.token}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    expect(latePred.status).toBe(409);

    // Bowl remaining 5 legal balls of Over 1 with 2 runs each -> total over runs = 4 + 10 = 14 (11+ exact!)
    for (let i = 0; i < 5; i++) {
      await fetch(`${baseUrl}/api/matches/ind-eng-t10/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ runsOffBat: 2 }),
      });
    }

    // Check balls?since=2
    const ballsRes = await fetch(`${baseUrl}/api/matches/ind-eng-t10/balls?since=2`);
    expect(ballsRes.status).toBe(200);
    const ballsBody = await ballsRes.json();
    expect(ballsBody.balls.map((b: { seq: number }) => b.seq)).toEqual([3, 4, 5, 6]);

    // Check leaderboard scored 10 points for Rohit Fan
    const lbRes = await fetch(`${baseUrl}/api/matches/ind-eng-t10/leaderboard`);
    expect(lbRes.status).toBe(200);
    const lbBody = await lbRes.json();
    expect(lbBody.leaderboard[0].name).toBe('Rohit Fan');
    expect(lbBody.leaderboard[0].points).toBe(10);
  });

  it('enforces fan chat AI moderation (422) and rate limit (5 per 10s -> 429)', async () => {
    // Abusive message -> 422
    const modRes = await fetch(`${baseUrl}/api/matches/ind-eng-t10/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ text: 'You are a fucking idiot' }),
    });
    expect(modRes.status).toBe(422);

    // 5 valid messages pass
    for (let i = 1; i <= 5; i++) {
      const ok = await fetch(`${baseUrl}/api/matches/ind-eng-t10/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fanToken}`,
        },
        body: JSON.stringify({ text: `Great shot #${i}!` }),
      });
      expect(ok.status).toBe(201);
    }

    // 6th message within 10s -> 429
    const rateLimited = await fetch(`${baseUrl}/api/matches/ind-eng-t10/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ text: 'Message 6!' }),
    });
    expect(rateLimited.status).toBe(429);
  });

  it('answers grounded Ask the Match questions and refuses unknown questions', async () => {
    const ask1 = await fetch(`${baseUrl}/api/matches/ind-eng-t10/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What is the current score?' }),
    });
    expect(ask1.status).toBe(200);
    const data1 = await ask1.json();
    expect(data1.answer).toContain('14/0');

    const ask2 = await fetch(`${baseUrl}/api/matches/ind-eng-t10/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What is the stadium weather?' }),
    });
    expect(ask2.status).toBe(200);
    const data2 = await ask2.json();
    expect(data2.refused).toBe(true);
  });
});
