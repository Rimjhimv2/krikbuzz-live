import type {
  BallRecord,
  BatterStats,
  BowlerStats,
  ExtraType,
  FallOfWicket,
  InningsState,
  MatchRecord,
  OverSummary,
  PredictionBucket,
  Scoreboard,
  TeamInfo,
  WicketType,
} from '../db/types.js';
import { SHOT_DESCRIPTIONS } from './players.js';

export function formatOvers(legalBalls: number): string {
  const completed = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completed}.${rem}`;
}

export function calcRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function bucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function bucketIndex(bucket: PredictionBucket): number {
  if (bucket === '0-5') return 0;
  if (bucket === '6-10') return 1;
  return 2;
}

export function scorePredictionBucket(
  predicted: PredictionBucket,
  actualRuns: number,
): { points: number; outcome: 'exact' | 'close' | 'miss'; actualBucket: PredictionBucket } {
  const actualBucket = bucketForRuns(actualRuns);
  const diff = Math.abs(bucketIndex(predicted) - bucketIndex(actualBucket));
  if (diff === 0) return { points: 10, outcome: 'exact', actualBucket };
  if (diff === 1) return { points: 3, outcome: 'close', actualBucket };
  return { points: 0, outcome: 'miss', actualBucket };
}

export function shortTokenForBall(ball: BallRecord): string {
  if (ball.isWicket) {
    return ball.runs > 0 ? `W+${ball.runs}` : 'W';
  }
  if (ball.extraType === 'wide') return ball.runs > 1 ? `${ball.runs}wd` : 'wd';
  if (ball.extraType === 'noball') return ball.runs > 1 ? `${ball.runs}nb` : 'nb';
  if (ball.extraType === 'bye') return `${ball.runs}b`;
  if (ball.extraType === 'legbye') return `${ball.runs}lb`;
  return String(ball.runs);
}

interface InternalInningsCalc {
  state: InningsState;
  strikerName: string | null;
  nonStrikerName: string | null;
  currentBowlerName: string | null;
  startedOvers: number;
  lastOverNumber: number;
  lastBallWasOverEnd: boolean;
  lastBowlerName: string | null;
}

function computeInnings(
  match: MatchRecord,
  inningsNumber: 1 | 2,
  balls: BallRecord[],
  target: number | null,
): InternalInningsCalc {
  const battingTeamInfo: TeamInfo = inningsNumber === 1 ? match.teamA : match.teamB;
  const bowlingTeamInfo: TeamInfo = inningsNumber === 1 ? match.teamB : match.teamA;

  const batterMap = new Map<string, BatterStats>();
  const batterOrder: string[] = [];
  const bowlerMap = new Map<string, BowlerStats & { currentOverRuns: number; currentOverLegalBalls: number; activeOverNum: number }>();
  const bowlerOrder: string[] = [];
  const overMap = new Map<number, OverSummary>();
  const fallOfWickets: FallOfWicket[] = [];

  const ensureBatter = (name: string): BatterStats => {
    let b = batterMap.get(name);
    if (!b) {
      b = { name, runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: 0, isOut: false, dismissal: null };
      batterMap.set(name, b);
      batterOrder.push(name);
    }
    return b;
  };

  const ensureBowler = (name: string) => {
    let bw = bowlerMap.get(name);
    if (!bw) {
      bw = {
        name,
        legalBalls: 0,
        overs: '0.0',
        maidens: 0,
        runs: 0,
        wickets: 0,
        economy: 0,
        currentOverRuns: 0,
        currentOverLegalBalls: 0,
        activeOverNum: 0,
      };
      bowlerMap.set(name, bw);
      bowlerOrder.push(name);
    }
    return bw;
  };

  // Seed openers so 0.0 still shows opening pair
  let strikerName: string | null = battingTeamInfo.players[0] ?? null;
  let nonStrikerName: string | null = battingTeamInfo.players[1] ?? null;
  let nextBatterIdx = 2;
  if (strikerName) ensureBatter(strikerName);
  if (nonStrikerName) ensureBatter(nonStrikerName);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let wides = 0;
  let noballs = 0;
  let byes = 0;
  let legbyes = 0;
  let startedOvers = 0;
  let lastOverNumber = 0;
  let lastBallWasOverEnd = false;
  let lastBowlerName: string | null = null;
  const dismissedSet = new Set<string>();

  for (const ball of balls) {
    startedOvers = Math.max(startedOvers, ball.over);
    lastOverNumber = ball.over;

    const bat = ensureBatter(ball.batter);
    ensureBatter(ball.nonStriker);
    const bowl = ensureBowler(ball.bowler);

    if (bowl.activeOverNum !== ball.over) {
      bowl.activeOverNum = ball.over;
      bowl.currentOverRuns = 0;
      bowl.currentOverLegalBalls = 0;
    }

    runs += ball.runs;
    if (ball.isLegal) {
      legalBalls += 1;
      bowl.legalBalls += 1;
      bowl.currentOverLegalBalls += 1;
    }

    // Extras accounting
    if (ball.extraType === 'wide') {
      wides += ball.extraRuns;
      bowl.runs += ball.runs;
      bowl.currentOverRuns += ball.runs;
    } else if (ball.extraType === 'noball') {
      noballs += ball.extraRuns;
      bat.runs += ball.runsOffBat;
      bat.balls += 1;
      if (ball.runsOffBat === 4) bat.fours += 1;
      if (ball.runsOffBat === 6) bat.sixes += 1;
      bowl.runs += ball.runs;
      bowl.currentOverRuns += ball.runs;
    } else if (ball.extraType === 'bye') {
      byes += ball.extraRuns;
      bat.balls += 1;
    } else if (ball.extraType === 'legbye') {
      legbyes += ball.extraRuns;
      bat.balls += 1;
    } else {
      bat.runs += ball.runsOffBat;
      bat.balls += 1;
      if (ball.runsOffBat === 4) bat.fours += 1;
      if (ball.runsOffBat === 6) bat.sixes += 1;
      bowl.runs += ball.runs;
      bowl.currentOverRuns += ball.runs;
    }

    bat.strikeRate = bat.balls > 0 ? Number(((bat.runs * 100) / bat.balls).toFixed(1)) : 0;

    if (ball.isWicket) {
      wickets += 1;
      const outName = ball.dismissedBatter || ball.batter;
      const outBat = ensureBatter(outName);
      outBat.isOut = true;
      dismissedSet.add(outName);
      const wt = ball.wicketType || 'caught';
      if (wt === 'bowled') outBat.dismissal = `b ${ball.bowler}`;
      else if (wt === 'lbw') outBat.dismissal = `lbw b ${ball.bowler}`;
      else if (wt === 'stumped') outBat.dismissal = `st †keeper b ${ball.bowler}`;
      else if (wt === 'runout') outBat.dismissal = `run out (${ball.fielder || 'fielder'})`;
      else outBat.dismissal = `c ${ball.fielder || 'fielder'} b ${ball.bowler}`;

      if (wt !== 'runout') {
        bowl.wickets += 1;
      }
      fallOfWickets.push({
        wicketNumber: wickets,
        score: runs,
        over: ball.displayOver,
        batter: outName,
        bowler: ball.bowler,
        wicketType: wt,
      });
    }

    if (bowl.currentOverLegalBalls === 6 && bowl.currentOverRuns === 0) {
      bowl.maidens += 1;
    }
    bowl.overs = formatOvers(bowl.legalBalls);
    bowl.economy = calcRunRate(bowl.runs, bowl.legalBalls);

    // Over summary
    let ov = overMap.get(ball.over);
    if (!ov) {
      ov = {
        over: ball.over,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        completed: false,
        events: [],
        bowler: ball.bowler,
      };
      overMap.set(ball.over, ov);
    }
    ov.runs += ball.runs;
    if (ball.isWicket) ov.wickets += 1;
    if (ball.isLegal) ov.legalBalls += 1;
    ov.events.push(shortTokenForBall(ball));
    if (ov.legalBalls >= 6) ov.completed = true;

    // Track active batters for next delivery
    let nextStriker = ball.batter;
    let nextNonStriker = ball.nonStriker;

    if (ball.isWicket) {
      const dismissed = ball.dismissedBatter || ball.batter;
      // Pick next unbatted player
      while (
        nextBatterIdx < battingTeamInfo.players.length &&
        (dismissedSet.has(battingTeamInfo.players[nextBatterIdx]) ||
          battingTeamInfo.players[nextBatterIdx] === nextStriker ||
          battingTeamInfo.players[nextBatterIdx] === nextNonStriker)
      ) {
        nextBatterIdx += 1;
      }
      const incoming =
        nextBatterIdx < battingTeamInfo.players.length ? battingTeamInfo.players[nextBatterIdx++] : null;
      if (incoming) ensureBatter(incoming);
      if (dismissed === nextStriker) {
        nextStriker = incoming ?? nextStriker;
      } else {
        nextNonStriker = incoming ?? nextNonStriker;
      }
    }

    // Rotate strike on odd running runs (runsOffBat + bye + legbye)
    const crossedRuns =
      ball.extraType === 'wide' ? Math.max(0, ball.extraRuns - 1) : ball.runsOffBat + (ball.extraType === 'bye' || ball.extraType === 'legbye' ? ball.extraRuns : 0);
    if (crossedRuns % 2 === 1) {
      const tmp = nextStriker;
      nextStriker = nextNonStriker;
      nextNonStriker = tmp;
    }

    // Rotate strike at end of legal 6-ball over
    const overEnded = ball.isLegal && legalBalls % 6 === 0;
    lastBallWasOverEnd = overEnded;
    if (overEnded) {
      const tmp = nextStriker;
      nextStriker = nextNonStriker;
      nextNonStriker = tmp;
    }

    strikerName = nextStriker;
    nonStrikerName = nextNonStriker;
    lastBowlerName = ball.bowler;
  }

  const maxLegalBalls = match.maxOvers * 6;
  const maxWickets = Math.min(10, battingTeamInfo.players.length - 1);
  const chased = target !== null && runs >= target;
  const completed = wickets >= maxWickets || legalBalls >= maxLegalBalls || chased;

  // Mark final partial over completed if innings ended mid-over
  if (completed && lastOverNumber > 0) {
    const ov = overMap.get(lastOverNumber);
    if (ov) ov.completed = true;
  }

  const battingCard = batterOrder.map((name) => batterMap.get(name)!);
  const bowlingCard = bowlerOrder.map((name) => {
    const b = bowlerMap.get(name)!;
    return {
      name: b.name,
      legalBalls: b.legalBalls,
      overs: b.overs,
      maidens: b.maidens,
      runs: b.runs,
      wickets: b.wickets,
      economy: b.economy,
    };
  });

  const currentBowlerName =
    balls.length === 0
      ? bowlingTeamInfo.bowlers[0] ?? null
      : lastBallWasOverEnd
        ? null
        : lastBowlerName;

  return {
    state: {
      inningsNumber,
      battingTeam: battingTeamInfo.code,
      bowlingTeam: bowlingTeamInfo.code,
      runs,
      wickets,
      legalBalls,
      overs: formatOvers(legalBalls),
      runRate: calcRunRate(runs, legalBalls),
      extras: {
        total: wides + noballs + byes + legbyes,
        wides,
        noballs,
        byes,
        legbyes,
      },
      battingCard,
      bowlingCard,
      fallOfWickets,
      overSummaries: Array.from(overMap.values()).sort((a, b) => a.over - b.over),
      completed,
    },
    strikerName,
    nonStrikerName,
    currentBowlerName,
    startedOvers,
    lastOverNumber,
    lastBallWasOverEnd,
    lastBowlerName,
  };
}

export function computeScoreboard(match: MatchRecord, cycleBalls: BallRecord[]): Scoreboard {
  const inn1Balls = cycleBalls.filter((b) => b.innings === 1).sort((a, b) => a.seq - b.seq);
  const inn2Balls = cycleBalls.filter((b) => b.innings === 2).sort((a, b) => a.seq - b.seq);

  const inn1 = computeInnings(match, 1, inn1Balls, null);
  const target = inn1.state.completed ? inn1.state.runs + 1 : null;
  const inn2 = computeInnings(match, 2, inn2Balls, target);

  const activeInningsNum: 1 | 2 = inn2Balls.length > 0 || match.currentInnings === 2 ? 2 : 1;
  const active = activeInningsNum === 2 ? inn2 : inn1;
  const activeBalls = activeInningsNum === 2 ? inn2Balls : inn1Balls;

  const maxLegalBalls = match.maxOvers * 6;
  const ballsRemaining = Math.max(0, maxLegalBalls - active.state.legalBalls);
  const requiredRuns = activeInningsNum === 2 && target !== null ? Math.max(0, target - active.state.runs) : null;
  const requiredRunRate =
    activeInningsNum === 2 && requiredRuns !== null && ballsRemaining > 0
      ? Number(((requiredRuns * 6) / ballsRemaining).toFixed(2))
      : null;

  let status = match.status;
  let resultText = match.resultText;

  if (inn2.state.completed && target !== null) {
    status = 'completed';
    if (!resultText) {
      if (inn2.state.runs >= target) {
        const maxWickets = Math.min(10, match.teamB.players.length - 1);
        const wicketsLeft = maxWickets - inn2.state.wickets;
        resultText = `${match.teamB.name} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
      } else if (inn2.state.runs === inn1.state.runs) {
        resultText = 'Match Tied!';
      } else {
        const runMargin = inn1.state.runs - inn2.state.runs;
        resultText = `${match.teamA.name} won by ${runMargin} run${runMargin === 1 ? '' : 's'}`;
      }
    }
  } else if (inn1.state.completed && inn2Balls.length === 0) {
    status = 'innings_break';
  } else {
    status = 'live';
  }

  // Determine which over is currently open for prediction
  let predictableInnings: 1 | 2 = activeInningsNum;
  let predictableOver: number | null = null;
  if (status === 'completed') {
    predictableOver = null;
  } else if (status === 'innings_break') {
    predictableInnings = 2;
    predictableOver = 1;
  } else {
    const nextOver = active.startedOvers + 1;
    predictableInnings = activeInningsNum;
    predictableOver = nextOver <= match.maxOvers ? nextOver : null;
  }

  const strikerStats = active.strikerName
    ? active.state.battingCard.find((b) => b.name === active.strikerName) ?? null
    : null;
  const nonStrikerStats = active.nonStrikerName
    ? active.state.battingCard.find((b) => b.name === active.nonStrikerName) ?? null
    : null;
  const bowlerStats = active.currentBowlerName
    ? active.state.bowlingCard.find((b) => b.name === active.currentBowlerName) ?? null
    : null;

  const recentTokens = activeBalls.slice(-12).map(shortTokenForBall);
  const lastBallSeq = cycleBalls.length > 0 ? cycleBalls[cycleBalls.length - 1].seq : match.lastSeq;

  const inningsList: InningsState[] = [inn1.state];
  if (inn2Balls.length > 0 || activeInningsNum === 2) {
    inningsList.push(inn2.state);
  }

  return {
    matchId: match.id,
    title: match.title,
    shortTitle: match.shortTitle,
    venue: match.venue,
    format: match.format,
    cycle: match.cycle,
    status,
    maxOvers: match.maxOvers,
    currentInnings: activeInningsNum,
    battingTeam: active.state.battingTeam,
    bowlingTeam: active.state.bowlingTeam,
    runs: active.state.runs,
    wickets: active.state.wickets,
    legalBalls: active.state.legalBalls,
    overs: active.state.overs,
    runRate: active.state.runRate,
    target,
    requiredRuns,
    ballsRemaining,
    requiredRunRate,
    resultText,
    currentOver: active.startedOvers,
    startedOvers: active.startedOvers,
    predictableInnings,
    predictableOver,
    striker: strikerStats,
    nonStriker: nonStrikerStats,
    currentBowler: bowlerStats,
    recentTokens,
    lastBallSeq,
    innings: inningsList,
  };
}

