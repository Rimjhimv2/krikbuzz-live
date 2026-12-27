import dotenv from 'dotenv';
import crypto from 'node:crypto';
import path from 'node:path';

dotenv.config();

export interface AppConfig {
  port: number;
  nodeEnv: string;
  jwtSecret: string;
  databaseUrl: string | null;
  sqlitePath: string;
  redisUrl: string | null;
  adminEmail: string;
  adminPassword: string;
  adminName: string;
  simulatorIntervalMs: number;
  instanceId: string;
  llm: {
    provider: 'gemini' | 'groq' | 'openrouter' | 'openai' | 'none';
    apiKey: string | null;
    model: string;
  };
}

function resolveLlmConfig(): AppConfig['llm'] {
  const explicit = (process.env.LLM_PROVIDER || '').toLowerCase();
  const geminiKey = process.env.GEMINI_API_KEY || null;
  const groqKey = process.env.GROQ_API_KEY || null;
  const openrouterKey = process.env.OPENROUTER_API_KEY || null;
  const openaiKey = process.env.OPENAI_API_KEY || null;

  if (explicit === 'none') {
    return { provider: 'none', apiKey: null, model: '' };
  }
  if ((explicit === 'gemini' || (!explicit && geminiKey)) && geminiKey) {
    return {
      provider: 'gemini',
      apiKey: geminiKey,
      model: process.env.LLM_MODEL || 'gemini-2.5-flash',
    };
  }
  if ((explicit === 'groq' || (!explicit && groqKey)) && groqKey) {
    return {
      provider: 'groq',
      apiKey: groqKey,
      model: process.env.LLM_MODEL || 'llama-3.1-8b-instant',
    };
  }
  if ((explicit === 'openrouter' || (!explicit && openrouterKey)) && openrouterKey) {
    return {
      provider: 'openrouter',
      apiKey: openrouterKey,
      model: process.env.LLM_MODEL || 'google/gemini-2.0-flash-001',
    };
  }
  if ((explicit === 'openai' || (!explicit && openaiKey)) && openaiKey) {
    return {
      provider: 'openai',
      apiKey: openaiKey,
      model: process.env.LLM_MODEL || 'gpt-4o-mini',
    };
  }
  return { provider: 'none', apiKey: null, model: '' };
}

export function loadConfig(): AppConfig {
  const port = Number(process.env.PORT || 3000);
  const intervalRaw = Number(process.env.SIMULATOR_INTERVAL_MS || 2500);
  return {
    port: Number.isFinite(port) && port > 0 ? port : 3000,
    nodeEnv: process.env.NODE_ENV || 'development',
    jwtSecret: process.env.JWT_SECRET || 'krikbuzz-live-dev-secret-change-in-prod',
    databaseUrl: process.env.DATABASE_URL || null,
    sqlitePath: process.env.SQLITE_PATH || path.resolve(process.cwd(), 'data/krikbuzz.db'),
    redisUrl: process.env.REDIS_URL || null,
    adminEmail: process.env.ADMIN_EMAIL || 'admin@krikbuzz.live',
    adminPassword: process.env.ADMIN_PASSWORD || 'Admin@1234',
    adminName: process.env.ADMIN_NAME || 'Match Referee',
    simulatorIntervalMs: Math.min(2800, Math.max(250, Number.isFinite(intervalRaw) ? intervalRaw : 2500)),
    instanceId: process.env.INSTANCE_ID || `inst-${crypto.randomBytes(3).toString('hex')}`,
    llm: resolveLlmConfig(),
  };
}
