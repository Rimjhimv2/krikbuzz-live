import type {
  BallEvent,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchInfo,
  PredictionBucket,
  PredictionRecord,
  Scoreboard,
  User,
} from '../types';

const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';
const OFFLINE_CACHE_PREFIX = 'krikbuzz_offline_match_';

export interface CachedMatchSnapshot {
  match: MatchInfo;
  scoreboard: Scoreboard;
  balls: BallEvent[];
  summaries: InningsSummary[];
  savedAt: string;
}

export function loadSavedAuth(): { token: string | null; user: User | null } {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const rawUser = localStorage.getItem(USER_KEY);
    return {
      token,
      user: rawUser ? (JSON.parse(rawUser) as User) : null,
    };
  } catch {
    return { token: null, user: null };
  }
}

export function saveAuth(token: string, user: User): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuth(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function saveOfflineSnapshot(matchId: string, snapshot: CachedMatchSnapshot): void {
  try {
    localStorage.setItem(`${OFFLINE_CACHE_PREFIX}${matchId}`, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadOfflineSnapshot(matchId: string): CachedMatchSnapshot | null {
  try {
    const raw = localStorage.getItem(`${OFFLINE_CACHE_PREFIX}${matchId}`);
    return raw ? (JSON.parse(raw) as CachedMatchSnapshot) : null;
  } catch {
    return null;
  }
}

export class ApiError extends Error {
  status: number;
  reason?: string;

  constructor(status: number, message: string, reason?: string) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

async function request<T>(path: string, options: RequestInit = {}, token?: string | null): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, data.error || `Request failed (${res.status})`, data.reason);
  }
  return data as T;
}

export const api = {
  signup(email: string, password: string, name: string) {
    return request<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    });
  },
  login(email: string, password: string) {
    return request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },
  me(token: string) {
    return request<{ user: User }>('/api/auth/me', {}, token);
  },
  getMatches() {
    return request<{ matches: MatchInfo[] }>('/api/matches');
  },
  getMatchDetail(matchId: string) {
    return request<{
      match: MatchInfo;
      scoreboard: Scoreboard;
      summaries: InningsSummary[];
      chat: ChatMessage[];
      balls: BallEvent[];
    }>(`/api/matches/${encodeURIComponent(matchId)}`);
  },
  getBallsSince(matchId: string, sinceSeq: number) {
    return request<{ balls: BallEvent[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${encodeURIComponent(sinceSeq)}`,
    );
  },
  submitPrediction(matchId: string, innings: 1 | 2, over: number, bucket: PredictionBucket, token: string) {
    return request<{ prediction: PredictionRecord }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      {
        method: 'POST',
        body: JSON.stringify({ innings, over, bucket }),
      },
      token,
    );
  },
  getMyPredictions(matchId: string, token: string) {
    return request<{ predictions: PredictionRecord[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me`,
      {},
      token,
    );
  },
  getLeaderboard(matchId: string) {
    return request<{ leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`,
    );
  },
  sendChat(matchId: string, text: string, token: string) {
    return request<{ message: ChatMessage }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      {
        method: 'POST',
        body: JSON.stringify({ text }),
      },
      token,
    );
  },
  askMatch(matchId: string, question: string) {
    return request<{
      answer: string;
      grounded: boolean;
      refused: boolean;
      source: string;
      asOfSeq: number;
    }>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    });
  },
  simulateBall(matchId: string, payload: Record<string, unknown>, token: string) {
    return request<{ ball?: BallEvent; scoreboard: Scoreboard }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token,
    );
  },
};
