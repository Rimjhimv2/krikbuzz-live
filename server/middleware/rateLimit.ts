import type { NextFunction, Response } from 'express';
import type { PubSubBroker } from '../realtime/pubsub.js';
import type { AuthenticatedRequest } from './auth.js';

export function createUserRateLimiter(broker: PubSubBroker, maxRequests: number, windowMs: number, prefix: string) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const keyPart = req.user?.id || req.ip || 'anon';
    const key = `rl:${prefix}:${keyPart}`;
    const result = await broker.checkRateLimit(key, maxRequests, windowMs);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(Math.ceil(result.retryAfterMs / 1000)));
      res.status(429).json({
        error: `Rate limit exceeded: maximum ${maxRequests} messages per ${Math.round(windowMs / 1000)} seconds`,
        retryAfterMs: result.retryAfterMs,
      });
      return;
    }
    next();
  };
}
