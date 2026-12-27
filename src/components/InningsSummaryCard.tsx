import { Sparkles } from 'lucide-react';
import type { InningsSummary } from '../types';

interface InningsSummaryCardProps {
  summaries: InningsSummary[];
}

export function InningsSummaryCard({ summaries }: InningsSummaryCardProps) {
  if (summaries.length === 0) return null;

  return (
    <div className="space-y-3">
      {summaries.map((s) => (
        <section
          key={s.id}
          className="rounded-2xl border border-violet-500/35 bg-gradient-to-br from-violet-950/30 to-[#0C1323] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-violet-300" aria-hidden="true" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-violet-200">
                Innings {s.innings} AI Summary · {s.battingTeam} {s.scoreText}
              </h3>
            </div>
            <span className="rounded-full bg-violet-500/20 px-2 py-0.5 text-[10px] font-medium text-violet-300">
              {s.source === 'llm' ? 'AI Generated' : 'Grounded Recap'}
            </span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-200">{s.summary}</p>
          <ul className="mt-2.5 space-y-1.5">
            {s.highlights.map((h, i) => (
              <li key={i} className="flex items-start gap-2 text-xs text-slate-300">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-violet-400" />
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
