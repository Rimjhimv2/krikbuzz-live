export type UserRole = 'fan' | 'admin';

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  passwordHash: string;
  createdAt: string;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface TeamInfo {
  code: string;
  name: string;
  color: string;
  players: string[];
  bowlers: string[];
}

export type MatchStatus = 'live' | 'innings_break' | 'completed';

export interface MatchRecord {
  id: string;
  title: string;
  shortTitle: string;
  venue: string;
  format: string;
  maxOvers: number;
  teamA: TeamInfo;
  teamB: TeamInfo;
  status: MatchStatus;
  cycle: number;
  lastSeq: number;
  currentInnings: 1 | 2;
  resultText: string | null;
  autoSimulate: boolean;
  createdAt: string;
}

export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye';
export type WicketType = 'bowled' | 'caught' | 'lbw' | 'stumped' | 'runout';

export interface BallRecord {
  seq: number;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  displayOver: string;
  battingTeam: string;
  bowlingTeam: string;
  batter: string;
  nonStriker: string;
  bowler: string;
  runs: number;
  runsOffBat: number;
  extraRuns: number;
  extraType: ExtraType | null;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: WicketType | null;
  dismissedBatter: string | null;
  fielder: string | null;
  shotDescription: string;
  commentary: string;
  commentarySource: 'llm' | 'fallback';
  timestamp: string;
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissal: string | null;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
}

export interface FallOfWicket {
  wicketNumber: number;
  score: number;
  over: string;
  batter: string;
  bowler: string;
  wicketType: WicketType;
}

export interface OverSummary {
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  completed: boolean;
  events: string[];
  bowler: string;
}

export interface InningsState {
  inningsNumber: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: {
    total: number;
    wides: number;
    noballs: number;
    byes: number;
    legbyes: number;
  };
  battingCard: BatterStats[];
  bowlingCard: BowlerStats[];
  fallOfWickets: FallOfWicket[];
  overSummaries: OverSummary[];
  completed: boolean;
}

export interface Scoreboard {
  matchId: string;
  title: string;
  shortTitle: string;
  venue: string;
  format: string;
  cycle: number;
  status: MatchStatus;
  maxOvers: number;
  currentInnings: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target: number | null;
  requiredRuns: number | null;
  ballsRemaining: number;
  requiredRunRate: number | null;
  resultText: string | null;
  currentOver: number;
  startedOvers: number;
  predictableInnings: 1 | 2;
  predictableOver: number | null;
  striker: BatterStats | null;
  nonStriker: BatterStats | null;
  currentBowler: BowlerStats | null;
  recentTokens: string[];
  lastBallSeq: number;
  innings: InningsState[];
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface PredictionRecord {
  id: string;
  matchId: string;
  cycle: number;
  userId: string;
  userName: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  status: 'pending' | 'scored';
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number;
  outcome: 'exact' | 'close' | 'miss' | null;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  exactHits: number;
  closeHits: number;
  totalPredictions: number;
}

export interface ChatMessageRecord {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface InningsSummaryRecord {
  id: string;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  battingTeam: string;
  scoreText: string;
  summary: string;
  highlights: string[];
  source: 'llm' | 'fallback';
  createdAt: string;
}

export interface RealtimeEvent {
  type: 'ball' | 'commentary' | 'chat' | 'leaderboard' | 'innings_summary' | 'match_reset';
  matchId: string;
  payload: Record<string, unknown>;
}
