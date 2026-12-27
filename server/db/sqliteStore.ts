import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import type { CreatePredictionInput, MatchStore } from './store.js';
import type {
  BallRecord,
  ChatMessageRecord,
  ExtraType,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchRecord,
  MatchStatus,
  PredictionBucket,
  PredictionRecord,
  TeamInfo,
  UserRecord,
  UserRole,
  WicketType,
} from './types.js';

function toUser(row: Record<string, unknown>): UserRecord {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    role: row.role as UserRole,
    passwordHash: String(row.password_hash),
    createdAt: String(row.created_at),
  };
}

function toMatch(row: Record<string, unknown>): MatchRecord {
  return {
    id: String(row.id),
    title: String(row.title),
    shortTitle: String(row.short_title),
    venue: String(row.venue),
    format: String(row.format),
    maxOvers: Number(row.max_overs),
    teamA: JSON.parse(String(row.team_a_json)) as TeamInfo,
    teamB: JSON.parse(String(row.team_b_json)) as TeamInfo,
    status: row.status as MatchStatus,
    cycle: Number(row.cycle),
    lastSeq: Number(row.last_seq),
    currentInnings: Number(row.current_innings) as 1 | 2,
    resultText: row.result_text === null ? null : String(row.result_text),
    autoSimulate: Number(row.auto_simulate) === 1,
    createdAt: String(row.created_at),
  };
}

function toBall(row: Record<string, unknown>): BallRecord {
  return {
    seq: Number(row.seq),
    matchId: String(row.match_id),
    cycle: Number(row.cycle),
    innings: Number(row.innings) as 1 | 2,
    over: Number(row.over_num),
    ballInOver: Number(row.ball_in_over),
    displayOver: String(row.display_over),
    battingTeam: String(row.batting_team),
    bowlingTeam: String(row.bowling_team),
    batter: String(row.batter),
    nonStriker: String(row.non_striker),
    bowler: String(row.bowler),
    runs: Number(row.runs),
    runsOffBat: Number(row.runs_off_bat),
    extraRuns: Number(row.extra_runs),
    extraType: row.extra_type === null ? null : (String(row.extra_type) as ExtraType),
    isLegal: Number(row.is_legal) === 1,
    isWicket: Number(row.is_wicket) === 1,
    wicketType: row.wicket_type === null ? null : (String(row.wicket_type) as WicketType),
    dismissedBatter: row.dismissed_batter === null ? null : String(row.dismissed_batter),
    fielder: row.fielder === null ? null : String(row.fielder),
    shotDescription: String(row.shot_description),
    commentary: String(row.commentary),
    commentarySource: String(row.commentary_source) as 'llm' | 'fallback',
    timestamp: String(row.timestamp),
  };
}

function toPrediction(row: Record<string, unknown>): PredictionRecord {
  return {
    id: String(row.id),
    matchId: String(row.match_id),
    cycle: Number(row.cycle),
    userId: String(row.user_id),
    userName: String(row.user_name),
    innings: Number(row.innings) as 1 | 2,
    over: Number(row.over_num),
    bucket: String(row.bucket) as PredictionBucket,
    status: String(row.status) as 'pending' | 'scored',
    actualRuns: row.actual_runs === null ? null : Number(row.actual_runs),
    actualBucket: row.actual_bucket === null ? null : (String(row.actual_bucket) as PredictionBucket),
    points: Number(row.points),
    outcome: row.outcome === null ? null : (String(row.outcome) as 'exact' | 'close' | 'miss'),
    createdAt: String(row.created_at),
  };
}

