import { BarChart3, MessageSquare, Radio, Sparkles, Target } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  clearAuth,
  loadOfflineSnapshot,
  loadSavedAuth,
  saveAuth,
  saveOfflineSnapshot,
} from './api/client';
import { useMatchSocket } from './api/ws';
import { AdminSimPanel } from './components/AdminSimPanel';
import { AskMatchPanel } from './components/AskMatchPanel';
import { AuthModal } from './components/AuthModal';
import { BallFeed } from './components/BallFeed';
import { ChatPanel } from './components/ChatPanel';
import { InningsSummaryCard } from './components/InningsSummaryCard';
import { PredictionsPanel } from './components/PredictionsPanel';
import { ScoreboardHeader } from './components/ScoreboardHeader';
import { ScorecardTables } from './components/ScorecardTables';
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
} from './types';

type MobileTab = 'feed' | 'scorecard' | 'predict' | 'chat' | 'ask';

export function App() {
  const [matches, setMatches] = useState<MatchInfo[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>('demo');
  const [currentMatch, setCurrentMatch] = useState<MatchInfo | null>(null);
  const [scoreboard, setScoreboard] = useState<Scoreboard | null>(null);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [summaries, setSummaries] = useState<InningsSummary[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [myPredictions, setMyPredictions] = useState<PredictionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isOfflineSnapshot, setIsOfflineSnapshot] = useState(!navigator.onLine);
  const [mobileTab, setMobileTab] = useState<MobileTab>('feed');

  const savedAuth = loadSavedAuth();
  const [token, setToken] = useState<string | null>(savedAuth.token);
  const [user, setUser] = useState<User | null>(savedAuth.user);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [wicketAlertsEnabled, setWicketAlertsEnabled] = useState(false);
  const [lastBallFlash, setLastBallFlash] = useState<'four' | 'six' | 'wicket' | null>(null);
  const [wicketBanner, setWicketBanner] = useState<string | null>(null);

  const lastSeqRef = useRef<number>(0);
  const swRegRef = useRef<ServiceWorkerRegistration | null>(null);

  // Register PWA Service Worker
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js')
        .then((reg) => {
          swRegRef.current = reg;
        })
        .catch(() => {
          // ignore SW registration failure in unsupported envs
        });
    }
    if ('Notification' in window && Notification.permission === 'granted') {
      setWicketAlertsEnabled(localStorage.getItem('krikbuzz_wicket_alerts') === '1');
    }
  }, []);

  // Validate saved auth token on boot
  useEffect(() => {
    if (!token) return;
    api.me(token).then(
      (res) => setUser(res.user),
      () => {
        clearAuth();
        setToken(null);
        setUser(null);
      },
    );
  }, [token]);

  // Initial load & match switch (with offline PWA fallback)
  const loadInitialMatch = useCallback(async (matchId: string) => {
    setLoading(true);
    setLoadError(null);

    const cached = loadOfflineSnapshot(matchId);
    if (cached && !navigator.onLine) {
      setCurrentMatch(cached.match);
      setScoreboard(cached.scoreboard);
      setBalls(cached.balls);
      setSummaries(cached.summaries);
      lastSeqRef.current = cached.scoreboard.lastBallSeq || 0;
      setIsOfflineSnapshot(true);
      setLoading(false);
      return;
    }

    try {
      const [matchesRes, detailRes, lbRes] = await Promise.all([
        api.getMatches(),
        api.getMatchDetail(matchId),
        api.getLeaderboard(matchId),
      ]);
      setMatches(matchesRes.matches);
      setCurrentMatch(detailRes.match);
      setScoreboard(detailRes.scoreboard);
      setBalls(detailRes.balls);
      setSummaries(detailRes.summaries);
      setChatMessages(detailRes.chat);
      setLeaderboard(lbRes.leaderboard);
      lastSeqRef.current =
        detailRes.balls.length > 0
          ? detailRes.balls[detailRes.balls.length - 1].seq
          : detailRes.scoreboard.lastBallSeq;
      setIsOfflineSnapshot(false);

      saveOfflineSnapshot(matchId, {
        match: detailRes.match,
        scoreboard: detailRes.scoreboard,
        balls: detailRes.balls,
        summaries: detailRes.summaries,
        savedAt: new Date().toISOString(),
      });
    } catch {
      if (cached) {
        setCurrentMatch(cached.match);
        setScoreboard(cached.scoreboard);
        setBalls(cached.balls);
        setSummaries(cached.summaries);
        lastSeqRef.current = cached.scoreboard.lastBallSeq || 0;
        setIsOfflineSnapshot(true);
      } else {
        setLoadError('Could not load match data. Please retry.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    lastSeqRef.current = 0;
    void loadInitialMatch(selectedMatchId);
  }, [selectedMatchId, loadInitialMatch]);

  // Load user's predictions when authenticated
  useEffect(() => {
    if (!token) {
      setMyPredictions([]);
      return;
    }
    api.getMyPredictions(selectedMatchId, token).then(
      (res) => setMyPredictions(res.predictions),
      () => {},
    );
  }, [selectedMatchId, token, scoreboard?.cycle]);

  // Keep PWA offline snapshot synced with the latest live state
  useEffect(() => {
    if (!isOfflineSnapshot && currentMatch && scoreboard) {
      saveOfflineSnapshot(selectedMatchId, {
        match: currentMatch,
        scoreboard,
        balls: balls.slice(-80),
        summaries,
        savedAt: new Date().toISOString(),
      });
    }
  }, [isOfflineSnapshot, selectedMatchId, currentMatch, scoreboard, balls, summaries]);

  const notifyWicket = useCallback(
    (ball: BallEvent) => {
      const msg = `${ball.dismissedBatter || ball.batter} OUT (${ball.wicketType || 'caught'}) b ${ball.bowler} at ${ball.displayOver}`;
      setWicketBanner(msg);
      window.setTimeout(() => setWicketBanner(null), 5000);

      if (!wicketAlertsEnabled) return;
      if ('vibrate' in navigator) {
        navigator.vibrate([180, 80, 180]);
      }
      const title = `WICKET! ${ball.battingTeam} · ${ball.displayOver} ov`;
      if (swRegRef.current && 'showNotification' in swRegRef.current) {
        void swRegRef.current.showNotification(title, {
          body: msg,
          icon: '/icon.svg',
          tag: `wicket-${ball.seq}`,
        });
      } else if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(title, { body: msg, icon: '/icon.svg' });
      }
    },
    [wicketAlertsEnabled],
  );

  // Realtime WebSocket with auto-reconnect + `since=<seq>` replay
  const { status: wsStatus, lastLatencyMs } = useMatchSocket(selectedMatchId, lastSeqRef, {
    onSnapshot: (snap) => {
      setIsOfflineSnapshot(false);
      setCurrentMatch(snap.match);
      setScoreboard(snap.scoreboard);
      setBalls((prev) => {
        const merged = new Map<number, BallEvent>();
        for (const b of prev) if (b.cycle === snap.match.cycle) merged.set(b.seq, b);
        for (const b of snap.balls) merged.set(b.seq, b);
        return Array.from(merged.values()).sort((a, b) => a.seq - b.seq).slice(-120);
      });
      setChatMessages(snap.chat);
      setSummaries(snap.summaries);
      if (snap.balls.length > 0) {
        lastSeqRef.current = Math.max(lastSeqRef.current, snap.balls[snap.balls.length - 1].seq);
      }
      saveOfflineSnapshot(selectedMatchId, {
        match: snap.match,
        scoreboard: snap.scoreboard,
        balls: snap.balls,
        summaries: snap.summaries,
        savedAt: new Date().toISOString(),
      });
    },
    onBall: (ball, updatedScoreboard, replayed) => {
      setIsOfflineSnapshot(false);
      if (ball.seq > lastSeqRef.current) {
        lastSeqRef.current = ball.seq;
      }
      setBalls((prev) => {
        const filtered = prev.filter((b) => b.cycle === ball.cycle && b.seq !== ball.seq);
        return [...filtered, ball].sort((a, b) => a.seq - b.seq).slice(-120);
      });
      if (updatedScoreboard) {
        setScoreboard(updatedScoreboard);
      } else {
        // Refresh full scoreboard if replayed intermediate ball didn't carry it
        void api.getMatchDetail(selectedMatchId).then((d) => setScoreboard(d.scoreboard));
      }

      if (!replayed) {
        if (ball.isWicket) {
          setLastBallFlash('wicket');
          notifyWicket(ball);
          window.setTimeout(() => setLastBallFlash(null), 1800);
        } else if (ball.runsOffBat === 6) {
          setLastBallFlash('six');
          window.setTimeout(() => setLastBallFlash(null), 1500);
        } else if (ball.runsOffBat === 4) {
          setLastBallFlash('four');
          window.setTimeout(() => setLastBallFlash(null), 1200);
        }
      }
    },
    onCommentary: (seq, commentary, source) => {
      setBalls((prev) =>
        prev.map((b) => (b.seq === seq ? { ...b, commentary, commentarySource: source } : b)),
      );
    },
    onChat: (message) => {
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        return [...prev.slice(-79), message];
      });
    },
    onLeaderboard: (nextBoard) => {
      setLeaderboard(nextBoard);
      if (token) {
        void api.getMyPredictions(selectedMatchId, token).then((r) => setMyPredictions(r.predictions));
      }
    },
    onInningsSummary: (summary) => {
      setSummaries((prev) => {
        const withoutDup = prev.filter((s) => !(s.cycle === summary.cycle && s.innings === summary.innings));
        return [...withoutDup, summary].sort((a, b) => a.innings - b.innings);
      });
    },
    onMatchReset: (match, freshScoreboard) => {
      setCurrentMatch(match);
      setScoreboard(freshScoreboard);
      setBalls([]);
      setSummaries([]);
      setMyPredictions([]);
    },
  });

  const handleToggleWicketAlerts = async () => {
    if (wicketAlertsEnabled) {
      setWicketAlertsEnabled(false);
      localStorage.setItem('krikbuzz_wicket_alerts', '0');
      return;
    }
    if (!('Notification' in window)) {
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      setWicketAlertsEnabled(true);
      localStorage.setItem('krikbuzz_wicket_alerts', '1');
    }
  };

  const handleSubmitPrediction = async (innings: 1 | 2, over: number, bucket: PredictionBucket) => {
    if (!token) return;
    const res = await api.submitPrediction(selectedMatchId, innings, over, bucket, token);
    setMyPredictions((prev) => [res.prediction, ...prev]);
  };

  const handleSendChat = async (text: string) => {
    if (!token) return;
    const res = await api.sendChat(selectedMatchId, text, token);
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === res.message.id)) return prev;
      return [...prev, res.message];
    });
  };

  const handleAsk = async (question: string) => {
    return api.askMatch(selectedMatchId, question);
  };

  return (
    <div className="min-h-screen bg-[#070B14] pb-20 lg:pb-8">
      <ScoreboardHeader
        matches={matches}
        selectedMatchId={selectedMatchId}
        onSelectMatch={(id) => setSelectedMatchId(id)}
        scoreboard={scoreboard}
        wsStatus={wsStatus}
        lastLatencyMs={lastLatencyMs}
        isOfflineSnapshot={isOfflineSnapshot}
        wicketAlertsEnabled={wicketAlertsEnabled}
        onToggleWicketAlerts={() => void handleToggleWicketAlerts()}
        user={user}
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={() => {
          clearAuth();
          setToken(null);
          setUser(null);
        }}
        lastBallFlash={lastBallFlash}
      />

      {wicketBanner && (
        <div
          role="alert"
          className="mx-auto mt-2 max-w-7xl px-3 sm:px-6"
        >
          <div className="rounded-xl border border-rose-500/60 bg-rose-500/20 px-4 py-2 text-xs font-bold text-rose-100 shadow-lg">
            WICKET ALERT: {wicketBanner}
          </div>
        </div>
      )}

      <main className="mx-auto max-w-7xl px-3 pt-4 sm:px-6">
        {loadError && (
          <div role="alert" className="mb-4 flex items-center justify-between rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void loadInitialMatch(selectedMatchId)}
              className="rounded-lg bg-rose-500 px-3 py-1 font-semibold text-white"
            >
              Retry
            </button>
          </div>
        )}

        {user?.role === 'admin' && token && (
          <div className="mb-4">
            <AdminSimPanel matchId={selectedMatchId} token={token} />
          </div>
        )}

        {/* Desktop 3-Column Bento / Mobile Tabbed View */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left / Main Feed + Scorecard */}
          <div className={`space-y-4 lg:col-span-5 ${mobileTab === 'feed' || mobileTab === 'scorecard' ? 'block' : 'hidden lg:block'}`}>
            <div className={mobileTab === 'scorecard' ? 'hidden lg:block space-y-4' : 'space-y-4'}>
              <InningsSummaryCard summaries={summaries} />
              <div className="flex items-center justify-between">
                <h1 className="text-sm font-bold text-white">Live Ball-by-Ball Commentary</h1>
                <span className="text-[11px] text-slate-400">Latest on top</span>
              </div>
              <BallFeed balls={balls} loading={loading} />
            </div>

            <div className={mobileTab === 'scorecard' ? 'block' : 'hidden'}>
              <ScorecardTables scoreboard={scoreboard} />
            </div>
          </div>

          {/* Center Column: Full Scorecard (desktop) & Predictions + Leaderboard */}
          <div className={`space-y-4 lg:col-span-4 ${mobileTab === 'predict' ? 'block' : 'hidden lg:block'}`}>
            <PredictionsPanel
              scoreboard={scoreboard}
              user={user}
              myPredictions={myPredictions}
              leaderboard={leaderboard}
              onSubmitPrediction={handleSubmitPrediction}
              onOpenAuth={() => setAuthModalOpen(true)}
            />
            <div className="hidden lg:block">
              <ScorecardTables scoreboard={scoreboard} />
            </div>
          </div>

          {/* Right Column: Fan Chat & Ask the Match */}
          <div className={`space-y-4 lg:col-span-3 ${mobileTab === 'chat' || mobileTab === 'ask' ? 'block' : 'hidden lg:block'}`}>
            <div className={mobileTab === 'ask' ? 'hidden lg:block' : 'block'}>
              <ChatPanel
                messages={chatMessages}
                user={user}
                onSendMessage={handleSendChat}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            </div>
            <div className={mobileTab === 'chat' ? 'hidden lg:block' : 'block'}>
              <AskMatchPanel onAsk={handleAsk} />
            </div>
          </div>
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Match sections"
        role="tablist"
        className="fixed bottom-0 inset-x-0 z-40 grid grid-cols-5 border-t border-slate-800 bg-[#070B14]/95 px-1 py-1.5 backdrop-blur-md lg:hidden"
      >
        {[
          { id: 'feed' as const, label: 'Live', icon: Radio },
          { id: 'scorecard' as const, label: 'Card', icon: BarChart3 },
          { id: 'predict' as const, label: 'Predict', icon: Target },
          { id: 'chat' as const, label: 'Chat', icon: MessageSquare },
          { id: 'ask' as const, label: 'Ask AI', icon: Sparkles },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = mobileTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setMobileTab(tab.id)}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-semibold transition ${
                active ? 'text-emerald-400 bg-emerald-500/10' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthSuccess={(newToken, newUser) => {
          saveAuth(newToken, newUser);
          setToken(newToken);
          setUser(newUser);
        }}
      />
    </div>
  );
}
