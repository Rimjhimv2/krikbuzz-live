import { Play, RotateCcw, Shield } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api/client';

interface AdminSimPanelProps {
  matchId: string;
  token: string;
}

export function AdminSimPanel({ matchId, token }: AdminSimPanelProps) {
  const [busy, setBusy] = useState(false);

  const trigger = async (payload: Record<string, unknown>) => {
    setBusy(true);
    try {
      await api.simulateBall(matchId, payload, token);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-amber-500/35 bg-amber-950/15 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
          <Shield className="h-3.5 w-3.5" aria-hidden="true" />
          Admin Ball Controls ({matchId})
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { label: '+1 Ball', payload: {} },
            { label: 'FOUR', payload: { runsOffBat: 4 } },
            { label: 'SIX', payload: { runsOffBat: 6 } },
            { label: 'WICKET', payload: { isWicket: true, wicketType: 'bowled' } },
            { label: 'Wide', payload: { extraType: 'wide', extraRuns: 1 } },
            { label: '+1 Over', payload: { count: 6 } },
          ].map((btn) => (
            <button
              key={btn.label}
              type="button"
              disabled={busy}
              onClick={() => void trigger(btn.payload)}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
            >
              <Play className="h-2.5 w-2.5" />
              {btn.label}
            </button>
          ))}
          <button
            type="button"
            disabled={busy}
            onClick={() => void trigger({ action: 'reset' })}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
          >
            <RotateCcw className="h-2.5 w-2.5" />
            New Cycle
          </button>
        </div>
      </div>
    </section>
  );
}
