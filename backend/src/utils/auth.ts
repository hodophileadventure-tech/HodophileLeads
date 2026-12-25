import jwt, { SignOptions } from 'jsonwebtoken';
import bcryptjs from 'bcryptjs';
import { randomBytes } from 'crypto';

const resolveJwtSecret = (): string => {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV !== 'production') return 'super-secret-key';
  // A known default would let anyone forge an admin session.
  console.error('[AUTH] JWT_SECRET is not set. Using a random secret, so everyone is signed out on each restart.');
  return randomBytes(48).toString('hex');
};
const JWT_SECRET: string = resolveJwtSecret();
const JWT_EXPIRY: string = process.env.JWT_EXPIRY || '8h';

export const generateToken = (payload: any, expiresIn?: string | number): string => {
  const options: SignOptions = {};
  options.expiresIn = expiresIn || (JWT_EXPIRY as any);
  return jwt.sign(payload, JWT_SECRET, options);
};

export const verifyToken = (token: string): any => {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch (error) {
    return null;
  }
};

export const hashPassword = async (password: string): Promise<string> => {
  return await bcryptjs.hash(password, 10);
};

export const comparePassword = async (password: string, hash: string): Promise<boolean> => {
  return await bcryptjs.compare(password, hash);
};

export const generateBookingReference = (): string => {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).substring(2, 8).toUpperCase();
  return `TRX-${timestamp}-${random}`;
};
