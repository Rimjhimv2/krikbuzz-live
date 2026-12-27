import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import express, { type Express } from 'express';
import type { AppConfig } from './config.js';
import { createStore } from './db/createStore.js';
import type { MatchStore } from './db/store.js';
import type { PredictionBucket } from './db/types.js';
import { computeScoreboard, type ScriptedBallInput } from './cricket/engine.js';
import { MatchSimulator } from './cricket/simulator.js';
import { LlmClient } from './ai/llmClient.js';
import { moderateChatMessage } from './ai/moderation.js';
import { askTheMatch } from './ai/askMatch.js';
import { createBroker, type PubSubBroker } from './realtime/pubsub.js';
import { RealtimeHub } from './realtime/hub.js';
import {
  createAuthMiddleware,
  hashPassword,
  signToken,
  toPublicUser,
  verifyPassword,
  type AuthenticatedRequest,
} from './middleware/auth.js';
import { createUserRateLimiter } from './middleware/rateLimit.js';

export interface KrikbuzzRuntime {
  app: Express;
  server: http.Server;
  store: MatchStore;
  broker: PubSubBroker;
  hub: RealtimeHub;
  simulator: MatchSimulator;
  llm: LlmClient;
  config: AppConfig;
  startSimulator: () => void;
  close: () => Promise<void>;
}

const VALID_BUCKETS = new Set<PredictionBucket>(['0-5', '6-10', '11+']);

