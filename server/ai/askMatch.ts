import type { BallRecord, BatterStats, BowlerStats, MatchRecord, Scoreboard } from '../db/types.js';
import type { LlmClient } from './llmClient.js';

export interface AskMatchResult {
  answer: string;
  grounded: boolean;
  refused: boolean;
  source: 'llm_verified' | 'deterministic_facts' | 'refusal';
}

const OUT_OF_SCOPE_PATTERNS = [
  /\b(weather|rain|temperature|humidity|forecast|wind)\b/i,
  /\b(ticket|tickets|price|attendance|crowd|capacity)\b/i,
  /\b(umpire|referee|commentator|coach|captain's wife|girlfriend|net worth|salary|auction|age|height|birth|born)\b/i,
  /\b(career|odi|test\s+match|world\s+cup\s+history|ipl\s+history|all[- ]time|head\s+to\s+head|ranking|icc\s+ranking)\b/i,
  /\b(who\s+will\s+win|predict\s+the\s+winner|betting|odds|toss|elected\s+to\s+bat|elected\s+to\s+bowl|pitch\s+report)\b/i,
  /\b(bitcoin|stock|president|prime\s+minister|recipe|capital\s+of|python|javascript)\b/i,
];

function collectAllowedNumbers(scoreboard: Scoreboard, balls: BallRecord[]): Set<string> {
  const nums = new Set<string>(['0', '1', '2', '3', '4', '5', '6', '10']);
  const addNum = (n: number | null | undefined) => {
    if (n === null || n === undefined || Number.isNaN(n)) return;
    nums.add(String(n));
    nums.add(String(Math.floor(n)));
    nums.add(n.toFixed(1));
    nums.add(n.toFixed(2));
  };

  addNum(scoreboard.runs);
  addNum(scoreboard.wickets);
  addNum(scoreboard.legalBalls);
  addNum(scoreboard.runRate);
  addNum(scoreboard.target);
  addNum(scoreboard.requiredRuns);
  addNum(scoreboard.ballsRemaining);
  addNum(scoreboard.requiredRunRate);
  addNum(scoreboard.maxOvers);
  addNum(scoreboard.currentInnings);
  addNum(scoreboard.currentOver);
  for (const part of scoreboard.overs.split('.')) nums.add(part);

  for (const inn of scoreboard.innings) {
    addNum(inn.runs);
    addNum(inn.wickets);
    addNum(inn.legalBalls);
    addNum(inn.runRate);
    addNum(inn.extras.total);
    addNum(inn.extras.wides);
    addNum(inn.extras.noballs);
    addNum(inn.extras.byes);
    addNum(inn.extras.legbyes);
    for (const part of inn.overs.split('.')) nums.add(part);

    for (const b of inn.battingCard) {
      addNum(b.runs);
      addNum(b.balls);
      addNum(b.fours);
      addNum(b.sixes);
      addNum(b.strikeRate);
    }
    for (const bw of inn.bowlingCard) {
      addNum(bw.runs);
      addNum(bw.wickets);
      addNum(bw.maidens);
      addNum(bw.legalBalls);
      addNum(bw.economy);
      for (const part of bw.overs.split('.')) nums.add(part);
    }
    for (const f of inn.fallOfWickets) {
      addNum(f.wicketNumber);
      addNum(f.score);
      for (const part of f.over.split('.')) nums.add(part);
    }
    for (const ov of inn.overSummaries) {
      addNum(ov.over);
      addNum(ov.runs);
      addNum(ov.wickets);
      addNum(ov.legalBalls);
    }
  }

  for (const ball of balls) {
    addNum(ball.seq);
    addNum(ball.runs);
    addNum(ball.runsOffBat);
    addNum(ball.extraRuns);
    addNum(ball.over);
    addNum(ball.ballInOver);
  }
  return nums;
}

export function verifyAnswerNumbers(answer: string, allowedNumbers: Set<string>): boolean {
  const matches = answer.match(/\b\d+(?:\.\d+)?\b/g) || [];
  for (const token of matches) {
    if (!allowedNumbers.has(token)) {
      return false;
    }
  }
  return true;
}

function getAllBatters(scoreboard: Scoreboard): Array<BatterStats & { team: string; innings: number }> {
  const list: Array<BatterStats & { team: string; innings: number }> = [];
  for (const inn of scoreboard.innings) {
    for (const b of inn.battingCard) {
      if (b.balls > 0 || b.runs > 0 || b.isOut) {
        list.push({ ...b, team: inn.battingTeam, innings: inn.inningsNumber });
      }
    }
  }
  return list;
}

function getAllBowlers(scoreboard: Scoreboard): Array<BowlerStats & { team: string; innings: number }> {
  const list: Array<BowlerStats & { team: string; innings: number }> = [];
  for (const inn of scoreboard.innings) {
    for (const bw of inn.bowlingCard) {
      if (bw.legalBalls > 0 || bw.runs > 0) {
        list.push({ ...bw, team: inn.bowlingTeam, innings: inn.inningsNumber });
      }
    }
  }
  return list;
}

function buildFactSheet(match: MatchRecord, scoreboard: Scoreboard, balls: BallRecord[]) {
  const allBatters = getAllBatters(scoreboard);
  const allBowlers = getAllBowlers(scoreboard);
  const sortedBatters = [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const sortedBowlers = [...allBowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
  const lastBall = balls.length > 0 ? balls[balls.length - 1] : null;

  return {
    matchTitle: match.title,
    venue: match.venue,
    format: match.format,
    maxOvers: match.maxOvers,
    status: scoreboard.status,
    resultText: scoreboard.resultText,
    currentScore: {
      innings: scoreboard.currentInnings,
      battingTeam: scoreboard.battingTeam,
      bowlingTeam: scoreboard.bowlingTeam,
      runs: scoreboard.runs,
      wickets: scoreboard.wickets,
      overs: scoreboard.overs,
      runRate: scoreboard.runRate,
      target: scoreboard.target,
      requiredRuns: scoreboard.requiredRuns,
      ballsRemaining: scoreboard.ballsRemaining,
      requiredRunRate: scoreboard.requiredRunRate,
    },
    topScorer: sortedBatters[0] ?? null,
    topBowler: sortedBowlers[0] ?? null,
    innings: scoreboard.innings.map((inn) => ({
      innings: inn.inningsNumber,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      runs: inn.runs,
      wickets: inn.wickets,
      overs: inn.overs,
      runRate: inn.runRate,
      extras: inn.extras,
      battingCard: inn.battingCard,
      bowlingCard: inn.bowlingCard,
      fallOfWickets: inn.fallOfWickets,
      overSummaries: inn.overSummaries,
    })),
    lastBall: lastBall
      ? {
          seq: lastBall.seq,
          over: lastBall.displayOver,
          batter: lastBall.batter,
          bowler: lastBall.bowler,
          runs: lastBall.runs,
          isWicket: lastBall.isWicket,
          wicketType: lastBall.wicketType,
          commentary: lastBall.commentary,
        }
      : null,
  };
}

export function answerDeterministically(
  question: string,
  match: MatchRecord,
  scoreboard: Scoreboard,
  balls: BallRecord[],
): AskMatchResult {
  const q = question.trim().toLowerCase();

  for (const pat of OUT_OF_SCOPE_PATTERNS) {
    if (pat.test(q)) {
      return {
        answer:
          'I can only answer questions using the recorded ball-by-ball match data for this match. I do not have data on weather, external player info, pitch reports, or future predictions.',
        grounded: true,
        refused: true,
        source: 'refusal',
      };
    }
  }

  if (balls.length === 0) {
    return {
      answer: `No balls have been bowled yet in ${match.title}. The current score is 0/0 (0.0 overs).`,
      grounded: true,
      refused: false,
      source: 'deterministic_facts',
    };
  }

  const allBatters = getAllBatters(scoreboard);
  const allBowlers = getAllBowlers(scoreboard);

  // Check if user asks about a specific player in the match
  for (const batter of allBatters) {
    const surname = batter.name.split(' ').pop()?.toLowerCase() || '';
    if (surname.length >= 3 && q.includes(surname) && !q.includes('top scorer') && !q.includes('most runs')) {
      return {
        answer: `${batter.name} (${batter.team}, Innings ${batter.innings}) has scored ${batter.runs} runs off ${batter.balls} balls (${batter.fours} fours, ${batter.sixes} sixes, SR ${batter.strikeRate})${batter.isOut ? ` — ${batter.dismissal}` : ' (not out)'}.`,
        grounded: true,
        refused: false,
        source: 'deterministic_facts',
      };
    }
  }

  for (const bowler of allBowlers) {
    const surname = bowler.name.split(' ').pop()?.toLowerCase() || '';
    if (surname.length >= 3 && q.includes(surname)) {
      return {
        answer: `${bowler.name} (${bowler.team}, Innings ${bowler.innings}) has figures of ${bowler.wickets}/${bowler.runs} in ${bowler.overs} overs (economy ${bowler.economy}).`,
        grounded: true,
        refused: false,
        source: 'deterministic_facts',
      };
    }
  }

  if (/(top\s+scorer|highest\s+scorer|most\s+runs|leading\s+run|best\s+bat)/.test(q)) {
    if (allBatters.length === 0) {
      return {
        answer: 'No batting runs have been recorded yet in this match.',
        grounded: true,
        refused: false,
        source: 'deterministic_facts',
      };
    }
    const maxRuns = Math.max(...allBatters.map((b) => b.runs));
    const leaders = allBatters.filter((b) => b.runs === maxRuns);
    const desc = leaders
      .map((b) => `${b.name} (${b.team}) with ${b.runs} runs off ${b.balls} balls (${b.fours}x4, ${b.sixes}x6)`)
      .join(' and ');
    return {
      answer: `The top scorer in the match is ${desc}.`,
      grounded: true,
      refused: false,
      source: 'deterministic_facts',
    };
  }

  if (/(top\s+bowler|most\s+wickets|highest\s+wicket|leading\s+wicket|best\s+bowl)/.test(q)) {
    const sorted = [...allBowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
    const top = sorted[0];
    if (!top || top.wickets === 0) {
      return {
        answer: 'No bowler has taken a wicket yet in this match.',
        grounded: true,
        refused: false,
        source: 'deterministic_facts',
      };
    }
    return {
      answer: `The leading wicket-taker is ${top.name} (${top.team}) with ${top.wickets} wicket${top.wickets === 1 ? '' : 's'} for ${top.runs} runs in ${top.overs} overs (economy ${top.economy}).`,
      grounded: true,
      refused: false,
      source: 'deterministic_facts',
    };
  }

  if (/(score|total|wickets|overs|run\s*rate|crr|rrr|target|need|chase)/.test(q)) {
    const targetInfo =
      scoreboard.target !== null
        ? ` Target is ${scoreboard.target}; ${scoreboard.battingTeam} need ${scoreboard.requiredRuns} runs from ${scoreboard.ballsRemaining} balls${scoreboard.requiredRunRate !== null ? ` (RRR ${scoreboard.requiredRunRate})` : ''}.`
        : '';
    return {
      answer: `${scoreboard.battingTeam} are ${scoreboard.runs}/${scoreboard.wickets} in ${scoreboard.overs} overs (CRR ${scoreboard.runRate}).${targetInfo}`,
      grounded: true,
      refused: false,
      source: 'deterministic_facts',
    };
  }

  if (/(six|sixes|four|fours|boundar)/.test(q)) {
    const totalFours = allBatters.reduce((sum, b) => sum + b.fours, 0);
    const totalSixes = allBatters.reduce((sum, b) => sum + b.sixes, 0);
    return {
      answer: `There have been ${totalFours} fours and ${totalSixes} sixes hit so far across recorded innings.`,
      grounded: true,
      refused: false,
      source: 'deterministic_facts',
    };
  }

  if (/(last\s+ball|recent|latest|previous\s+ball|last\s+over)/.test(q)) {
    const last = balls[balls.length - 1];
    return {
      answer: `Last delivery (${last.displayOver}, seq ${last.seq}): ${last.commentary}`,
      grounded: true,
      refused: false,
      source: 'deterministic_facts',
    };
  }

  if (/(extra|wide|no\s*ball|bye|leg\s*bye)/.test(q)) {
    const inn = scoreboard.innings[scoreboard.innings.length - 1];
    return {
      answer: `${inn.battingTeam} innings extras total ${inn.extras.total} (wides: ${inn.extras.wides}, no-balls: ${inn.extras.noballs}, byes: ${inn.extras.byes}, leg-byes: ${inn.extras.legbyes}).`,
      grounded: true,
      refused: false,
      source: 'deterministic_facts',
    };
  }

  if (/(venue|where|stadium)/.test(q)) {
    return {
      answer: `This match (${match.title}) is being played at ${match.venue}.`,
      grounded: true,
      refused: false,
      source: 'deterministic_facts',
    };
  }

  // Anything else that isn't clearly derivable without an LLM gets a clean grounded refusal
  return {
    answer:
      'I can only answer questions directly supported by the recorded ball-by-ball scoreboard and player stats for this match (such as current score, top scorer, bowling figures, boundaries, extras, target, or recent deliveries). I cannot verify that question from the stored match data.',
    grounded: true,
    refused: true,
    source: 'refusal',
  };
}

export async function askTheMatch(
  question: string,
  match: MatchRecord,
  scoreboard: Scoreboard,
  balls: BallRecord[],
  llm: LlmClient,
): Promise<AskMatchResult> {
  const q = question.trim();
  if (!q) {
    return {
      answer: 'Please enter a question about the live match.',
      grounded: true,
      refused: true,
      source: 'refusal',
    };
  }

  // Fast out-of-scope check before ever calling LLM
  for (const pat of OUT_OF_SCOPE_PATTERNS) {
    if (pat.test(q)) {
      return answerDeterministically(q, match, scoreboard, balls);
    }
  }

  const factSheet = buildFactSheet(match, scoreboard, balls);
  const allowedNumbers = collectAllowedNumbers(scoreboard, balls);

  if (llm.isEnabled()) {
    const systemPrompt = [
      'You are Krikbuzz Match Analyst.',
      'Answer the fan question using ONLY the JSON MATCH_DATA provided below.',
      'STRICT RULES:',
      '1. NEVER invent, estimate, or round any number that is not present in MATCH_DATA.',
      '2. NEVER use outside cricket knowledge, career stats, weather, player bios, or future predictions.',
      '3. If the question cannot be answered strictly from MATCH_DATA, refuse concisely starting with: "I cannot answer that from the stored match data."',
      '4. Keep answers concise (1-3 sentences).',
    ].join('\n');

    const userPrompt = `MATCH_DATA:\n${JSON.stringify(factSheet)}\n\nQUESTION: ${q}`;

    const raw = await llm.complete({
      systemPrompt,
      userPrompt,
      timeoutMs: 4000,
      maxTokens: 180,
      temperature: 0,
    });

    if (raw) {
      const cleaned = raw.replace(/\s+/g, ' ').trim();
      const refused = /cannot answer|not available|no data|don't have|do not have|not in the/i.test(cleaned);
      if (verifyAnswerNumbers(cleaned, allowedNumbers)) {
        return {
          answer: cleaned,
          grounded: true,
          refused,
          source: refused ? 'refusal' : 'llm_verified',
        };
      }
      // Hallucinated number caught by verifier -> fall back safely!
    }
  }

  return answerDeterministically(q, match, scoreboard, balls);
}
