import { describe, expect, it } from 'vitest';
import { askTheMatch, verifyAnswerNumbers } from '../../server/ai/askMatch.js';
import { LlmClient } from '../../server/ai/llmClient.js';
import { computeScoreboard, generateNextDelivery } from '../../server/cricket/engine.js';
import { TEAM_AUSTRALIA, TEAM_INDIA } from '../../server/cricket/players.js';
import type { BallRecord, MatchRecord } from '../../server/db/types.js';

describe('Ask the Match grounding & anti-hallucination guardrails', () => {
  const match: MatchRecord = {
    id: 'demo',
    title: 'India vs Australia — Floodlight T10',
    shortTitle: 'IND vs AUS',
    venue: 'Wankhede Stadium, Mumbai',
    format: 'T10 Live',
    maxOvers: 10,
    teamA: TEAM_INDIA,
    teamB: TEAM_AUSTRALIA,
    status: 'live',
    cycle: 1,
    lastSeq: 0,
    currentInnings: 1,
    resultText: null,
    autoSimulate: true,
    createdAt: new Date().toISOString(),
  };

  const balls: BallRecord[] = [];
  balls.push(generateNextDelivery(match, balls, 1, { batter: 'R. Sharma', bowler: 'M. Starc', runsOffBat: 6 }).ball);
  balls.push(generateNextDelivery(match, balls, 2, { batter: 'R. Sharma', bowler: 'M. Starc', runsOffBat: 4 }).ball);
  balls.push(generateNextDelivery(match, balls, 3, { batter: 'R. Sharma', bowler: 'M. Starc', runsOffBat: 1 }).ball);
  balls.push(generateNextDelivery(match, balls, 4, { batter: 'Y. Jaiswal', bowler: 'M. Starc', isWicket: true, wicketType: 'bowled' }).ball);

  const scoreboard = computeScoreboard(match, balls);
  const llmOff = new LlmClient({ provider: 'none', apiKey: null, model: '' });

  it('answers top scorer accurately from stored ball data', async () => {
    const res = await askTheMatch('Who is the top scorer?', match, scoreboard, balls, llmOff);
    expect(res.refused).toBe(false);
    expect(res.answer).toContain('R. Sharma');
    expect(res.answer).toContain('11');
  });

  it('answers current score and run rate accurately', async () => {
    const res = await askTheMatch('What is the current score and run rate?', match, scoreboard, balls, llmOff);
    expect(res.refused).toBe(false);
    expect(res.answer).toContain('11/1');
    expect(res.answer).toContain('0.4');
  });

  it('refuses questions outside stored match data', async () => {
    const weather = await askTheMatch('What is the weather forecast?', match, scoreboard, balls, llmOff);
    expect(weather.refused).toBe(true);

    const salary = await askTheMatch('What is R. Sharma IPL salary?', match, scoreboard, balls, llmOff);
    expect(salary.refused).toBe(true);

    const future = await askTheMatch('Who will win the match today?', match, scoreboard, balls, llmOff);
    expect(future.refused).toBe(true);
  });

  it('rejects invented numbers in numeric verification guardrail', () => {
    const allowed = new Set(['0', '1', '4', '6', '11', '0.4', '16.5']);
    expect(verifyAnswerNumbers('R. Sharma scored 11 runs including 1 six and 1 four.', allowed)).toBe(true);
    expect(verifyAnswerNumbers('R. Sharma has scored 94 centuries and 11 runs today.', allowed)).toBe(false);
  });
});
