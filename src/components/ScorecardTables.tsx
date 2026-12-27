import type { Scoreboard } from '../types';

interface ScorecardTablesProps {
  scoreboard: Scoreboard | null;
}

export function ScorecardTables({ scoreboard }: ScorecardTablesProps) {
  if (!scoreboard) return null;

  const activeInnings = scoreboard.innings[scoreboard.innings.length - 1];
  if (!activeInnings) return null;

  return (
    <div className="space-y-4">
      {scoreboard.innings.map((inn) => (
        <section
          key={inn.inningsNumber}
          className="rounded-2xl border border-slate-800/90 bg-[#0C1323] overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/70 px-4 py-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Innings {inn.inningsNumber} · {inn.battingTeam} Batting
            </h3>
            <span className="text-xs font-bold text-emerald-400 tabular-nums">
              {inn.runs}/{inn.wickets} ({inn.overs} ov) · RR {inn.runRate}
            </span>
          </div>

          {/* Batting Card */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-slate-800/80 text-[11px] text-slate-400">
                  <th className="px-4 py-2 font-medium">Batter</th>
                  <th className="px-2 py-2 font-medium text-right">R</th>
                  <th className="px-2 py-2 font-medium text-right">B</th>
                  <th className="px-2 py-2 font-medium text-right">4s</th>
                  <th className="px-2 py-2 font-medium text-right">6s</th>
                  <th className="px-4 py-2 font-medium text-right">SR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {inn.battingCard.map((b) => (
                  <tr key={b.name} className="hover:bg-slate-900/40">
                    <td className="px-4 py-2">
                      <div className="font-semibold text-slate-100">{b.name}</div>
                      <div className="text-[10px] text-slate-400">{b.isOut ? b.dismissal : 'not out'}</div>
                    </td>
                    <td className="px-2 py-2 text-right font-bold text-white">{b.runs}</td>
                    <td className="px-2 py-2 text-right text-slate-300">{b.balls}</td>
                    <td className="px-2 py-2 text-right text-slate-300">{b.fours}</td>
                    <td className="px-2 py-2 text-right text-slate-300">{b.sixes}</td>
                    <td className="px-4 py-2 text-right text-slate-300">{b.strikeRate.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="border-t border-slate-800/80 bg-slate-900/40 px-4 py-2 text-[11px] text-slate-400 tabular-nums">
            Extras: <strong className="text-slate-200">{inn.extras.total}</strong> (w {inn.extras.wides}, nb{' '}
            {inn.extras.noballs}, b {inn.extras.byes}, lb {inn.extras.legbyes})
          </div>

          {/* Bowling Card */}
          {inn.bowlingCard.length > 0 && (
            <div className="overflow-x-auto border-t border-slate-800">
              <table className="w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-slate-800/80 bg-slate-900/30 text-[11px] text-slate-400">
                    <th className="px-4 py-2 font-medium">Bowler</th>
                    <th className="px-2 py-2 font-medium text-right">O</th>
                    <th className="px-2 py-2 font-medium text-right">M</th>
                    <th className="px-2 py-2 font-medium text-right">R</th>
                    <th className="px-2 py-2 font-medium text-right">W</th>
                    <th className="px-4 py-2 font-medium text-right">Econ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {inn.bowlingCard.map((bw) => (
                    <tr key={bw.name} className="hover:bg-slate-900/40">
                      <td className="px-4 py-2 font-medium text-slate-200">{bw.name}</td>
                      <td className="px-2 py-2 text-right text-slate-300">{bw.overs}</td>
                      <td className="px-2 py-2 text-right text-slate-300">{bw.maidens}</td>
                      <td className="px-2 py-2 text-right text-slate-300">{bw.runs}</td>
                      <td className="px-2 py-2 text-right font-bold text-emerald-400">{bw.wickets}</td>
                      <td className="px-4 py-2 text-right text-slate-300">{bw.economy.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