export interface ScriptedBallInput {
  runs?: number;
  runsOffBat?: number;
  extraType?: ExtraType | null;
  extraRuns?: number;
  isWicket?: boolean;
  wicketType?: WicketType | null;
  batter?: string;
  bowler?: string;
  shotDescription?: string;
}

function pickRandom<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

export function generateNextDelivery(
  match: MatchRecord,
  cycleBalls: BallRecord[],
  nextSeq: number,
  override?: ScriptedBallInput,
): {
  ball: BallRecord;
  nextStatus: MatchRecord['status'];
  nextInnings: 1 | 2;
  nextResultText: string | null;
  overCompleted: { innings: 1 | 2; over: number; runs: number } | null;
  inningsCompleted: { innings: 1 | 2; state: InningsState } | null;
} {
  const inn1Balls = cycleBalls.filter((b) => b.innings === 1).sort((a, b) => a.seq - b.seq);
  const inn2Balls = cycleBalls.filter((b) => b.innings === 2).sort((a, b) => a.seq - b.seq);

  const inn1 = computeInnings(match, 1, inn1Balls, null);
  const inningsNumber: 1 | 2 = inn1.state.completed ? 2 : 1;
  const target = inn1.state.completed ? inn1.state.runs + 1 : null;
  const inn2 = computeInnings(match, 2, inn2Balls, target);
  const active = inningsNumber === 2 ? inn2 : inn1;

  const battingTeamInfo = inningsNumber === 1 ? match.teamA : match.teamB;
  const bowlingTeamInfo = inningsNumber === 1 ? match.teamB : match.teamA;

  const batter = override?.batter || active.strikerName || battingTeamInfo.players[0];
  const nonStriker =
    active.nonStrikerName && active.nonStrikerName !== batter
      ? active.nonStrikerName
      : battingTeamInfo.players.find((p) => p !== batter) || battingTeamInfo.players[1];

  // Determine current over & bowler
  const completedOvers = Math.floor(active.state.legalBalls / 6);
  const currentOverNumber = completedOvers + 1;
  const ballInCurrentOverBefore = active.state.legalBalls % 6;

  let bowler = override?.bowler || active.currentBowlerName;
  if (!bowler) {
    const candidates = bowlingTeamInfo.bowlers.filter((b) => b !== active.lastBowlerName);
    bowler = candidates.length > 0 ? pickRandom(candidates) : bowlingTeamInfo.bowlers[0];
  }

  // Decide delivery outcome realistically (unless scripted override provided)
  let extraType: ExtraType | null = override?.extraType ?? null;
  let runsOffBat = override?.runsOffBat ?? 0;
  let extraRuns = override?.extraRuns ?? 0;
  let isWicket = override?.isWicket ?? false;
  let wicketType: WicketType | null = override?.wicketType ?? null;

  if (!override || (override.runs === undefined && override.runsOffBat === undefined && !override.extraType && !override.isWicket)) {
    // T10/T20 aggressive scoring distribution (keeps over buckets nicely distributed across 0-5, 6-10, 11+)
    const roll = Math.random();
    const isDeathOvers = currentOverNumber >= Math.max(1, match.maxOvers - 2);
    if (roll < 0.045) {
      extraType = 'wide';
      extraRuns = Math.random() < 0.12 ? 2 : 1;
    } else if (roll < 0.06) {
      extraType = 'noball';
      extraRuns = 1;
      const nbRoll = Math.random();
      runsOffBat = nbRoll < 0.35 ? 0 : nbRoll < 0.7 ? 1 : nbRoll < 0.88 ? 4 : 6;
    } else if (roll < 0.075) {
      extraType = Math.random() < 0.3 ? 'bye' : 'legbye';
      extraRuns = Math.random() < 0.85 ? 1 : 4;
    } else if (roll < (isDeathOvers ? 0.145 : 0.12)) {
      isWicket = true;
      wicketType = pickRandom(['caught', 'caught', 'bowled', 'lbw', 'runout', 'stumped']);
      runsOffBat = wicketType === 'runout' && Math.random() < 0.5 ? 1 : 0;
    } else if (roll < 0.35) {
      runsOffBat = 0;
    } else if (roll < 0.67) {
      runsOffBat = 1;
    } else if (roll < 0.76) {
      runsOffBat = 2;
    } else if (roll < 0.78) {
      runsOffBat = 3;
    } else if (roll < (isDeathOvers ? 0.90 : 0.92)) {
      runsOffBat = 4;
    } else {
      runsOffBat = 6;
    }
  } else if (override.runs !== undefined && override.runsOffBat === undefined && !override.extraType) {
    runsOffBat = Math.max(0, override.runs);
  }

  if (extraType === 'wide' && extraRuns === 0) extraRuns = 1;
  if (extraType === 'noball' && extraRuns === 0) extraRuns = 1;
  if ((extraType === 'bye' || extraType === 'legbye') && extraRuns === 0) extraRuns = 1;
  if (isWicket && !wicketType) wicketType = 'caught';

  const isLegal = extraType !== 'wide' && extraType !== 'noball';
  const totalRuns = runsOffBat + extraRuns;
  const ballInOver = isLegal ? ballInCurrentOverBefore + 1 : Math.min(6, ballInCurrentOverBefore + 1);
  const displayOver = `${completedOvers}.${ballInOver}`;

  const fielder =
    isWicket && (wicketType === 'caught' || wicketType === 'runout')
      ? pickRandom(bowlingTeamInfo.players.filter((p) => p !== bowler))
      : null;
  const dismissedBatter = isWicket ? batter : null;

  let shotCategory = 'dot';
  if (isWicket && wicketType) shotCategory = wicketType;
  else if (extraType) shotCategory = extraType;
  else if (runsOffBat === 6) shotCategory = 'six';
  else if (runsOffBat === 4) shotCategory = 'four';
  else if (runsOffBat === 3) shotCategory = 'three';
  else if (runsOffBat === 2) shotCategory = 'two';
  else if (runsOffBat === 1) shotCategory = 'single';

  const shotDescription =
    override?.shotDescription || pickRandom(SHOT_DESCRIPTIONS[shotCategory] || SHOT_DESCRIPTIONS.dot);

  const fallbackCommentary = buildDeterministicBallCommentary({
    displayOver,
    bowler,
    batter,
    runs: totalRuns,
    runsOffBat,
    extraType,
    isWicket,
    wicketType,
    shotDescription,
  });

  const ball: BallRecord = {
    seq: nextSeq,
    matchId: match.id,
    cycle: match.cycle,
    innings: inningsNumber,
    over: currentOverNumber,
    ballInOver,
    displayOver,
    battingTeam: battingTeamInfo.code,
    bowlingTeam: bowlingTeamInfo.code,
    batter,
    nonStriker,
    bowler,
    runs: totalRuns,
    runsOffBat,
    extraRuns,
    extraType,
    isLegal,
    isWicket,
    wicketType,
    dismissedBatter,
    fielder,
    shotDescription,
    commentary: fallbackCommentary,
    commentarySource: 'fallback',
    timestamp: new Date().toISOString(),
  };

  // Evaluate post-ball scoreboard state
  const updatedBalls = [...cycleBalls, ball];
  const updatedBoard = computeScoreboard(match, updatedBalls);
  const updatedInnings = updatedBoard.innings.find((i) => i.inningsNumber === inningsNumber)!;

  let overCompleted: { innings: 1 | 2; over: number; runs: number } | null = null;
  const overObj = updatedInnings.overSummaries.find((o) => o.over === currentOverNumber);
  if ((isLegal && updatedInnings.legalBalls % 6 === 0) || updatedInnings.completed) {
    if (overObj) {
      overCompleted = { innings: inningsNumber, over: currentOverNumber, runs: overObj.runs };
    }
  }

  let inningsCompleted: { innings: 1 | 2; state: InningsState } | null = null;
  if (updatedInnings.completed) {
    inningsCompleted = { innings: inningsNumber, state: updatedInnings };
  }

  let nextStatus: MatchRecord['status'] = 'live';
  let nextInnings: 1 | 2 = inningsNumber;
  let nextResultText: string | null = null;

  if (inningsNumber === 1 && updatedInnings.completed) {
    nextStatus = 'innings_break';
    nextInnings = 2;
  } else if (inningsNumber === 2 && updatedInnings.completed) {
    nextStatus = 'completed';
    nextInnings = 2;
    nextResultText = updatedBoard.resultText;
  }

  return {
    ball,
    nextStatus,
    nextInnings,
    nextResultText,
    overCompleted,
    inningsCompleted,
  };
}

