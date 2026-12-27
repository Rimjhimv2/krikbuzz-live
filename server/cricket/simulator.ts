import crypto from 'node:crypto';
import type { AppConfig } from '../config.js';
import type { MatchStore } from '../db/store.js';
import type { BallRecord, InningsState, MatchRecord } from '../db/types.js';
import type { RealtimeHub } from '../realtime/hub.js';
import type { PubSubBroker } from '../realtime/pubsub.js';
import type { LlmClient } from '../ai/llmClient.js';
import { generateAiBallCommentary } from '../ai/commentary.js';
import { generateInningsSummary } from '../ai/summary.js';
import {
  bucketForRuns,
  computeScoreboard,
  generateNextDelivery,
  scorePredictionBucket,
  type ScriptedBallInput,
} from './engine.js';
import { TEAM_AUSTRALIA, TEAM_ENGLAND, TEAM_INDIA } from './players.js';

export class MatchSimulator {
  private readonly store: MatchStore;
  private readonly hub: RealtimeHub;
  private readonly broker: PubSubBroker;
  private readonly llm: LlmClient;
  private readonly config: AppConfig;
  private timer: NodeJS.Timeout | null = null;
  private locks = new Map<string, Promise<unknown>>();
  private completedAt = new Map<string, number>();
  private inningsBreakAt = new Map<string, number>();
  private running = false;

  constructor(
    store: MatchStore,
    hub: RealtimeHub,
    broker: PubSubBroker,
    llm: LlmClient,
    config: AppConfig,
  ) {
    this.store = store;
    this.hub = hub;
    this.broker = broker;
    this.llm = llm;
    this.config = config;
  }

