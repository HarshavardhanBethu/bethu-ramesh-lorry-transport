import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db/index.js';

export interface AuthUser {
  id: number;
  username: string;
  fullName: string;
  role: 'owner' | 'driver';
  driverId: number | null;
  vehicleId: number | null;
  vehicleReg: string | null;
  preferredLanguage: 'en' | 'te';
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

interface TokenPayload {
  sub: number;
  role: 'owner' | 'driver';
  tv: number;
}

export const AUTH_COOKIE_NAME = 'brlt_session';

export function signSessionToken(userId: number, role: 'owner' | 'driver', tokenVersion: number): string {
  return jwt.sign(
    { sub: userId, role, tv: tokenVersion } satisfies TokenPayload,
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'] }
  );
}

export function setAuthCookie(res: Response, token: string): void {
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: config.isProd,
    sameSite: config.isProd ? 'none' : 'lax',
    maxAge: 12 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearAuthCookie(res: Response): void {
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    secure: config.isProd,
    sameSite: config.isProd ? 'none' : 'lax',
    path: '/',
  });
}

export function extractToken(req: Request): string | null {
  const cookieToken = req.cookies?.[AUTH_COOKIE_NAME];
  if (cookieToken && typeof cookieToken === 'string') return cookieToken;
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const token = extractToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    let decoded: TokenPayload;
    try {
      decoded = jwt.verify(token, config.jwtSecret) as unknown as TokenPayload;
    } catch {
      res.status(401).json({ error: 'Invalid or expired session' });
      return;
    }

    const result = await query<{
      id: number;
      username: string;
      full_name: string;
      role: 'owner' | 'driver';
      is_active: boolean;
      token_version: number;
      preferred_language: 'en' | 'te';
      driver_id: number | null;
      vehicle_id: number | null;
      registration_number: string | null;
    }>(
      `SELECT u.id, u.username, u.full_name, u.role, u.is_active, u.token_version,
              u.preferred_language,
              d.id AS driver_id,
              d.assigned_vehicle_id AS vehicle_id,
              v.registration_number
       FROM users u
       LEFT JOIN drivers d ON d.user_id = u.id
       LEFT JOIN vehicles v ON v.id = d.assigned_vehicle_id
       WHERE u.id = $1`,
      [decoded.sub]
    );

    const row = result.rows[0];
    if (!row || !row.is_active || row.token_version !== decoded.tv) {
      res.status(401).json({ error: 'Session is no longer valid' });
      return;
    }

    req.user = {
      id: row.id,
      username: row.username,
      fullName: row.full_name,
      role: row.role,
      driverId: row.driver_id,
      vehicleId: row.vehicle_id,
      vehicleReg: row.registration_number,
      preferredLanguage: row.preferred_language || 'en',
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requireOwner(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (req.user.role !== 'owner') {
    res.status(403).json({ error: 'Forbidden: Owner permission required' });
    return;
  }
  next();
}
