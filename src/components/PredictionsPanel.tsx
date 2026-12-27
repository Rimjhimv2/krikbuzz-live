import { CheckCircle2, Lock, Target, Trophy } from 'lucide-react';
import { useState } from 'react';
import { ApiError } from '../api/client';
import type { LeaderboardEntry, PredictionBucket, PredictionRecord, Scoreboard, User } from '../types';

interface PredictionsPanelProps {
  scoreboard: Scoreboard | null;
  user: User | null;
  myPredictions: PredictionRecord[];
  leaderboard: LeaderboardEntry[];
  onSubmitPrediction: (innings: 1 | 2, over: number, bucket: PredictionBucket) => Promise<void>;
  onOpenAuth: () => void;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; sub: string }> = [
  { value: '0-5', label: '0–5 runs', sub: 'Tight over' },
  { value: '6-10', label: '6–10 runs', sub: 'Balanced' },
  { value: '11+', label: '11+ runs', sub: 'Big over' },
];

export function PredictionsPanel({
  scoreboard,
  user,
  myPredictions,
  leaderboard,
  onSubmitPrediction,
  onOpenAuth,
}: PredictionsPanelProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const targetInnings = scoreboard?.predictableInnings ?? 1;
  const targetOver = scoreboard?.predictableOver ?? null;

  const existingForNextOver =
    targetOver !== null
      ? myPredictions.find((p) => p.innings === targetInnings && p.over === targetOver)
      : undefined;

  const handlePredict = async (bucket: PredictionBucket) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    if (targetOver === null || existingForNextOver) return;
    setError(null);
    setSubmitting(true);
    try {
      await onSubmitPrediction(targetInnings, targetOver, bucket);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Could not submit prediction');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Over Prediction Card */}
      <section className="rounded-2xl border border-slate-800 bg-[#0C1323] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-amber-400" aria-hidden="true" />
            <h2 className="text-sm font-bold text-white">Predict Next Over</h2>
          </div>
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
            +10 exact · +3 close
          </span>
        </div>

        {targetOver === null ? (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs text-slate-400">
            <Lock className="h-4 w-4 shrink-0 text-slate-500" />
            <span>All overs for this innings/match are underway or completed. Next cycle opens soon.</span>
          </div>
        ) : (
          <div className="mt-3">
            <p className="text-xs text-slate-300">
              Innings <strong className="text-white">{targetInnings}</strong> · Over{' '}
              <strong className="text-emerald-400">{targetOver}</strong> (locks automatically on ball {targetOver - 1}.1)
            </p>

            {existingForNextOver ? (
              <div className="mt-3 flex items-center justify-between rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs">
                <div className="flex items-center gap-2 text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  <span>
                    Locked your pick: <strong className="text-white">{existingForNextOver.bucket}</strong> runs
                  </span>
                </div>
                <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-300">
                  {existingForNextOver.status}
                </span>
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-3 gap-2">
                {BUCKETS.map((b) => (
                  <button
                    key={b.value}
                    type="button"
                    disabled={submitting}
                    onClick={() => handlePredict(b.value)}
                    className="flex flex-col items-center rounded-xl border border-slate-700/80 bg-slate-900/90 px-2 py-3 text-center transition hover:border-emerald-500/60 hover:bg-emerald-500/10 active:scale-[0.98] disabled:opacity-50"
                  >
                    <span className="text-sm font-bold text-white tabular-nums">{b.label}</span>
                    <span className="mt-0.5 text-[10px] text-slate-400">{b.sub}</span>
                  </button>
                ))}
              </div>
            )}

            {!user && (
              <p className="mt-2 text-[11px] text-slate-400">
                <button type="button" onClick={onOpenAuth} className="font-semibold text-emerald-400 underline">
                  Sign in
                </button>{' '}
                to lock predictions and climb the live leaderboard.
              </p>
            )}

            {error && (
              <div role="alert" className="mt-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {error}
              </div>
            )}
          </div>
        )}

        {/* Recent user predictions */}
        {myPredictions.length > 0 && (
          <div className="mt-4 border-t border-slate-800/80 pt-3">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Your Picks</h3>
            <div className="mt-2 space-y-1.5">
              {myPredictions.slice(0, 5).map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-lg bg-slate-900/60 px-2.5 py-1.5 text-xs tabular-nums"
                >
                  <span className="text-slate-300">
                    Inn {p.innings} · Ov {p.over}: <strong className="text-white">{p.bucket}</strong>
                  </span>
                  {p.status === 'pending' ? (
                    <span className="text-[11px] text-amber-300">Pending</span>
                  ) : (
                    <span
                      className={`font-bold ${
                        p.points === 10
                          ? 'text-emerald-400'
                          : p.points === 3
                            ? 'text-sky-300'
                            : 'text-slate-500'
                      }`}
                    >
                      {p.actualRuns} runs ({p.actualBucket}) · +{p.points} pts
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Live Leaderboard */}
      <section className="rounded-2xl border border-slate-800 bg-[#0C1323] p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
            <h2 className="text-sm font-bold text-white">Live Leaderboard</h2>
          </div>
          <span className="text-[11px] text-slate-400">Top predictors</span>
        </div>

        {leaderboard.length === 0 ? (
          <p className="mt-3 text-xs text-slate-400">No predictions scored yet — make the first pick above!</p>
        ) : (
          <div className="mt-3 divide-y divide-slate-800/70">
            {leaderboard.slice(0, 10).map((entry) => (
              <div key={entry.userId} className="flex items-center justify-between py-2 text-xs tabular-nums">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold ${
                      entry.rank === 1
                        ? 'bg-amber-400/20 text-amber-300'
                        : entry.rank === 2
                          ? 'bg-slate-300/20 text-slate-200'
                          : entry.rank === 3
                            ? 'bg-orange-500/20 text-orange-300'
                            : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {entry.rank}
                  </span>
                  <div>
                    <p className="font-semibold text-slate-100">{entry.name}</p>
                    <p className="text-[10px] text-slate-500">
                      {entry.exactHits} exact · {entry.closeHits} close · {entry.totalPredictions} picks
                    </p>
                  </div>
                </div>
                <span className="font-bold text-emerald-400">{entry.points} pts</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
