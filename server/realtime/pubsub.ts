import { Redis } from 'ioredis';
import type { RealtimeEvent } from '../db/types.js';

export interface PubSubBroker {
  publish(event: RealtimeEvent): Promise<void>;
  subscribe(handler: (event: RealtimeEvent) => void): () => void;
  acquireLeaderLease(key: string, instanceId: string, ttlMs: number): Promise<boolean>;
  checkRateLimit(key: string, maxRequests: number, windowMs: number): Promise<{ allowed: boolean; retryAfterMs: number }>;
  isRedisConnected(): boolean;
  close(): Promise<void>;
}

const CHANNEL = 'krikbuzz:realtime:events';

export class MemoryBroker implements PubSubBroker {
  private handlers = new Set<(event: RealtimeEvent) => void>();
  private rateMap = new Map<string, number[]>();

  async publish(event: RealtimeEvent): Promise<void> {
    for (const h of this.handlers) {
      h(event);
    }
  }

  subscribe(handler: (event: RealtimeEvent) => void): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  async acquireLeaderLease(_key: string, _instanceId: string, _ttlMs: number): Promise<boolean> {
    return true;
  }

  async checkRateLimit(
    key: string,
    maxRequests: number,
    windowMs: number,
  ): Promise<{ allowed: boolean; retryAfterMs: number }> {
    const now = Date.now();
    const cutoff = now - windowMs;
    const prev = (this.rateMap.get(key) || []).filter((t) => t > cutoff);
    if (prev.length >= maxRequests) {
      const oldest = prev[0];
      const retryAfterMs = Math.max(100, oldest + windowMs - now);
      this.rateMap.set(key, prev);
      return { allowed: false, retryAfterMs };
    }
    prev.push(now);
    this.rateMap.set(key, prev);
    return { allowed: true, retryAfterMs: 0 };
  }

  isRedisConnected(): boolean {
    return false;
  }

  async close(): Promise<void> {
    this.handlers.clear();
    this.rateMap.clear();
  }
}

export class RedisBroker implements PubSubBroker {
  private pub: Redis;
  private sub: Redis;
  private handlers = new Set<(event: RealtimeEvent) => void>();
  private ready = false;
  private memoryFallback = new MemoryBroker();

  constructor(redisUrl: string) {
    this.pub = new Redis(redisUrl, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true,
    });
    this.sub = new Redis(redisUrl, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true,
    });

    this.pub.on('ready', () => {
      this.ready = true;
    });
    this.pub.on('error', () => {
      this.ready = false;
    });
    this.sub.on('error', () => {
      this.ready = false;
    });

    this.sub.on('message', (_channel, message) => {
      try {
        const parsed = JSON.parse(message) as RealtimeEvent;
        for (const h of this.handlers) {
          h(parsed);
        }
      } catch {
        // ignore malformed message
      }
    });
  }

  async init(): Promise<boolean> {
    try {
      await Promise.all([this.pub.connect(), this.sub.connect()]);
      await this.sub.subscribe(CHANNEL);
      this.ready = true;
      return true;
    } catch {
      this.ready = false;
      return false;
    }
  }

  async publish(event: RealtimeEvent): Promise<void> {
    if (!this.ready) {
      await this.memoryFallback.publish(event);
      return;
    }
    await this.pub.publish(CHANNEL, JSON.stringify(event));
  }

  subscribe(handler: (event: RealtimeEvent) => void): () => void {
    this.handlers.add(handler);
    const unsubMem = this.memoryFallback.subscribe(handler);
    return () => {
      this.handlers.delete(handler);
      unsubMem();
    };
  }

  async acquireLeaderLease(key: string, instanceId: string, ttlMs: number): Promise<boolean> {
    if (!this.ready) return true;
    try {
      const lua = `
        local cur = redis.call("GET", KEYS[1])
        if cur == false or cur == ARGV[1] then
          redis.call("SET", KEYS[1], ARGV[1], "PX", ARGV[2])
          return 1
        end
        return 0
      `;
      const res = await this.pub.eval(lua, 1, key, instanceId, String(ttlMs));
      return Number(res) === 1;
    } catch {
      return false;
    }
  }

  async checkRateLimit(
    key: string,
    maxRequests: number,
    windowMs: number,
  ): Promise<{ allowed: boolean; retryAfterMs: number }> {
    if (!this.ready) {
      return this.memoryFallback.checkRateLimit(key, maxRequests, windowMs);
    }
    const now = Date.now();
    const cutoff = now - windowMs;
    const member = `${now}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      const tx = this.pub.multi();
      tx.zremrangebyscore(key, 0, cutoff);
      tx.zcard(key);
      tx.zrange(key, 0, 0, 'WITHSCORES');
      const results = await tx.exec();
      const count = Number(results?.[1]?.[1] ?? 0);
      if (count >= maxRequests) {
        const oldestScore = Number((results?.[2]?.[1] as string[] | undefined)?.[1] ?? now);
        return { allowed: false, retryAfterMs: Math.max(100, oldestScore + windowMs - now) };
      }
      await this.pub.zadd(key, now, member);
      await this.pub.pexpire(key, windowMs + 1000);
      return { allowed: true, retryAfterMs: 0 };
    } catch {
      return this.memoryFallback.checkRateLimit(key, maxRequests, windowMs);
    }
  }

  isRedisConnected(): boolean {
    return this.ready;
  }

  async close(): Promise<void> {
    this.handlers.clear();
    await this.memoryFallback.close();
    await Promise.allSettled([this.sub.quit(), this.pub.quit()]);
  }
}

export async function createBroker(redisUrl: string | null): Promise<PubSubBroker> {
  if (!redisUrl) {
    return new MemoryBroker();
  }
  const broker = new RedisBroker(redisUrl);
  const ok = await broker.init();
  if (!ok) {
    await broker.close();
    return new MemoryBroker();
  }
  return broker;
}
