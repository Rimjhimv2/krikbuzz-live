import { describe, expect, it } from 'vitest';
import { computeScoreboard, generateNextDelivery } from '../../server/cricket/engine.js';
import { TEAM_AUSTRALIA, TEAM_INDIA } from '../../server/cricket/players.js';
import type { BallRecord, MatchRecord } from '../../server/db/types.js';

function makeMatch(maxOvers = 5): MatchRecord {
  return {
    id: 'test-match',
    title: 'IND vs AUS',
    shortTitle: 'IND vs AUS',
    venue: 'Wankhede',
    format: 'T5',
    maxOvers,
    teamA: TEAM_INDIA,
    teamB: TEAM_AUSTRALIA,
    status: 'live',
    cycle: 1,
    lastSeq: 0,
    currentInnings: 1,
    resultText: null,
    autoSimulate: false,
    createdAt: new Date().toISOString(),
  };
}

describe('Cricket scoring engine', () => {
  it('computes runs, wickets, legal-ball overs, and run rate accurately across extras', () => {
    const match = makeMatch(5);
    const balls: BallRecord[] = [];

    const seqSteps = [
      { runsOffBat: 4 }, // 0.1 -> 4 runs, 1 legal
      { extraType: 'wide' as const, extraRuns: 1 }, // still 0.1 -> 5 runs, 1 legal
      { extraType: 'noball' as const, extraRuns: 1, runsOffBat: 6 }, // still 0.1 -> 12 runs, 1 legal
      { runsOffBat: 1 }, // 0.2 -> 13 runs, 2 legal
      { extraType: 'legbye' as const, extraRuns: 2 }, // 0.3 -> 15 runs, 3 legal
      { isWicket: true, wicketType: 'bowled' as const }, // 0.4 -> 15/1, 4 legal
      { isWicket: true, wicketType: 'runout' as const, runsOffBat: 1 }, // 0.5 -> 16/2, 5 legal (bowler gets 1 wkt only!)
      { runsOffBat: 2 }, // 0.6 -> 18/2, 6 legal -> 1.0 ov!
    ];

    let seq = 1;
    for (const step of seqSteps) {
      const res = generateNextDelivery(match, balls, seq++, step);
      balls.push(res.ball);
    }

    const sb = computeScoreboard(match, balls);
    expect(sb.runs).toBe(18);
    expect(sb.wickets).toBe(2);
    expect(sb.legalBalls).toBe(6);
    expect(sb.overs).toBe('1.0');
    expect(sb.runRate).toBe(18);
    expect(sb.startedOvers).toBe(1);
    expect(sb.predictableOver).toBe(2);

    const inn1 = sb.innings[0];
    expect(inn1.extras.total).toBe(4);
    expect(inn1.extras.wides).toBe(1);
    expect(inn1.extras.noballs).toBe(1);
    expect(inn1.extras.legbyes).toBe(2);
    // Bowler should only be credited with bowled wicket, NOT runout
    expect(inn1.bowlingCard[0].wickets).toBe(1);
  });

  it('locks an over as started as soon as a wide is bowled as first delivery of that over', () => {
    const match = makeMatch(5);
    const balls: BallRecord[] = [];
    for (let i = 1; i <= 6; i++) {
      balls.push(generateNextDelivery(match, balls, i, { runsOffBat: 1 }).ball);
    }
    let sb = computeScoreboard(match, balls);
    expect(sb.overs).toBe('1.0');
    expect(sb.startedOvers).toBe(1);
    expect(sb.predictableOver).toBe(2);

    // Wide on first ball of Over 2
    balls.push(generateNextDelivery(match, balls, 7, { extraType: 'wide', extraRuns: 1 }).ball);
    sb = computeScoreboard(match, balls);
    expect(sb.overs).toBe('1.0'); // still 1.0 legal overs
    expect(sb.startedOvers).toBe(2); // Over 2 has started!
    expect(sb.predictableOver).toBe(3);
  });

  it('completes innings 1 at maxOvers and completes innings 2 when target is chased', () => {
    const match = makeMatch(1); // 1-over match
    const balls: BallRecord[] = [];
    // Bowl 6 balls of 2 runs -> 12/0 in 1.0 ov -> target 13
    for (let i = 1; i <= 6; i++) {
      const res = generateNextDelivery(match, balls, i, { runsOffBat: 2 });
      balls.push(res.ball);
      if (i === 6) {
        expect(res.nextStatus).toBe('innings_break');
        expect(res.inningsCompleted?.innings).toBe(1);
      }
    }

    // Innings 2 chases 13 in 3 balls (6 + 6 + 1)
    const b7 = generateNextDelivery(match, balls, 7, { runsOffBat: 6 });
    balls.push(b7.ball);
    const b8 = generateNextDelivery(match, balls, 8, { runsOffBat: 6 });
    balls.push(b8.ball);
    const b9 = generateNextDelivery(match, balls, 9, { runsOffBat: 1 });
    balls.push(b9.ball);

    expect(b9.nextStatus).toBe('completed');
    expect(b9.nextResultText).toContain('Australia won by 10 wickets');
  });
});
