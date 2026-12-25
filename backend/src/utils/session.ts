import type { Request, Response } from 'express';
import { query } from './database';

export const SESSION_COOKIE = 'crm_session';
const SESSION_MS = 8 * 60 * 60 * 1000;

const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict' as const,
  path: '/'
});

export const setSessionCookie = (res: Response, token: string) =>
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: SESSION_MS });

export const clearSessionCookie = (res: Response) => res.clearCookie(SESSION_COOKIE, cookieOptions());

export const tokenFromCookieHeader = (header?: string): string | null => {
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === SESSION_COOKIE) {
      return part.slice(index + 1).trim() || null;
    }
  }
  return null;
};

export const tokenFromRequest = (req: Request): string | null => {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7);
  return tokenFromCookieHeader(req.headers.cookie);
};

const CACHE_MS = 30_000;
const versions = new Map<string, { version: number | null; expiresAt: number }>();

// Returns null when the user no longer exists.
const currentSessionVersion = async (userId: string): Promise<number | null> => {
  const cached = versions.get(userId);
  if (cached && cached.expiresAt > Date.now()) return cached.version;
  const result = await query('SELECT session_version FROM users WHERE id = $1', [userId]);
  const version = result.rows[0] ? Number(result.rows[0].session_version || 0) : null;
  versions.set(userId, { version, expiresAt: Date.now() + CACHE_MS });
  return version;
};

export const isSessionCurrent = async (decoded: any): Promise<boolean> => {
  if (!process.env.DATABASE_URL) return true; // in-memory development database
  return (await currentSessionVersion(String(decoded.id))) === Number(decoded.sv || 0);
};

export const forgetSessionVersion = (userId: string) => versions.delete(String(userId));
