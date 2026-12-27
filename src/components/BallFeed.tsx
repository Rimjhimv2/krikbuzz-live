import { Sparkles } from 'lucide-react';
import type { BallEvent } from '../types';

interface BallFeedProps {
  balls: BallEvent[];
  loading: boolean;
}

function ballBadge(ball: BallEvent): { label: string; classes: string } {
  if (ball.isWicket) {
    return { label: 'W', classes: 'bg-rose-500 text-white shadow-sm shadow-rose-500/40' };
  }
  if (ball.runsOffBat === 6) {
    return { label: '6', classes: 'bg-amber-400 text-slate-950 font-extrabold shadow-sm shadow-amber-400/40' };
  }
  if (ball.runsOffBat === 4) {
    return { label: '4', classes: 'bg-emerald-500 text-slate-950 font-extrabold shadow-sm shadow-emerald-500/40' };
  }
  if (ball.extraType === 'wide') {
    return { label: `${ball.runs}wd`, classes: 'bg-sky-500/20 text-sky-300 border border-sky-500/40' };
  }
  if (ball.extraType === 'noball') {
    return { label: `${ball.runs}nb`, classes: 'bg-sky-500/20 text-sky-300 border border-sky-500/40' };
  }
  if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
    return {
      label: `${ball.runs}${ball.extraType === 'bye' ? 'b' : 'lb'}`,
      classes: 'bg-slate-700 text-slate-200',
    };
  }
  return { label: String(ball.runs), classes: 'bg-slate-800 text-slate-200 border border-slate-700' };
}

export function BallFeed({ balls, loading }: BallFeedProps) {
  if (loading && balls.length === 0) {
    return (
      <div className="space-y-2.5">
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className="h-16 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
        ))}
      </div>
    );
  }

  if (balls.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-8 text-center">
        <p className="text-sm font-medium text-slate-300">Waiting for the first delivery...</p>
        <p className="mt-1 text-xs text-slate-500">Live ball-by-ball updates stream here every 2.5 seconds.</p>
      </div>
    );
  }

  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  return (
    <div className="space-y-2" aria-label="Ball-by-ball commentary feed">
      {ordered.map((ball, idx) => {
        const badge = ballBadge(ball);
        return (
          <article
            key={`${ball.matchId}-${ball.seq}`}
            className={`rounded-xl border p-3 transition ${
              idx === 0
                ? 'border-emerald-500/40 bg-emerald-950/15'
                : 'border-slate-800/80 bg-[#0C1323]/80'
            }`}
          >
            <div className="flex items-start gap-3">
              <div className="flex flex-col items-center gap-1 pt-0.5">
                <span className="text-[11px] font-bold text-slate-400 tabular-nums">{ball.displayOver}</span>
                <span
                  className={`inline-flex h-7 min-w-7 items-center justify-center rounded-lg px-1.5 text-xs font-bold tabular-nums ${badge.classes}`}
                >
                  {badge.label}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                  <span className="font-semibold text-slate-200">
                    {ball.bowler} to {ball.batter}
                  </span>
                  <div className="flex items-center gap-2">
                    {ball.commentarySource === 'llm' && (
                      <span className="inline-flex items-center gap-1 rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-medium text-violet-300">
                        <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                        AI
                      </span>
                    )}
                    <span className="tabular-nums text-slate-500">seq #{ball.seq}</span>
                  </div>
                </div>
                <p className="mt-1 text-sm leading-snug text-slate-200">{ball.commentary}</p>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
