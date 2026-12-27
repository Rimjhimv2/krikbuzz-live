import crypto from 'node:crypto';
import { Pool } from 'pg';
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
    createdAt: new Date(String(row.created_at)).toISOString(),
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
    teamA: (typeof row.team_a_json === 'string' ? JSON.parse(row.team_a_json) : row.team_a_json) as TeamInfo,
    teamB: (typeof row.team_b_json === 'string' ? JSON.parse(row.team_b_json) : row.team_b_json) as TeamInfo,
    status: row.status as MatchStatus,
    cycle: Number(row.cycle),
    lastSeq: Number(row.last_seq),
    currentInnings: Number(row.current_innings) as 1 | 2,
    resultText: row.result_text === null ? null : String(row.result_text),
    autoSimulate: Boolean(row.auto_simulate),
    createdAt: new Date(String(row.created_at)).toISOString(),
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
    isLegal: Boolean(row.is_legal),
    isWicket: Boolean(row.is_wicket),
    wicketType: row.wicket_type === null ? null : (String(row.wicket_type) as WicketType),
    dismissedBatter: row.dismissed_batter === null ? null : String(row.dismissed_batter),
    fielder: row.fielder === null ? null : String(row.fielder),
    shotDescription: String(row.shot_description),
    commentary: String(row.commentary),
    commentarySource: String(row.commentary_source) as 'llm' | 'fallback',
    timestamp: new Date(String(row.timestamp)).toISOString(),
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
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