export function buildDeterministicBallCommentary(params: {
  displayOver: string;
  bowler: string;
  batter: string;
  runs: number;
  runsOffBat: number;
  extraType: ExtraType | null;
  isWicket: boolean;
  wicketType: WicketType | null;
  shotDescription: string;
}): string {
  const { displayOver, bowler, batter, runs, runsOffBat, extraType, isWicket, wicketType, shotDescription } = params;
  if (isWicket) {
    return `${displayOver}: ${bowler} to ${batter}, OUT (${wicketType || 'caught'})! ${shotDescription}.`;
  }
  if (extraType === 'wide') {
    return `${displayOver}: ${bowler} to ${batter}, ${runs} wide${runs > 1 ? 's' : ''} — ${shotDescription}.`;
  }
  if (extraType === 'noball') {
    return `${displayOver}: ${bowler} to ${batter}, NO BALL + ${runsOffBat} off the bat (${runs} total) — ${shotDescription}.`;
  }
  if (extraType === 'bye' || extraType === 'legbye') {
    return `${displayOver}: ${bowler} to ${batter}, ${runs} ${extraType} — ${shotDescription}.`;
  }
  if (runsOffBat === 6) {
    return `${displayOver}: ${bowler} to ${batter}, SIX! ${shotDescription}.`;
  }
  if (runsOffBat === 4) {
    return `${displayOver}: ${bowler} to ${batter}, FOUR! ${shotDescription}.`;
  }
  if (runsOffBat === 0) {
    return `${displayOver}: ${bowler} to ${batter}, no run — ${shotDescription}.`;
  }
  return `${displayOver}: ${bowler} to ${batter}, ${runsOffBat} run${runsOffBat === 1 ? '' : 's'} — ${shotDescription}.`;
}
