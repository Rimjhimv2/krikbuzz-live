import { Bell, BellOff, Radio, RefreshCw, WifiOff, Zap } from 'lucide-react';
import type { WsStatus } from '../api/ws';
import type { MatchInfo, Scoreboard, User } from '../types';

interface ScoreboardHeaderProps {
  matches: MatchInfo[];
  selectedMatchId: string;
  onSelectMatch: (id: string) => void;
  scoreboard: Scoreboard | null;
  wsStatus: WsStatus;
  lastLatencyMs: number | null;
  isOfflineSnapshot: boolean;
  wicketAlertsEnabled: boolean;
  onToggleWicketAlerts: () => void;
  user: User | null;
  onOpenAuth: () => void;
  onLogout: () => void;
  lastBallFlash: 'four' | 'six' | 'wicket' | null;
}

function tokenStyle(tok: string): string {
  if (tok.startsWith('W')) return 'bg-rose-500/20 text-rose-300 border-rose-500/50 font-bold';
  if (tok === '6') return 'bg-amber-500/20 text-amber-300 border-amber-500/50 font-bold';
  if (tok === '4') return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50 font-bold';
  if (tok.includes('wd') || tok.includes('nb')) return 'bg-sky-500/20 text-sky-300 border-sky-500/40';
  return 'bg-slate-800/80 text-slate-300 border-slate-700/80';
}