export class PostgresStore implements MatchStore {
  private pool: Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool({
      connectionString: databaseUrl,
      ssl: databaseUrl.includes('localhost') || databaseUrl.includes('127.0.0.1') || databaseUrl.includes('@postgres')
        ? false
        : { rejectUnauthorized: false },
    });
  }

  async init(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('fan', 'admin')),
        password_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL
      );

      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        short_title TEXT NOT NULL,
        venue TEXT NOT NULL,
        format TEXT NOT NULL,
        max_overs INTEGER NOT NULL,
        team_a_json JSONB NOT NULL,
        team_b_json JSONB NOT NULL,
        status TEXT NOT NULL,
        cycle INTEGER NOT NULL DEFAULT 1,
        last_seq INTEGER NOT NULL DEFAULT 0,
        current_innings INTEGER NOT NULL DEFAULT 1,
        result_text TEXT,
        auto_simulate BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL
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
        is_legal BOOLEAN NOT NULL,
        is_wicket BOOLEAN NOT NULL,
        wicket_type TEXT,
        dismissed_batter TEXT,
        fielder TEXT,
        shot_description TEXT NOT NULL,
        commentary TEXT NOT NULL,
        commentary_source TEXT NOT NULL DEFAULT 'fallback',
        timestamp TIMESTAMPTZ NOT NULL,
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
        created_at TIMESTAMPTZ NOT NULL,
        UNIQUE (match_id, cycle, user_id, innings, over_num)
      );
      CREATE INDEX IF NOT EXISTS idx_predictions_lookup ON predictions(match_id, cycle, innings, over_num);

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL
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
        highlights_json JSONB NOT NULL,
        source TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL,
        UNIQUE (match_id, cycle, innings)
      );

      CREATE TABLE IF NOT EXISTS push_subscriptions (
        endpoint TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        subscription_json TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL
      );
    `);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const res = await this.pool.query('SELECT * FROM users WHERE lower(email) = lower($1)', [email]);
    return res.rows[0] ? toUser(res.rows[0]) : null;
  }

  async getUserById(id: string): Promise<UserRecord | null> {
    const res = await this.pool.query('SELECT * FROM users WHERE id = $1', [id]);
    return res.rows[0] ? toUser(res.rows[0]) : null;
  }

  async createUser(user: UserRecord): Promise<UserRecord> {
    const lowerEmail = user.email.toLowerCase();
    await this.pool.query(
      'INSERT INTO users (id, email, name, role, password_hash, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
      [user.id, lowerEmail, user.name, user.role, user.passwordHash, user.createdAt],
    );
    return { ...user, email: lowerEmail };
  }

  async ensureSeedUser(email: string, name: string, role: UserRole, passwordHash: string): Promise<UserRecord> {
    const existing = await this.getUserByEmail(email);
    if (existing) return existing;
    try {
      return await this.createUser({
        id: `usr_${crypto.randomUUID()}`,
        email: email.toLowerCase(),
        name,
        role,
        passwordHash,
        createdAt: new Date().toISOString(),
      });
    } catch {
      const retry = await this.getUserByEmail(email);
      if (retry) return retry;
      throw new Error('Failed to ensure seed user');
    }
  }

  async listMatches(): Promise<MatchRecord[]> {
    const res = await this.pool.query('SELECT * FROM matches ORDER BY auto_simulate DESC, created_at ASC');
    return res.rows.map(toMatch);
  }

  async getMatch(matchId: string): Promise<MatchRecord | null> {
    const res = await this.pool.query('SELECT * FROM matches WHERE id = $1', [matchId]);
    return res.rows[0] ? toMatch(res.rows[0]) : null;
  }

  async upsertMatch(match: MatchRecord): Promise<MatchRecord> {
    await this.pool.query(
      `INSERT INTO matches (
        id, title, short_title, venue, format, max_overs, team_a_json, team_b_json,
        status, cycle, last_seq, current_innings, result_text, auto_simulate, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11, $12, $13, $14, $15)
      ON CONFLICT (id) DO NOTHING`,
      [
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
        match.autoSimulate,
        match.createdAt,
      ],
    );
    const saved = await this.getMatch(match.id);
    return saved || match;
  }

  async updateMatchState(
    matchId: string,
    patch: Partial<Pick<MatchRecord, 'status' | 'cycle' | 'lastSeq' | 'currentInnings' | 'resultText' | 'autoSimulate'>>,
  ): Promise<MatchRecord> {
    const cur = await this.getMatch(matchId);
    if (!cur) throw new Error(`Match ${matchId} not found`);
    const next: MatchRecord = { ...cur, ...patch };
    await this.pool.query(
      `UPDATE matches SET status = $1, cycle = $2, last_seq = $3, current_innings = $4, result_text = $5, auto_simulate = $6 WHERE id = $7`,
      [next.status, next.cycle, next.lastSeq, next.currentInnings, next.resultText, next.autoSimulate, matchId],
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
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query('SELECT * FROM matches WHERE id = $1 FOR UPDATE', [matchId]);
      if (!res.rows[0]) throw new Error(`Match ${matchId} not found`);
      const match = toMatch(res.rows[0]);
      const nextSeq = match.lastSeq + 1;
      const { ball, nextStatus, nextInnings, nextResultText } = buildBall(nextSeq, match);

      await client.query(
        `INSERT INTO balls (
          match_id, seq, cycle, innings, over_num, ball_in_over, display_over,
          batting_team, bowling_team, batter, non_striker, bowler,
          runs, runs_off_bat, extra_runs, extra_type, is_legal, is_wicket,
          wicket_type, dismissed_batter, fielder, shot_description,
          commentary, commentary_source, timestamp
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)`,
        [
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
          ball.isLegal,
          ball.isWicket,
          ball.wicketType,
          ball.dismissedBatter,
          ball.fielder,
          ball.shotDescription,
          ball.commentary,
          ball.commentarySource,
          ball.timestamp,
        ],
      );

      await client.query(
        'UPDATE matches SET last_seq = $1, status = $2, current_innings = $3, result_text = $4 WHERE id = $5',
        [nextSeq, nextStatus, nextInnings, nextResultText, matchId],
      );

      await client.query('COMMIT');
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
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    source: 'llm' | 'fallback',
  ): Promise<void> {
    await this.pool.query(
      'UPDATE balls SET commentary = $1, commentary_source = $2 WHERE match_id = $3 AND seq = $4',
      [commentary, source, matchId, seq],
    );
  }

  async getBallsSince(matchId: string, sinceSeq: number, limit = 500): Promise<BallRecord[]> {
    const res = await this.pool.query(
      'SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC LIMIT $3',
      [matchId, sinceSeq, limit],
    );
    return res.rows.map(toBall);
  }

  async getBallsForCycle(matchId: string, cycle: number): Promise<BallRecord[]> {
    const res = await this.pool.query(
      'SELECT * FROM balls WHERE match_id = $1 AND cycle = $2 ORDER BY seq ASC',
      [matchId, cycle],
    );
    return res.rows.map(toBall);
  }

  async startNextCycle(matchId: string, maxCyclesToRetain = 2): Promise<MatchRecord> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query('SELECT * FROM matches WHERE id = $1 FOR UPDATE', [matchId]);
      if (!res.rows[0]) throw new Error(`Match ${matchId} not found`);
      const match = toMatch(res.rows[0]);
      const nextCycle = match.cycle + 1;

      await client.query(
        "UPDATE matches SET cycle = $1, status = 'live', current_innings = 1, result_text = NULL WHERE id = $2",
        [nextCycle, matchId],
      );

      const cutoffCycle = nextCycle - maxCyclesToRetain;
      if (cutoffCycle > 0) {
        await client.query('DELETE FROM balls WHERE match_id = $1 AND cycle < $2', [matchId, cutoffCycle]);
        await client.query('DELETE FROM innings_summaries WHERE match_id = $1 AND cycle < $2', [matchId, cutoffCycle]);
      }
      await client.query('COMMIT');
      return {
        ...match,
        cycle: nextCycle,
        status: 'live',
        currentInnings: 1,
        resultText: null,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async createPrediction(input: CreatePredictionInput): Promise<PredictionRecord> {
    const createdAt = new Date().toISOString();
    await this.pool.query(
      `INSERT INTO predictions (
        id, match_id, cycle, user_id, user_name, innings, over_num, bucket, status, points, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending',0,$9)`,
      [
        input.id,
        input.matchId,
        input.cycle,
        input.userId,
        input.userName,
        input.innings,
        input.over,
        input.bucket,
        createdAt,
      ],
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
    const res = await this.pool.query(
      'SELECT * FROM predictions WHERE match_id = $1 AND cycle = $2 AND user_id = $3 ORDER BY innings DESC, over_num DESC',
      [matchId, cycle, userId],
    );
    return res.rows.map(toPrediction);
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
    const res = await this.pool.query(
      "SELECT * FROM predictions WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_num = $4 AND status = 'pending'",
      [matchId, cycle, innings, over],
    );
    const updated: PredictionRecord[] = [];
    for (const r of res.rows) {
      const pred = toPrediction(r);
      const { points, outcome } = computePoints(pred.bucket);
      await this.pool.query(
        "UPDATE predictions SET status = 'scored', actual_runs = $1, actual_bucket = $2, points = $3, outcome = $4 WHERE id = $5",
        [actualRuns, actualBucket, points, outcome, pred.id],
      );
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
    const res = await this.pool.query(
      `SELECT
        user_id,
        MAX(user_name) AS user_name,
        COALESCE(SUM(points), 0)::int AS total_points,
        SUM(CASE WHEN outcome = 'exact' THEN 1 ELSE 0 END)::int AS exact_hits,
        SUM(CASE WHEN outcome = 'close' THEN 1 ELSE 0 END)::int AS close_hits,
        COUNT(*)::int AS total_predictions
      FROM predictions
      WHERE match_id = $1
      GROUP BY user_id
      ORDER BY total_points DESC, exact_hits DESC, user_name ASC
      LIMIT 50`,
      [matchId],
    );
    return res.rows.map((row, idx) => ({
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
    await this.pool.query(
      'INSERT INTO chat_messages (id, match_id, user_id, user_name, text, created_at) VALUES ($1,$2,$3,$4,$5,$6)',
      [msg.id, msg.matchId, msg.userId, msg.userName, msg.text, msg.createdAt],
    );
    return msg;
  }

  async getChatMessages(matchId: string, limit = 50): Promise<ChatMessageRecord[]> {
    const res = await this.pool.query(
      'SELECT * FROM chat_messages WHERE match_id = $1 ORDER BY created_at DESC LIMIT $2',
      [matchId, limit],
    );
    return res.rows
      .map((r) => ({
        id: String(r.id),
        matchId: String(r.match_id),
        userId: String(r.user_id),
        userName: String(r.user_name),
        text: String(r.text),
        createdAt: new Date(String(r.created_at)).toISOString(),
      }))
      .reverse();
  }

  async saveInningsSummary(summary: InningsSummaryRecord): Promise<InningsSummaryRecord> {
    await this.pool.query(
      `INSERT INTO innings_summaries (
        id, match_id, cycle, innings, batting_team, score_text, summary, highlights_json, source, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)
      ON CONFLICT (match_id, cycle, innings) DO UPDATE SET
        summary = EXCLUDED.summary,
        highlights_json = EXCLUDED.highlights_json,
        source = EXCLUDED.source`,
      [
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
      ],
    );
    return summary;
  }

  async getInningsSummaries(matchId: string, cycle: number): Promise<InningsSummaryRecord[]> {
    const res = await this.pool.query(
      'SELECT * FROM innings_summaries WHERE match_id = $1 AND cycle = $2 ORDER BY innings ASC',
      [matchId, cycle],
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      matchId: String(r.match_id),
      cycle: Number(r.cycle),
      innings: Number(r.innings) as 1 | 2,
      battingTeam: String(r.batting_team),
      scoreText: String(r.score_text),
      summary: String(r.summary),
      highlights: (typeof r.highlights_json === 'string'
        ? JSON.parse(r.highlights_json)
        : r.highlights_json) as string[],
      source: String(r.source) as 'llm' | 'fallback',
      createdAt: new Date(String(r.created_at)).toISOString(),
    }));
  }

  async savePushSubscription(endpoint: string, subscriptionJson: string, matchId: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO push_subscriptions (endpoint, match_id, subscription_json, created_at)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (endpoint) DO UPDATE SET match_id = EXCLUDED.match_id, subscription_json = EXCLUDED.subscription_json`,
      [endpoint, matchId, subscriptionJson, new Date().toISOString()],
    );
  }

  async getPushSubscriptions(matchId: string): Promise<string[]> {
    const res = await this.pool.query('SELECT subscription_json FROM push_subscriptions WHERE match_id = $1', [matchId]);
    return res.rows.map((r) => String(r.subscription_json));
  }
}
