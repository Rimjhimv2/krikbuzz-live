import type { LlmClient } from './llmClient.js';

export interface ModerationResult {
  allowed: boolean;
  reason?: string;
  source: 'rule' | 'llm';
}

// Strict abuse, slur, threat, and severe profanity patterns while permitting normal cricket banter
const ABUSE_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /\b(f+u+c+k+(?:ing|er|ed|s)?|sh+i+t+(?:ty)?|b+i+t+c+h+(?:es)?|a+s+s+h+o+l+e+|b+a+s+t+a+r+d+|c+u+n+t+|d+i+c+k+h+e+a+d+|m+o+t+h+e+r+f+u+c+k+e+r+|w+h+o+r+e+|s+l+u+t+)\b/i,
    reason: 'Profanity and abusive language are not permitted in fan chat.',
  },
  {
    pattern: /\b(madarchod|behenchod|bhosdike|chutiya|gandu|harami|randi|kamina|mc|bc)\b/i,
    reason: 'Abusive slang is not permitted in fan chat.',
  },
  {
    pattern: /\b(kill\s+(?:yourself|him|her|them|you|all)|die\s+(?:already|scum|bitch)|go\s+die|kys|murder\s+you|bomb\s+the\s+stadium)\b/i,
    reason: 'Threats or incitement to violence are blocked.',
  },
  {
    pattern: /\b(n+i+g+g+(?:a|er)s?|f+a+g+g*o*t+s?|r+e+t+a+r+d+(?:ed|s)?|chink|paki|kike|spic)\b/i,
    reason: 'Hate speech and slurs are strictly prohibited.',
  },
  {
    pattern: /\b(you\s+are\s+(?:trash|worthless|pathetic|idiot|stupid|dumb|loser)|shut\s+up\s+(?:idiot|moron|loser))\b/i,
    reason: 'Personal harassment and insults are not allowed.',
  },
  {
    pattern: /(https?:\/\/[^\s]+|t\.me\/[^\s]+|bit\.ly\/[^\s]+)/i,
    reason: 'External promotional links are blocked in live chat.',
  },
];

export async function moderateChatMessage(text: string, llm: LlmClient): Promise<ModerationResult> {
  const trimmed = text.trim();
  if (!trimmed) {
    return { allowed: false, reason: 'Empty message', source: 'rule' };
  }

  for (const rule of ABUSE_PATTERNS) {
    if (rule.pattern.test(trimmed)) {
      return { allowed: false, reason: rule.reason, source: 'rule' };
    }
  }

  if (llm.isEnabled()) {
    const systemPrompt = [
      'You are a live cricket fan chat moderator.',
      'Return strictly JSON: {"allowed": boolean, "reason": string}.',
      'BLOCK (allowed: false) hate speech, racial/religious slurs, profanity, sexual harassment, personal attacks, doxxing, spam/scam links, and real-world threats.',
      'ALLOW (allowed: true) harmless sports banter and cricket hype like "Kohli smashed him!", "What a choke!", "Umpire blind?", "Kill the chase!", "Bowl him out!".',
    ].join(' ');

    const raw = await llm.complete({
      systemPrompt,
      userPrompt: `Fan message: ${JSON.stringify(trimmed)}`,
      timeoutMs: 2500,
      maxTokens: 90,
      temperature: 0,
      jsonMode: true,
    });

    if (raw) {
      try {
        const parsed = JSON.parse(raw) as { allowed?: boolean; reason?: string };
        if (parsed.allowed === false) {
          return {
            allowed: false,
            reason: parsed.reason || 'Message flagged by AI moderation.',
            source: 'llm',
          };
        }
      } catch {
        // Ignore parse error; rule filter already ran
      }
    }
  }

  return { allowed: true, source: 'rule' };
}