export function ScoreboardHeader({
  matches,
  selectedMatchId,
  onSelectMatch,
  scoreboard,
  wsStatus,
  lastLatencyMs,
  isOfflineSnapshot,
  wicketAlertsEnabled,
  onToggleWicketAlerts,
  user,
  onOpenAuth,
  onLogout,
  lastBallFlash,
}: ScoreboardHeaderProps) {
  const flashRing =
    lastBallFlash === 'wicket'
      ? 'ring-2 ring-rose-500/80 bg-rose-950/20'
      : lastBallFlash === 'six'
        ? 'ring-2 ring-amber-400/80 bg-amber-950/15'
        : lastBallFlash === 'four'
          ? 'ring-2 ring-emerald-400/80 bg-emerald-950/15'
          : '';

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#070B14]/95 backdrop-blur-md">
      {/* Top Bar */}
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:px-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/40">
            <Zap className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold tracking-tight text-white sm:text-base">Krikbuzz Live</span>
              {wsStatus === 'live' && !isOfflineSnapshot ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-500/40">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  LIVE
                  {lastLatencyMs !== null ? ` · ${lastLatencyMs}ms` : ''}
                </span>
              ) : wsStatus === 'reconnecting' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300 ring-1 ring-amber-500/40">
                  <RefreshCw className="h-3 w-3 animate-spin" aria-hidden="true" />
                  Catching up
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-300 ring-1 ring-rose-500/40">
                  <WifiOff className="h-3 w-3" aria-hidden="true" />
                  Offline Cached
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {matches.length > 1 && (
            <label className="sr-only" htmlFor="match-switcher">
              Select match
            </label>
          )}
          {matches.length > 1 && (
            <select
              id="match-switcher"
              value={selectedMatchId}
              onChange={(e) => onSelectMatch(e.target.value)}
              className="max-w-[140px] rounded-lg border border-slate-700/80 bg-slate-900 px-2 py-1.5 text-xs font-medium text-slate-200 sm:max-w-none"
            >
              {matches.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.shortTitle} {m.autoSimulate ? '(Live)' : '(Manual)'}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={onToggleWicketAlerts}
            aria-label={wicketAlertsEnabled ? 'Disable wicket push alerts' : 'Enable wicket push alerts'}
            title={wicketAlertsEnabled ? 'Wicket Alerts On' : 'Enable Wicket Alerts'}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              wicketAlertsEnabled
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-700/80 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {wicketAlertsEnabled ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{wicketAlertsEnabled ? 'Alerts On' : 'Wicket Alerts'}</span>
          </button>

          {user ? (
            <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1">
              <span className="max-w-[90px] truncate text-xs font-medium text-slate-200">
                {user.name}
                {user.role === 'admin' && (
                  <span className="ml-1 rounded bg-amber-500/20 px-1 py-0.5 text-[10px] text-amber-300">ADMIN</span>
                )}
              </span>
              <button
                type="button"
                onClick={onLogout}
                className="text-[11px] font-medium text-slate-400 hover:text-white"
              >
                Sign out
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
            >
              Sign in
            </button>
          )}
        </div>
      </div>

      {/* Offline PWA Banner */}
      {isOfflineSnapshot && (
        <div
          role="status"
          className="border-t border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-center text-xs text-amber-200"
        >
          Offline mode active — displaying last cached PWA scorecard. Missed deliveries will replay automatically on reconnect.
        </div>
      )}

      {/* Live Match Scoreboard Strip */}
      <div className="mx-auto max-w-7xl px-3 pb-3 sm:px-6">
        {!scoreboard ? (
          <div className="h-24 animate-pulse rounded-2xl bg-slate-900/80 border border-slate-800" />
        ) : (
          <div
            aria-live="polite"
            className={`rounded-2xl border border-slate-800/90 bg-gradient-to-br from-[#0E1629] to-[#0A101E] p-3.5 transition-all duration-300 ${flashRing}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
              <div className="flex items-center gap-2">
                <Radio className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                <span className="font-semibold text-slate-200">{scoreboard.title}</span>
                <span className="hidden sm:inline">· {scoreboard.venue}</span>
              </div>
              <div className="flex items-center gap-2 tabular-nums">
                <span>Innings {scoreboard.currentInnings}/2</span>
                <span>·</span>
                <span>Cycle #{scoreboard.cycle}</span>
                <span>·</span>
                <span>Seq #{scoreboard.lastBallSeq}</span>
              </div>
            </div>

            <div className="mt-2.5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <div className="flex items-baseline gap-3">
                  <span className="rounded-md bg-blue-500/15 px-2 py-0.5 text-xs font-bold tracking-wider text-blue-300 ring-1 ring-blue-500/30">
                    {scoreboard.battingTeam}
                  </span>
                  <span className="text-3xl font-extrabold tracking-tight text-white tabular-nums sm:text-4xl">
                    {scoreboard.runs}/{scoreboard.wickets}
                  </span>
                  <span className="text-sm font-semibold text-slate-300 tabular-nums sm:text-base">
                    ({scoreboard.overs} / {scoreboard.maxOvers} ov)
                  </span>
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300 tabular-nums">
                  <span>
                    CRR <strong className="text-emerald-400">{scoreboard.runRate.toFixed(2)}</strong>
                  </span>
                  {scoreboard.target !== null && (
                    <span>
                      Target <strong className="text-white">{scoreboard.target}</strong>
                    </span>
                  )}
                  {scoreboard.requiredRuns !== null && scoreboard.status !== 'completed' && (
                    <span className="text-amber-300">
                      Need <strong>{scoreboard.requiredRuns}</strong> off <strong>{scoreboard.ballsRemaining}</strong> balls
                      {scoreboard.requiredRunRate !== null ? ` (RRR ${scoreboard.requiredRunRate.toFixed(2)})` : ''}
                    </span>
                  )}
                  {scoreboard.resultText && (
                    <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-semibold text-emerald-300">
                      {scoreboard.resultText}
                    </span>
                  )}
                </div>
              </div>

              {/* Active Crease Matchup */}
              <div className="flex flex-wrap gap-2 text-xs">
                {scoreboard.striker && (
                  <div className="rounded-xl border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 tabular-nums">
                    <span className="font-semibold text-emerald-400">* {scoreboard.striker.name}</span>{' '}
                    <span className="text-white font-bold">{scoreboard.striker.runs}</span>
                    <span className="text-slate-400">({scoreboard.striker.balls})</span>
                  </div>
                )}
                {scoreboard.nonStriker && (
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 tabular-nums">
                    <span className="font-medium text-slate-300">{scoreboard.nonStriker.name}</span>{' '}
                    <span className="text-white font-semibold">{scoreboard.nonStriker.runs}</span>
                    <span className="text-slate-400">({scoreboard.nonStriker.balls})</span>
                  </div>
                )}
                {scoreboard.currentBowler && (
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 tabular-nums">
                    <span className="font-medium text-sky-300">{scoreboard.currentBowler.name}</span>{' '}
                    <span className="text-white font-semibold">
                      {scoreboard.currentBowler.wickets}-{scoreboard.currentBowler.runs}
                    </span>{' '}
                    <span className="text-slate-400">({scoreboard.currentBowler.overs})</span>
                  </div>
                )}
              </div>
            </div>

            {/* Recent Balls Strip */}
            {scoreboard.recentTokens.length > 0 && (
              <div className="mt-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
                <span className="mr-1 shrink-0 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Recent
                </span>
                {scoreboard.recentTokens.map((tok, i) => (
                  <span
                    key={`${i}-${tok}`}
                    className={`inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md border px-1.5 text-[11px] tabular-nums ${tokenStyle(tok)}`}
                  >
                    {tok}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
