import type { BallRecord } from '../db/types.js';
import type { LlmClient } from './llmClient.js';

export function buildBallOnlyPayload(ball: BallRecord) {
  return {
    overBall: ball.displayOver,
    bowler: ball.bowler,
    batter: ball.batter,
    runs: ball.runs,
    runsOffBat: ball.runsOffBat,
    extraType: ball.extraType,
    extraRuns: ball.extraRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    fielder: ball.fielder,
    shotDescription: ball.shotDescription,
  };
}

function validateBallCommentary(text: string, ball: BallRecord): boolean {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (!singleLine || singleLine.length > 220) return false;
  // Ensure any multi-digit numbers in commentary aren't hallucinated match totals/milestones
  const nums = singleLine.match(/\b\d+\b/g) || [];
  const allowed = new Set<string>([
    String(ball.runs),
    String(ball.runsOffBat),
    String(ball.extraRuns),
    ...ball.displayOver.split('.'),
  ]);
  for (const n of nums) {
    if (!allowed.has(n)) return false;
  }
  return true;
}

export async function generateAiBallCommentary(
  ball: BallRecord,
  llm: LlmClient,
): Promise<{ commentary: string; source: 'llm' | 'fallback' }> {
  if (!llm.isEnabled()) {
    return { commentary: ball.commentary, source: 'fallback' };
  }

  const ballData = buildBallOnlyPayload(ball);
  const systemPrompt =
    'You are a crisp T20 cricket commentator. Write EXACTLY ONE lively sentence of commentary using ONLY the JSON delivery data provided. Never mention match totals, milestones, partnerships, or any stats not in the JSON.';
  const userPrompt = `Delivery JSON:\n${JSON.stringify(ballData)}`;

  const raw = await llm.complete({
    systemPrompt,
    userPrompt,
    timeoutMs: 2000,
    maxTokens: 70,
    temperature: 0.4,
  });

  if (!raw) {
    return { commentary: ball.commentary, source: 'fallback' };
  }
  const clean = raw.replace(/^["']|["']$/g, '').replace(/\s+/g, ' ').trim();
  if (!validateBallCommentary(clean, ball)) {
    return { commentary: ball.commentary, source: 'fallback' };
  }
  return { commentary: clean, source: 'llm' };
}
