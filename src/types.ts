export type UserRole = 'fan' | 'admin';

export interface User {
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

export interface MatchInfo {
  id: string;
  title: string;
  shortTitle: string;
  venue: string;
  format: string;
  maxOvers: number;
  teamA: TeamInfo;
  teamB: TeamInfo;
  status: 'live' | 'innings_break' | 'completed';
  cycle: number;
  lastSeq: number;
  currentInnings: 1 | 2;
  resultText: string | null;
  autoSimulate: boolean;
  scoreboard?: Scoreboard;
}

export interface BallEvent {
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
  extraType: 'wide' | 'noball' | 'bye' | 'legbye' | null;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: 'bowled' | 'caught' | 'lbw' | 'stumped' | 'runout' | null;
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
  status: 'live' | 'innings_break' | 'completed';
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

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface InningsSummary {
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
