import type { AppConfig } from '../config.js';

export interface LlmCompletionOptions {
  systemPrompt: string;
  userPrompt: string;
  timeoutMs?: number;
  maxTokens?: number;
  temperature?: number;
  jsonMode?: boolean;
}

export class LlmClient {
  private readonly cfg: AppConfig['llm'];
  private recentCalls: number[] = [];
  private readonly maxCallsPerMinute = 45;

  constructor(cfg: AppConfig['llm']) {
    this.cfg = cfg;
  }

  isEnabled(): boolean {
    return this.cfg.provider !== 'none' && Boolean(this.cfg.apiKey);
  }

  getProviderLabel(): string {
    return this.isEnabled() ? `${this.cfg.provider}:${this.cfg.model}` : 'deterministic-grounded';
  }

  private consumeBudget(): boolean {
    const now = Date.now();
    this.recentCalls = this.recentCalls.filter((t) => now - t < 60_000);
    if (this.recentCalls.length >= this.maxCallsPerMinute) {
      return false;
    }
    this.recentCalls.push(now);
    return true;
  }

  async complete(opts: LlmCompletionOptions): Promise<string | null> {
    if (!this.isEnabled() || !this.cfg.apiKey) return null;
    if (!this.consumeBudget()) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 3500);

    try {
      if (this.cfg.provider === 'gemini') {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.cfg.model)}:generateContent?key=${encodeURIComponent(this.cfg.apiKey)}`;
        const body: Record<string, unknown> = {
          systemInstruction: { parts: [{ text: opts.systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: opts.userPrompt }] }],
          generationConfig: {
            temperature: opts.temperature ?? 0.2,
            maxOutputTokens: opts.maxTokens ?? 160,
            ...(opts.jsonMode ? { responseMimeType: 'application/json' } : {}),
          },
        };
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (!res.ok) return null;
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        return text || null;
      }

      const endpoint =
        this.cfg.provider === 'groq'
          ? 'https://api.groq.com/openai/v1/chat/completions'
          : this.cfg.provider === 'openrouter'
            ? 'https://openrouter.ai/api/v1/chat/completions'
            : 'https://api.openai.com/v1/chat/completions';

      const body: Record<string, unknown> = {
        model: this.cfg.model,
        messages: [
          { role: 'system', content: opts.systemPrompt },
          { role: 'user', content: opts.userPrompt },
        ],
        temperature: opts.temperature ?? 0.2,
        max_tokens: opts.maxTokens ?? 160,
        ...(opts.jsonMode ? { response_format: { type: 'json_object' } } : {}),
      };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.cfg.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content?.trim();
      return text || null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