export async function createKrikbuzzApp(config: AppConfig, options?: { startAutoSimulator?: boolean }): Promise<KrikbuzzRuntime> {
  const { store, driver } = await createStore(config);
  const broker = await createBroker(config.redisUrl);
  const hub = new RealtimeHub(store, broker);
  const llm = new LlmClient(config.llm);
  const simulator = new MatchSimulator(store, hub, broker, llm, config);

  // Seed admin + default fan showcase account & matches
  await store.ensureSeedUser(config.adminEmail, config.adminName, 'admin', hashPassword(config.adminPassword));
  await store.ensureSeedUser('fan@krikbuzz.live', 'Aarav (Fan)', 'fan', hashPassword('Fan@1234'));
  await simulator.seedMatches();

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '256kb' }));

  const { requireAuth, requireAdmin } = createAuthMiddleware(config.jwtSecret);
  const chatSpamShield = createUserRateLimiter(broker, 20, 10_000, 'chat_spam');

  // Mark client activity for smart LLM commentary quota management
  app.use('/api/matches', (_req, _res, next) => {
    hub.markActivity();
    next();
  });

  // 1. Health check
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      instanceId: config.instanceId,
      dbDriver: driver,
      redisConnected: broker.isRedisConnected(),
      wsConnections: hub.getConnectionCount(),
      llmProvider: llm.getProviderLabel(),
    });
  });

  // 2. Auth: signup & login
  app.post('/api/auth/signup', async (req, res) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';

      if (!email || !email.includes('@')) {
        res.status(400).json({ error: 'Valid email is required' });
        return;
      }
      if (password.length < 4) {
        res.status(400).json({ error: 'Password must be at least 4 characters' });
        return;
      }
      if (!name) {
        res.status(400).json({ error: 'Name is required' });
        return;
      }

      const existing = await store.getUserByEmail(email);
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists' });
        return;
      }

      // Security: role is ALWAYS forced to 'fan' on public signup
      const created = await store.createUser({
        id: `usr_${crypto.randomUUID()}`,
        email,
        name: name.slice(0, 60),
        role: 'fan',
        passwordHash: hashPassword(password),
        createdAt: new Date().toISOString(),
      });

      const user = toPublicUser(created);
      const token = signToken(user, config.jwtSecret);
      res.status(201).json({ token, user });
    } catch {
      res.status(500).json({ error: 'Failed to create account' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required' });
        return;
      }

      const userRecord = await store.getUserByEmail(email);
      if (!userRecord || !verifyPassword(password, userRecord.passwordHash)) {
        res.status(401).json({ error: 'Invalid email or password' });
        return;
      }

      const user = toPublicUser(userRecord);
      const token = signToken(user, config.jwtSecret);
      res.json({ token, user });
    } catch {
      res.status(500).json({ error: 'Failed to log in' });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // 3. Matches & Balls
  app.get('/api/matches', async (_req, res) => {
    try {
      const matches = await store.listMatches();
      const enriched = await Promise.all(
        matches.map(async (m) => {
          const cycleBalls = await store.getBallsForCycle(m.id, m.cycle);
          const scoreboard = computeScoreboard(m, cycleBalls);
          return {
            ...m,
            scoreboard,
          };
        }),
      );
      res.json({ matches: enriched });
    } catch {
      res.status(500).json({ error: 'Failed to load matches' });
    }
  });

  app.get('/api/matches/:id', async (req, res) => {
    try {
      const match = await store.getMatch(String(req.params.id));
      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }
      const [cycleBalls, summaries, chat] = await Promise.all([
        store.getBallsForCycle(match.id, match.cycle),
        store.getInningsSummaries(match.id, match.cycle),
        store.getChatMessages(match.id, 40),
      ]);
      const scoreboard = computeScoreboard(match, cycleBalls);
      res.json({
        match,
        scoreboard,
        summaries,
        chat,
        balls: cycleBalls.slice(-60),
      });
    } catch {
      res.status(500).json({ error: 'Failed to load match' });
    }
  });

  app.get('/api/matches/:id/balls', async (req, res) => {
    try {
      const match = await store.getMatch(String(req.params.id));
      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }
      const rawSince = req.query.since;
      const parsed = rawSince !== undefined && rawSince !== '' ? Number(rawSince) : 0;
      const sinceSeq = Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
      const balls = await store.getBallsSince(match.id, sinceSeq, 500);
      res.json({ balls });
    } catch {
      res.status(500).json({ error: 'Failed to load balls' });
    }
  });

  // 4. Predictions & Leaderboard (M4)
  app.post('/api/matches/:id/predictions', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const match = await store.getMatch(String(req.params.id));
      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }
      const innings = Number(req.body?.innings);
      const over = Number(req.body?.over);
      const bucket = req.body?.bucket as PredictionBucket;

      if (innings !== 1 && innings !== 2) {
        res.status(400).json({ error: 'innings must be 1 or 2' });
        return;
      }
      if (!Number.isInteger(over) || over < 1 || over > match.maxOvers) {
        res.status(400).json({ error: `over must be an integer between 1 and ${match.maxOvers}` });
        return;
      }
      if (!VALID_BUCKETS.has(bucket)) {
        res.status(400).json({ error: 'bucket must be one of "0-5", "6-10", or "11+"' });
        return;
      }

      const cycleBalls = await store.getBallsForCycle(match.id, match.cycle);
      const scoreboard = computeScoreboard(match, cycleBalls);

      if (scoreboard.status === 'completed') {
        res.status(409).json({ error: 'Predictions locked: match cycle is completed' });
        return;
      }
      if (innings < scoreboard.currentInnings) {
        res.status(409).json({ error: 'Predictions locked: innings has already completed' });
        return;
      }
      if (innings === scoreboard.currentInnings && over <= scoreboard.startedOvers) {
        res.status(409).json({ error: `Predictions locked: over ${over} has already started` });
        return;
      }

      try {
        const prediction = await store.createPrediction({
          id: `prd_${crypto.randomUUID()}`,
          matchId: match.id,
          cycle: match.cycle,
          userId: req.user!.id,
          userName: req.user!.name,
          innings: innings as 1 | 2,
          over,
          bucket,
        });
        res.status(201).json({ prediction });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.toLowerCase().includes('unique') || msg.toLowerCase().includes('duplicate')) {
          res.status(409).json({ error: 'One prediction per fan per over is allowed' });
          return;
        }
        throw err;
      }
    } catch {
      res.status(500).json({ error: 'Failed to submit prediction' });
    }
  });

  app.get('/api/matches/:id/predictions/me', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const match = await store.getMatch(String(req.params.id));
      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }
      const predictions = await store.getUserPredictions(match.id, match.cycle, req.user!.id);
      res.json({ predictions });
    } catch {
      res.status(500).json({ error: 'Failed to load predictions' });
    }
  });

  app.get('/api/matches/:id/leaderboard', async (req, res) => {
    try {
      const match = await store.getMatch(String(req.params.id));
      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }
      const leaderboard = await store.getLeaderboard(match.id);
      res.json({ leaderboard });
    } catch {
      res.status(500).json({ error: 'Failed to load leaderboard' });
    }
  });

  // 5. Fan Chat + Rate limit + AI Moderation (M5)
  app.get('/api/matches/:id/chat', async (req, res) => {
    try {
      const match = await store.getMatch(String(req.params.id));
      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }
      const messages = await store.getChatMessages(match.id, 50);
      res.json({ messages });
    } catch {
      res.status(500).json({ error: 'Failed to load chat' });
    }
  });

  app.post('/api/matches/:id/chat', requireAuth, chatSpamShield, async (req: AuthenticatedRequest, res) => {
    try {
      const match = await store.getMatch(String(req.params.id));
      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }
      const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!rawText) {
        res.status(400).json({ error: 'Message text is required' });
        return;
      }
      if (rawText.length > 500) {
        res.status(400).json({ error: 'Message must be 500 characters or fewer' });
        return;
      }

      const mod = await moderateChatMessage(rawText, llm);
      if (!mod.allowed) {
        res.status(422).json({
          error: 'Message blocked by AI moderation',
          reason: mod.reason || 'Abusive or inappropriate content is not allowed.',
        });
        return;
      }

      const rl = await broker.checkRateLimit(`rl:chat:${req.user!.id}`, 5, 10_000);
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(Math.ceil(rl.retryAfterMs / 1000)));
        res.status(429).json({
          error: 'Rate limit exceeded: maximum 5 messages per 10 seconds',
          retryAfterMs: rl.retryAfterMs,
        });
        return;
      }

      const message = await store.addChatMessage({
        id: `msg_${crypto.randomUUID()}`,
        matchId: match.id,
        userId: req.user!.id,
        userName: req.user!.name,
        text: rawText,
        createdAt: new Date().toISOString(),
      });

      await hub.publish({
        type: 'chat',
        matchId: match.id,
        payload: { message },
      });

      res.status(201).json({ message });
    } catch {
      res.status(500).json({ error: 'Failed to send chat message' });
    }
  });

  // 6. Ask the match (M6b)
  app.post('/api/matches/:id/ask', async (req, res) => {
    try {
      const match = await store.getMatch(String(req.params.id));
      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }
      const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
      if (!question) {
        res.status(400).json({ error: 'question is required' });
        return;
      }

      const cycleBalls = await store.getBallsForCycle(match.id, match.cycle);
      const scoreboard = computeScoreboard(match, cycleBalls);
      const result = await askTheMatch(question, match, scoreboard, cycleBalls, llm);

      res.json({
        answer: result.answer,
        grounded: result.grounded,
        refused: result.refused,
        source: result.source,
        asOfSeq: scoreboard.lastBallSeq,
      });
    } catch {
      res.status(500).json({ error: 'Failed to answer match question' });
    }
  });

  // 7. Admin Simulation (M1 + Admin endpoint)
  app.post('/api/matches/:id/simulate', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const match = await store.getMatch(String(req.params.id));
      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      if (req.body?.action === 'reset') {
        const updated = await simulator.resetMatchCycle(match.id);
        const scoreboard = computeScoreboard(updated, []);
        res.json({ reset: true, match: updated, scoreboard });
        return;
      }

      const countRaw = req.body?.count !== undefined ? Number(req.body.count) : 1;
      const count = Math.min(60, Math.max(1, Number.isInteger(countRaw) ? countRaw : 1));
      const override: ScriptedBallInput | undefined =
        req.body &&
        (req.body.runs !== undefined ||
          req.body.runsOffBat !== undefined ||
          req.body.extraType !== undefined ||
          req.body.isWicket !== undefined ||
          req.body.batter !== undefined ||
          req.body.bowler !== undefined)
          ? {
              runs: req.body.runs !== undefined ? Number(req.body.runs) : undefined,
              runsOffBat: req.body.runsOffBat !== undefined ? Number(req.body.runsOffBat) : undefined,
              extraType: req.body.extraType ?? undefined,
              extraRuns: req.body.extraRuns !== undefined ? Number(req.body.extraRuns) : undefined,
              isWicket: Boolean(req.body.isWicket),
              wicketType: req.body.wicketType ?? undefined,
              batter: typeof req.body.batter === 'string' ? req.body.batter : undefined,
              bowler: typeof req.body.bowler === 'string' ? req.body.bowler : undefined,
              shotDescription: typeof req.body.shotDescription === 'string' ? req.body.shotDescription : undefined,
            }
          : undefined;

      const balls = [];
      let latestScoreboard = null;
      for (let i = 0; i < count; i++) {
        const stepped = await simulator.stepMatch(match.id, override, {
          forceAiCommentary: true,
        });
        balls.push(stepped.ball);
        latestScoreboard = stepped.scoreboard;
      }

      res.status(201).json({
        ball: balls[balls.length - 1],
        balls,
        scoreboard: latestScoreboard,
      });
    } catch {
      res.status(500).json({ error: 'Failed to simulate delivery' });
    }
  });

  // 8. Push subscription endpoint (Bonus)
  app.post('/api/push/subscribe', async (req, res) => {
    try {
      const matchId = typeof req.body?.matchId === 'string' ? req.body.matchId : 'demo';
      const subscription = req.body?.subscription;
      const endpoint = typeof subscription?.endpoint === 'string' ? subscription.endpoint : '';
      if (!endpoint) {
        res.status(400).json({ error: 'Valid push subscription endpoint required' });
        return;
      }
      await store.savePushSubscription(endpoint, JSON.stringify(subscription), matchId);
      res.status(201).json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to store subscription' });
    }
  });

  // Serve built Vite PWA static files in production
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  server.on('upgrade', (req, socket, head) => {
    hub.handleUpgrade(req, socket, head);
  });

  if (options?.startAutoSimulator !== false) {
    simulator.start();
  }

  return {
    app,
    server,
    store,
    broker,
    hub,
    simulator,
    llm,
    config,
    startSimulator: () => simulator.start(),
    close: async () => {
      simulator.stop();
      await hub.close();
      await broker.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.close();
    },
  };
}