  async seedMatches(): Promise<void> {
    const now = new Date().toISOString();
    const demo = await this.store.upsertMatch({
      id: 'demo',
      title: 'India vs Australia — Floodlight T10',
      shortTitle: 'IND vs AUS',
      venue: 'Wankhede Stadium, Mumbai',
      format: 'T10 Live',
      maxOvers: 10,
      teamA: TEAM_INDIA,
      teamB: TEAM_AUSTRALIA,
      status: 'live',
      cycle: 1,
      lastSeq: 0,
      currentInnings: 1,
      resultText: null,
      autoSimulate: true,
      createdAt: now,
    });

    await this.store.upsertMatch({
      id: 'ind-eng-t10',
      title: 'India vs England — Admin Showcase T10',
      shortTitle: 'IND vs ENG',
      venue: 'M. Chinnaswamy Stadium, Bengaluru',
      format: 'T10',
      maxOvers: 10,
      teamA: TEAM_INDIA,
      teamB: TEAM_ENGLAND,
      status: 'live',
      cycle: 1,
      lastSeq: 0,
      currentInnings: 1,
      resultText: null,
      autoSimulate: false,
      createdAt: now,
    });

    // Seed an exciting opening 2.2 overs (14 balls) if demo has never been bowled yet
    if (demo.lastSeq === 0) {
      for (let i = 0; i < 14; i++) {
        await this.stepMatch('demo', undefined, { silent: true });
      }
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.timer = setInterval(() => {
      void this.tickDemo();
    }, this.config.simulatorIntervalMs);
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async withMatchLock<T>(matchId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(matchId) || Promise.resolve();
    const next = prev.then(fn, fn);
    this.locks.set(matchId, next.catch(() => undefined));
    return next;
  }

  private async tickDemo(): Promise<void> {
    if (!this.running) return;
    try {
      const isLeader = await this.broker.acquireLeaderLease(
        'krikbuzz:sim:leader:demo',
        this.config.instanceId,
        Math.max(5000, this.config.simulatorIntervalMs * 2 + 1000),
      );
      if (!isLeader) return;

      const match = await this.store.getMatch('demo');
      if (!match || !match.autoSimulate) return;

      // Brief 5-second pause at end of innings or completed match so fans can see summary/result,
      // while never letting gap exceed long periods; note: only pause 1 tick at innings break
      if (match.status === 'completed') {
        const doneAt = this.completedAt.get('demo') ?? Date.now();
        this.completedAt.set('demo', doneAt);
        if (Date.now() - doneAt < 5000) return;
        this.completedAt.delete('demo');
        await this.resetMatchCycle('demo');
      } else if (match.status === 'innings_break') {
        const breakAt = this.inningsBreakAt.get('demo') ?? Date.now();
        this.inningsBreakAt.set('demo', breakAt);
        if (Date.now() - breakAt < 2500) return;
        this.inningsBreakAt.delete('demo');
      }

      await this.stepMatch('demo', undefined, { forceAiCommentary: false });
    } catch {
      // Keep simulator loop alive across transient errors
    }
  }

  async resetMatchCycle(matchId: string): Promise<MatchRecord> {
    return this.withMatchLock(matchId, async () => {
      const updated = await this.store.startNextCycle(matchId, 2);
      const scoreboard = computeScoreboard(updated, []);
      await this.hub.publish({
        type: 'match_reset',
        matchId,
        payload: {
          match: updated,
          scoreboard,
        },
      });
      return updated;
    });
  }

  async stepMatch(
    matchId: string,
    override?: ScriptedBallInput,
    options?: { silent?: boolean; forceAiCommentary?: boolean },
  ): Promise<{ ball: BallRecord; scoreboard: ReturnType<typeof computeScoreboard> }> {
    return this.withMatchLock(matchId, async () => {
      let match = await this.store.getMatch(matchId);
      if (!match) {
        throw new Error(`Match ${matchId} not found`);
      }

      if (match.status === 'completed') {
        match = await this.store.startNextCycle(matchId, 2);
        this.completedAt.delete(matchId);
        if (!options?.silent) {
          await this.hub.publish({
            type: 'match_reset',
            matchId,
            payload: { match, scoreboard: computeScoreboard(match, []) },
          });
        }
      }

      const cycleBalls = await this.store.getBallsForCycle(matchId, match.cycle);

      let overCompletedInfo: { innings: 1 | 2; over: number; runs: number } | null = null;
      let inningsCompletedInfo: { innings: 1 | 2; state: InningsState } | null = null;

      const { ball, match: updatedMatch } = await this.store.appendBallAtomic(matchId, (nextSeq, currentMatch) => {
        const res = generateNextDelivery(currentMatch, cycleBalls, nextSeq, override);
        overCompletedInfo = res.overCompleted;
        inningsCompletedInfo = res.inningsCompleted;
        return {
          ball: res.ball,
          nextStatus: res.nextStatus,
          nextInnings: res.nextInnings,
          nextResultText: res.nextResultText,
        };
      });

      const allBalls = [...cycleBalls, ball];
      const scoreboard = computeScoreboard(updatedMatch, allBalls);

      if (updatedMatch.status === 'innings_break') {
        this.inningsBreakAt.set(matchId, Date.now());
      } else if (updatedMatch.status === 'completed') {
        this.completedAt.set(matchId, Date.now());
      }

      if (!options?.silent) {
        // Broadcast IMMEDIATELY — AI commentary never blocks the live ball feed
        await this.hub.broadcastBall(ball, scoreboard);
      }

      // Score predictions if over ended
      if (overCompletedInfo) {
        const oc = overCompletedInfo as { innings: 1 | 2; over: number; runs: number };
        const actualBucket = bucketForRuns(oc.runs);
        const scored = await this.store.scoreOverPredictions(
          matchId,
          updatedMatch.cycle,
          oc.innings,
          oc.over,
          oc.runs,
          actualBucket,
          (predBucket) => {
            const r = scorePredictionBucket(predBucket, oc.runs);
            return { points: r.points, outcome: r.outcome };
          },
        );
        if (scored.length > 0 && !options?.silent) {
          const leaderboard = await this.store.getLeaderboard(matchId);
          await this.hub.publish({
            type: 'leaderboard',
            matchId,
            payload: {
              innings: oc.innings,
              over: oc.over,
              actualRuns: oc.runs,
              actualBucket,
              scoredCount: scored.length,
              leaderboard,
            },
          });
        }
      }

      // Generate G2 Innings Summary immediately (and refine via LLM asynchronously if enabled)
      if (inningsCompletedInfo) {
        const ic = inningsCompletedInfo as { innings: 1 | 2; state: InningsState };
        await this.generateAndPublishSummary(updatedMatch, ic.state, Boolean(options?.silent));
      }

      // Async AI commentary enrichment (non-blocking; active when viewers/activity present or admin requested)
      if (!options?.silent && this.llm.isEnabled() && (options?.forceAiCommentary || this.hub.hasActiveInterest(matchId))) {
        void this.enrichCommentaryAsync(ball);
      }

      return { ball, scoreboard };
    });
  }

  private async enrichCommentaryAsync(ball: BallRecord): Promise<void> {
    try {
      const result = await generateAiBallCommentary(ball, this.llm);
      if (result.source === 'llm' && result.commentary !== ball.commentary) {
        await this.store.updateBallCommentary(ball.matchId, ball.seq, result.commentary, 'llm');
        await this.hub.publish({
          type: 'commentary',
          matchId: ball.matchId,
          payload: {
            seq: ball.seq,
            commentary: result.commentary,
            commentarySource: 'llm',
          },
        });
      }
    } catch {
      // Never crash background commentary enrichment
    }
  }

  private async generateAndPublishSummary(
    match: MatchRecord,
    inn: InningsState,
    silent: boolean,
  ): Promise<void> {
    try {
      const llmOffPlaceholder = { isEnabled: () => false } as unknown as LlmClient;
      const instantSummary = await generateInningsSummary(match, inn, llmOffPlaceholder);
      await this.store.saveInningsSummary(instantSummary);
      if (!silent) {
        await this.hub.publish({
          type: 'innings_summary',
          matchId: match.id,
          payload: {
            summary: instantSummary,
          },
        });
      }

      if (this.llm.isEnabled()) {
        void generateInningsSummary(match, inn, this.llm)
          .then(async (aiSummary) => {
            if (aiSummary.source === 'llm') {
              await this.store.saveInningsSummary(aiSummary);
              if (!silent) {
                await this.hub.publish({
                  type: 'innings_summary',
                  matchId: match.id,
                  payload: { summary: aiSummary },
                });
              }
            }
          })
          .catch(() => undefined);
      }
    } catch {
      // Never crash summary generation
    }
  }
}

export function createMatchIdToken(): string {
  return crypto.randomUUID();
}
