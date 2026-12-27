import crypto from 'node:crypto';
import type { InningsState, InningsSummaryRecord, MatchRecord } from '../db/types.js';
import type { LlmClient } from './llmClient.js';
import { verifyAnswerNumbers } from './askMatch.js';

function buildDeterministicSummary(match: MatchRecord, inn: InningsState): { summary: string; highlights: string[] } {
  const topBat = [...inn.battingCard].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const topBowl = [...inn.bowlingCard].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const bestOver = [...inn.overSummaries].sort((a, b) => b.runs - a.runs)[0];

  const h1 = topBat
    ? `${topBat.name} top-scored for ${inn.battingTeam} with ${topBat.runs} off ${topBat.balls} balls (${topBat.fours} fours, ${topBat.sixes} sixes).`
    : `${inn.battingTeam} posted ${inn.runs}/${inn.wickets} in ${inn.overs} overs.`;

  const h2 = topBowl
    ? `${topBowl.name} led ${inn.bowlingTeam}'s attack with ${topBowl.wickets}/${topBowl.runs} in ${topBowl.overs} overs (econ ${topBowl.economy}).`
    : `${inn.bowlingTeam} conceded ${inn.extras.total} extras in the innings.`;

  const h3 = bestOver
    ? `Biggest momentum shift came in Over ${bestOver.over}, yielding ${bestOver.runs} runs (${bestOver.wickets} wicket${bestOver.wickets === 1 ? '' : 's'}).`
    : `Final run rate finished at ${inn.runRate} runs per over.`;

  const summary = `${inn.battingTeam} finished Innings ${inn.inningsNumber} on ${inn.runs}/${inn.wickets} in ${inn.overs} overs at a run rate of ${inn.runRate} in ${match.shortTitle}.`;
  return { summary, highlights: [h1, h2, h3] };
}

export async function generateInningsSummary(
  match: MatchRecord,
  inn: InningsState,
  llm: LlmClient,
): Promise<InningsSummaryRecord> {
  const fallback = buildDeterministicSummary(match, inn);
  let summary = fallback.summary;
  let highlights = fallback.highlights;
  let source: 'llm' | 'fallback' = 'fallback';

  if (llm.isEnabled()) {
    const allowedNums = new Set<string>(['0', '1', '2', '3', '4', '6', String(inn.inningsNumber), String(inn.runs), String(inn.wickets), String(inn.runRate), String(inn.extras.total)]);
    for (const p of inn.overs.split('.')) allowedNums.add(p);
    for (const b of inn.battingCard) {
      allowedNums.add(String(b.runs));
      allowedNums.add(String(b.balls));
      allowedNums.add(String(b.fours));
      allowedNums.add(String(b.sixes));
      allowedNums.add(String(b.strikeRate));
    }
    for (const bw of inn.bowlingCard) {
      allowedNums.add(String(bw.runs));
      allowedNums.add(String(bw.wickets));
      allowedNums.add(String(bw.economy));
      for (const p of bw.overs.split('.')) allowedNums.add(p);
    }
    for (const ov of inn.overSummaries) {
      allowedNums.add(String(ov.over));
      allowedNums.add(String(ov.runs));
      allowedNums.add(String(ov.wickets));
    }

    const raw = await llm.complete({
      systemPrompt:
        'Summarize this completed cricket innings using ONLY the provided JSON. Return strictly JSON: {"summary": string, "highlights": [string, string, string]} with exactly 3 concise bullet highlights. Never invent numbers.',
      userPrompt: JSON.stringify({
        match: match.shortTitle,
        innings: inn.inningsNumber,
        battingTeam: inn.battingTeam,
        bowlingTeam: inn.bowlingTeam,
        score: `${inn.runs}/${inn.wickets}`,
        overs: inn.overs,
        runRate: inn.runRate,
        battingCard: inn.battingCard.slice(0, 6),
        bowlingCard: inn.bowlingCard.slice(0, 5),
        overSummaries: inn.overSummaries,
      }),
      timeoutMs: 4000,
      maxTokens: 260,
      temperature: 0.2,
      jsonMode: true,
    });

    if (raw) {
      try {
        const parsed = JSON.parse(raw) as { summary?: string; highlights?: string[] };
        if (
          parsed.summary &&
          Array.isArray(parsed.highlights) &&
          parsed.highlights.length === 3 &&
          verifyAnswerNumbers(`${parsed.summary} ${parsed.highlights.join(' ')}`, allowedNums)
        ) {
          summary = parsed.summary.trim();
          highlights = parsed.highlights.map((h) => String(h).trim());
          source = 'llm';
        }
      } catch {
        // Use grounded fallback
      }
    }
  }

  return {
    id: `sum_${crypto.randomUUID()}`,
    matchId: match.id,
    cycle: match.cycle,
    innings: inn.inningsNumber,
    battingTeam: inn.battingTeam,
    scoreText: `${inn.runs}/${inn.wickets} (${inn.overs} ov)`,
    summary,
    highlights,
    source,
    createdAt: new Date().toISOString(),
  };
}
