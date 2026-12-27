import type {
  BallRecord,
  ChatMessageRecord,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchRecord,
  MatchStatus,
  PredictionBucket,
  PredictionRecord,
  UserRecord,
  UserRole,
} from './types.js';

export interface CreatePredictionInput {
  id: string;
  matchId: string;
  cycle: number;
  userId: string;
  userName: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
}

export interface MatchStore {
  init(): Promise<void>;
  close(): Promise<void>;

  // Users & auth
  getUserByEmail(email: string): Promise<UserRecord | null>;
  getUserById(id: string): Promise<UserRecord | null>;
  createUser(user: UserRecord): Promise<UserRecord>;
  ensureSeedUser(email: string, name: string, role: UserRole, passwordHash: string): Promise<UserRecord>;

  // Matches & balls
  listMatches(): Promise<MatchRecord[]>;
  getMatch(matchId: string): Promise<MatchRecord | null>;
  upsertMatch(match: MatchRecord): Promise<MatchRecord>;
  updateMatchState(
    matchId: string,
    patch: Partial<Pick<MatchRecord, 'status' | 'cycle' | 'lastSeq' | 'currentInnings' | 'resultText' | 'autoSimulate'>>,
  ): Promise<MatchRecord>;
  appendBallAtomic(
    matchId: string,
    buildBall: (nextSeq: number, match: MatchRecord) => {
      ball: BallRecord;
      nextStatus: MatchStatus;
      nextInnings: 1 | 2;
      nextResultText: string | null;
    },
  ): Promise<{ ball: BallRecord; match: MatchRecord }>;
  updateBallCommentary(matchId: string, seq: number, commentary: string, source: 'llm' | 'fallback'): Promise<void>;
  getBallsSince(matchId: string, sinceSeq: number, limit?: number): Promise<BallRecord[]>;
  getBallsForCycle(matchId: string, cycle: number): Promise<BallRecord[]>;
  startNextCycle(matchId: string, maxCyclesToRetain?: number): Promise<MatchRecord>;

  // Predictions & leaderboard
  createPrediction(input: CreatePredictionInput): Promise<PredictionRecord>;
  getUserPredictions(matchId: string, cycle: number, userId: string): Promise<PredictionRecord[]>;
  scoreOverPredictions(
    matchId: string,
    cycle: number,
    innings: 1 | 2,
    over: number,
    actualRuns: number,
    actualBucket: PredictionBucket,
    computePoints: (predicted: PredictionBucket) => { points: number; outcome: 'exact' | 'close' | 'miss' },
  ): Promise<PredictionRecord[]>;
  getLeaderboard(matchId: string): Promise<LeaderboardEntry[]>;

  // Chat
  addChatMessage(msg: ChatMessageRecord): Promise<ChatMessageRecord>;
  getChatMessages(matchId: string, limit?: number): Promise<ChatMessageRecord[]>;

  // Innings summaries (G2)
  saveInningsSummary(summary: InningsSummaryRecord): Promise<InningsSummaryRecord>;
  getInningsSummaries(matchId: string, cycle: number): Promise<InningsSummaryRecord[]>;

  // Push subscriptions (Bonus)
  savePushSubscription(endpoint: string, subscriptionJson: string, matchId: string): Promise<void>;
  getPushSubscriptions(matchId: string): Promise<string[]>;
}