export class SqliteStore implements MatchStore {
  private db!: DatabaseSync;
  private readonly dbPath: string;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
  }

  async init(): Promise<void> {
    if (this.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('fan', 'admin')),
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        short_title TEXT NOT NULL,
        venue TEXT NOT NULL,
        format TEXT NOT NULL,
        max_overs INTEGER NOT NULL,
        team_a_json TEXT NOT NULL,
        team_b_json TEXT NOT NULL,
        status TEXT NOT NULL,
        cycle INTEGER NOT NULL DEFAULT 1,
        last_seq INTEGER NOT NULL DEFAULT 0,
        current_innings INTEGER NOT NULL DEFAULT 1,
        result_text TEXT,
        auto_simulate INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS balls (
        match_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        cycle INTEGER NOT NULL,
        innings INTEGER NOT NULL,
        over_num INTEGER NOT NULL,
        ball_in_over INTEGER NOT NULL,
        display_over TEXT NOT NULL,
        batting_team TEXT NOT NULL,
        bowling_team TEXT NOT NULL,
        batter TEXT NOT NULL,
        non_striker TEXT NOT NULL,
        bowler TEXT NOT NULL,
        runs INTEGER NOT NULL,
        runs_off_bat INTEGER NOT NULL,
        extra_runs INTEGER NOT NULL,
        extra_type TEXT,
        is_legal INTEGER NOT NULL,
        is_wicket INTEGER NOT NULL,
        wicket_type TEXT,
        dismissed_batter TEXT,
        fielder TEXT,
        shot_description TEXT NOT NULL,
        commentary TEXT NOT NULL,
        commentary_source TEXT NOT NULL DEFAULT 'fallback',
        timestamp TEXT NOT NULL,
        PRIMARY KEY (match_id, seq)
      );
      CREATE INDEX IF NOT EXISTS idx_balls_match_cycle ON balls(match_id, cycle, seq);

      CREATE TABLE IF NOT EXISTS predictions (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        cycle INTEGER NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        innings INTEGER NOT NULL,
        over_num INTEGER NOT NULL,
        bucket TEXT NOT NULL CHECK(bucket IN ('0-5', '6-10', '11+')),
        status TEXT NOT NULL DEFAULT 'pending',
        actual_runs INTEGER,
        actual_bucket TEXT,
        points INTEGER NOT NULL DEFAULT 0,
        outcome TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (match_id, cycle, user_id, innings, over_num)
      );
      CREATE INDEX IF NOT EXISTS idx_predictions_lookup ON predictions(match_id, cycle, innings, over_num);

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_chat_match_time ON chat_messages(match_id, created_at);

      CREATE TABLE IF NOT EXISTS innings_summaries (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        cycle INTEGER NOT NULL,
        innings INTEGER NOT NULL,
        batting_team TEXT NOT NULL,
        score_text TEXT NOT NULL,
        summary TEXT NOT NULL,
        highlights_json TEXT NOT NULL,
        source TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (match_id, cycle, innings)
      );

      CREATE TABLE IF NOT EXISTS push_subscriptions (
        endpoint TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        subscription_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
    }
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const row = this.db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(email);
    return row ? toUser(row) : null;
  }

  async getUserById(id: string): Promise<UserRecord | null> {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    return row ? toUser(row) : null;
  }

  async createUser(user: UserRecord): Promise<UserRecord> {
    this.db
      .prepare('INSERT INTO users (id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(user.id, user.email.toLowerCase(), user.name, user.role, user.passwordHash, user.createdAt);
    return { ...user, email: user.email.toLowerCase() };
  }

  async ensureSeedUser(email: string, name: string, role: UserRole, passwordHash: string): Promise<UserRecord> {
    const existing = await this.getUserByEmail(email);
    if (existing) return existing;
    return this.createUser({
      id: `usr_${crypto.randomUUID()}`,
      email: email.toLowerCase(),
      name,
      role,
      passwordHash,
      createdAt: new Date().toISOString(),
    });
  }

  async listMatches(): Promise<MatchRecord[]> {
    const rows = this.db.prepare('SELECT * FROM matches ORDER BY auto_simulate DESC, created_at ASC').all();
    return rows.map(toMatch);
  }

  async getMatch(matchId: string): Promise<MatchRecord | null> {
    const row = this.db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
    return row ? toMatch(row) : null;
  }

  async upsertMatch(match: MatchRecord): Promise<MatchRecord> {
    const existing = await this.getMatch(match.id);
    if (existing) return existing;
    this.db
      .prepare(
        `INSERT INTO matches (
          id, title, short_title, venue, format, max_overs, team_a_json, team_b_json,
          status, cycle, last_seq, current_innings, result_text, auto_simulate, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        match.id,
        match.title,
        match.shortTitle,
        match.venue,
        match.format,
        match.maxOvers,
        JSON.stringify(match.teamA),
        JSON.stringify(match.teamB),
        match.status,
        match.cycle,
        match.lastSeq,
        match.currentInnings,
        match.resultText,
        match.autoSimulate ? 1 : 0,
        match.createdAt,
      );
    return match;
  }

  async updateMatchState(
    matchId: string,
    patch: Partial<Pick<MatchRecord, 'status' | 'cycle' | 'lastSeq' | 'currentInnings' | 'resultText' | 'autoSimulate'>>,
  ): Promise<MatchRecord> {
    const cur = await this.getMatch(matchId);
    if (!cur) throw new Error(`Match ${matchId} not found`);
    const next: MatchRecord = { ...cur, ...patch };
    this.db
      .prepare(
        `UPDATE matches SET status = ?, cycle = ?, last_seq = ?, current_innings = ?, result_text = ?, auto_simulate = ? WHERE id = ?`,
      )
      .run(
        next.status,
        next.cycle,
        next.lastSeq,
        next.currentInnings,
        next.resultText,
        next.autoSimulate ? 1 : 0,
        matchId,
      );
    return next;
  }

  async appendBallAtomic(
    matchId: string,
    buildBall: (nextSeq: number, match: MatchRecord) => {
      ball: BallRecord;
      nextStatus: MatchStatus;
      nextInnings: 1 | 2;
      nextResultText: string | null;
    },
  ): Promise<{ ball: BallRecord; match: MatchRecord }> {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
      if (!row) throw new Error(`Match ${matchId} not found`);
      const match = toMatch(row);
      const nextSeq = match.lastSeq + 1;
      const { ball, nextStatus, nextInnings, nextResultText } = buildBall(nextSeq, match);

      this.db
        .prepare(
          `INSERT INTO balls (
            match_id, seq, cycle, innings, over_num, ball_in_over, display_over,
            batting_team, bowling_team, batter, non_striker, bowler,
            runs, runs_off_bat, extra_runs, extra_type, is_legal, is_wicket,
            wicket_type, dismissed_batter, fielder, shot_description,
            commentary, commentary_source, timestamp
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          ball.matchId,
          ball.seq,
          ball.cycle,
          ball.innings,
          ball.over,
          ball.ballInOver,
          ball.displayOver,
          ball.battingTeam,
          ball.bowlingTeam,
          ball.batter,
          ball.nonStriker,
          ball.bowler,
          ball.runs,
          ball.runsOffBat,
          ball.extraRuns,
          ball.extraType,
          ball.isLegal ? 1 : 0,
          ball.isWicket ? 1 : 0,
          ball.wicketType,
          ball.dismissedBatter,
          ball.fielder,
          ball.shotDescription,
          ball.commentary,
          ball.commentarySource,
          ball.timestamp,
        );

      this.db
        .prepare('UPDATE matches SET last_seq = ?, status = ?, current_innings = ?, result_text = ? WHERE id = ?')
        .run(nextSeq, nextStatus, nextInnings, nextResultText, matchId);

      this.db.exec('COMMIT');
      return {
        ball,
        match: {
          ...match,
          lastSeq: nextSeq,
          status: nextStatus,
          currentInnings: nextInnings,
          resultText: nextResultText,
        },
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    source: 'llm' | 'fallback',
  ): Promise<void> {
    this.db
      .prepare('UPDATE balls SET commentary = ?, commentary_source = ? WHERE match_id = ? AND seq = ?')
      .run(commentary, source, matchId, seq);
  }

  async getBallsSince(matchId: string, sinceSeq: number, limit = 500): Promise<BallRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?')
      .all(matchId, sinceSeq, limit);
    return rows.map(toBall);
  }

  async getBallsForCycle(matchId: string, cycle: number): Promise<BallRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC')
      .all(matchId, cycle);
    return rows.map(toBall);
  }

  async startNextCycle(matchId: string, maxCyclesToRetain = 2): Promise<MatchRecord> {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
      if (!row) throw new Error(`Match ${matchId} not found`);
      const match = toMatch(row);
      const nextCycle = match.cycle + 1;

      this.db
        .prepare("UPDATE matches SET cycle = ?, status = 'live', current_innings = 1, result_text = NULL WHERE id = ?")
        .run(nextCycle, matchId);

      const cutoffCycle = nextCycle - maxCyclesToRetain;
      if (cutoffCycle > 0) {
        this.db.prepare('DELETE FROM balls WHERE match_id = ? AND cycle < ?').run(matchId, cutoffCycle);
        this.db.prepare('DELETE FROM innings_summaries WHERE match_id = ? AND cycle < ?').run(matchId, cutoffCycle);
      }
      this.db.exec('COMMIT');
      return {
        ...match,
        cycle: nextCycle,
        status: 'live',
        currentInnings: 1,
        resultText: null,
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async createPrediction(input: CreatePredictionInput): Promise<PredictionRecord> {
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO predictions (
          id, match_id, cycle, user_id, user_name, innings, over_num, bucket, status, points, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?)`,
      )
      .run(
        input.id,
        input.matchId,
        input.cycle,
        input.userId,
        input.userName,
        input.innings,
        input.over,
        input.bucket,
        createdAt,
      );
    return {
      ...input,
      status: 'pending',
      actualRuns: null,
      actualBucket: null,
      points: 0,
      outcome: null,
      createdAt,
    };
  }

  async getUserPredictions(matchId: string, cycle: number, userId: string): Promise<PredictionRecord[]> {
    const rows = this.db
      .prepare(
        'SELECT * FROM predictions WHERE match_id = ? AND cycle = ? AND user_id = ? ORDER BY innings DESC, over_num DESC',
      )
      .all(matchId, cycle, userId);
    return rows.map(toPrediction);
  }

  async scoreOverPredictions(
    matchId: string,
    cycle: number,
    innings: 1 | 2,
    over: number,
    actualRuns: number,
    actualBucket: PredictionBucket,
    computePoints: (predicted: PredictionBucket) => { points: number; outcome: 'exact' | 'close' | 'miss' },
  ): Promise<PredictionRecord[]> {
    const rows = this.db
      .prepare(
        "SELECT * FROM predictions WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? AND status = 'pending'",
      )
      .all(matchId, cycle, innings, over);
    const updated: PredictionRecord[] = [];
    const stmt = this.db.prepare(
      "UPDATE predictions SET status = 'scored', actual_runs = ?, actual_bucket = ?, points = ?, outcome = ? WHERE id = ?",
    );
    for (const r of rows) {
      const pred = toPrediction(r);
      const { points, outcome } = computePoints(pred.bucket);
      stmt.run(actualRuns, actualBucket, points, outcome, pred.id);
      updated.push({
        ...pred,
        status: 'scored',
        actualRuns,
        actualBucket,
        points,
        outcome,
      });
    }
    return updated;
  }

  async getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
    const rows = this.db
      .prepare(
        `SELECT
          user_id,
          MAX(user_name) AS user_name,
          COALESCE(SUM(points), 0) AS total_points,
          SUM(CASE WHEN outcome = 'exact' THEN 1 ELSE 0 END) AS exact_hits,
          SUM(CASE WHEN outcome = 'close' THEN 1 ELSE 0 END) AS close_hits,
          COUNT(*) AS total_predictions
        FROM predictions
        WHERE match_id = ?
        GROUP BY user_id
        ORDER BY total_points DESC, exact_hits DESC, user_name ASC
        LIMIT 50`,
      )
      .all(matchId);

    return rows.map((row, idx) => ({
      rank: idx + 1,
      userId: String(row.user_id),
      name: String(row.user_name),
      points: Number(row.total_points),
      exactHits: Number(row.exact_hits),
      closeHits: Number(row.close_hits),
      totalPredictions: Number(row.total_predictions),
    }));
  }

  async addChatMessage(msg: ChatMessageRecord): Promise<ChatMessageRecord> {
    this.db
      .prepare('INSERT INTO chat_messages (id, match_id, user_id, user_name, text, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(msg.id, msg.matchId, msg.userId, msg.userName, msg.text, msg.createdAt);
    return msg;
  }

  async getChatMessages(matchId: string, limit = 50): Promise<ChatMessageRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM chat_messages WHERE match_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(matchId, limit);
    return rows
      .map((r) => ({
        id: String(r.id),
        matchId: String(r.match_id),
        userId: String(r.user_id),
        userName: String(r.user_name),
        text: String(r.text),
        createdAt: String(r.created_at),
      }))
      .reverse();
  }

  async saveInningsSummary(summary: InningsSummaryRecord): Promise<InningsSummaryRecord> {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO innings_summaries (
          id, match_id, cycle, innings, batting_team, score_text, summary, highlights_json, source, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        summary.id,
        summary.matchId,
        summary.cycle,
        summary.innings,
        summary.battingTeam,
        summary.scoreText,
        summary.summary,
        JSON.stringify(summary.highlights),
        summary.source,
        summary.createdAt,
      );
    return summary;
  }

  async getInningsSummaries(matchId: string, cycle: number): Promise<InningsSummaryRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM innings_summaries WHERE match_id = ? AND cycle = ? ORDER BY innings ASC')
      .all(matchId, cycle);
    return rows.map((r) => ({
      id: String(r.id),
      matchId: String(r.match_id),
      cycle: Number(r.cycle),
      innings: Number(r.innings) as 1 | 2,
      battingTeam: String(r.batting_team),
      scoreText: String(r.score_text),
      summary: String(r.summary),
      highlights: JSON.parse(String(r.highlights_json)) as string[],
      source: String(r.source) as 'llm' | 'fallback',
      createdAt: String(r.created_at),
    }));
  }

  async savePushSubscription(endpoint: string, subscriptionJson: string, matchId: string): Promise<void> {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO push_subscriptions (endpoint, match_id, subscription_json, created_at) VALUES (?, ?, ?, ?)`,
      )
      .run(endpoint, matchId, subscriptionJson, new Date().toISOString());
  }

  async getPushSubscriptions(matchId: string): Promise<string[]> {
    const rows = this.db
      .prepare('SELECT subscription_json FROM push_subscriptions WHERE match_id = ?')
      .all(matchId);
    return rows.map((r) => String(r.subscription_json));
  }
}
