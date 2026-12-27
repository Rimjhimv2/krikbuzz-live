import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { PublicUser, UserRecord, UserRole } from '../db/types.js';

export interface AuthenticatedRequest extends Request {
  user?: PublicUser;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
}

export function signToken(user: PublicUser, jwtSecret: string): string {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
    jwtSecret,
    { expiresIn: '7d' },
  );
}

export function verifyToken(token: string, jwtSecret: string): PublicUser | null {
  try {
    const decoded = jwt.verify(token, jwtSecret) as jwt.JwtPayload;
    if (!decoded || typeof decoded.sub !== 'string' || typeof decoded.role !== 'string') {
      return null;
    }
    return {
      id: decoded.sub,
      email: String(decoded.email || ''),
      name: String(decoded.name || ''),
      role: decoded.role as UserRole,
    };
  } catch {
    return null;
  }
}

export function createAuthMiddleware(jwtSecret: string) {
  const extractBearer = (req: Request): string | null => {
    const header = req.headers.authorization;
    if (!header) return null;
    const [scheme, token] = header.split(' ');
    if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) return null;
    return token.trim();
  };

  const requireAuth = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required (Bearer token missing)' });
      return;
    }
    const user = verifyToken(token, jwtSecret);
    if (!user) {
      res.status(401).json({ error: 'Invalid or expired authentication token' });
      return;
    }
    req.user = user;
    next();
  };

  const requireAdmin = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    requireAuth(req, res, () => {
      if (req.user?.role !== 'admin') {
        res.status(403).json({ error: 'Forbidden: admin role required' });
        return;
      }
      next();
    });
  };

  return { requireAuth, requireAdmin };
}
