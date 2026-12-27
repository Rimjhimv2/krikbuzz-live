import { describe, expect, it } from 'vitest';
import { moderateChatMessage } from '../../server/ai/moderation.js';
import { LlmClient } from '../../server/ai/llmClient.js';

describe('Chat AI moderation filter', () => {
  const llmOff = new LlmClient({ provider: 'none', apiKey: null, model: '' });

  it('blocks abusive profanity, slurs, threats, and spam links', async () => {
    const abuse1 = await moderateChatMessage('You are such a fucking idiot', llmOff);
    expect(abuse1.allowed).toBe(false);

    const abuse2 = await moderateChatMessage('go die loser', llmOff);
    expect(abuse2.allowed).toBe(false);

    const spam = await moderateChatMessage('Free tickets at https://scam.example.com', llmOff);
    expect(spam.allowed).toBe(false);
  });

  it('allows normal cricket banter and excitement', async () => {
    const ok1 = await moderateChatMessage('What a massive SIX! Kohli smashed him out of the park!', llmOff);
    expect(ok1.allowed).toBe(true);

    const ok2 = await moderateChatMessage('Kill this chase IND!! Bumrah bowling fire tonight!', llmOff);
    expect(ok2.allowed).toBe(true);
  });
});
