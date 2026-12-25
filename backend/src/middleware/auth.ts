import { Request, Response, NextFunction } from 'express';
import { verifyToken } from '../utils/auth';
import { query } from '../utils/database';
import { isSessionCurrent, tokenFromRequest } from '../utils/session';

export interface AuthenticatedRequest extends Request {
  user?: any;
  query: Record<string, any>;
  params: Record<string, any>;
  body: any;
}

export const authMiddleware = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const token = tokenFromRequest(req);
    if (!token) {
      return res.status(401).json({ message: 'Please sign in' });
    }

    const decoded = verifyToken(token);
    if (!decoded || !(await isSessionCurrent(decoded))) {
      return res.status(401).json({ message: 'Your session has ended. Please sign in again.' });
    }

    req.user = decoded;
    next();
  } catch (error) {
    next(error);
  }
};

export const validateUserExists = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({ message: 'User not authenticated' });
    }

    const result = await query('SELECT id FROM users WHERE id = $1', [req.user.id]);
    if (!result.rows.length) {
      return res.status(401).json({ message: 'User has been deleted. Please log in again.' });
    }

    next();
  } catch (err) {
    next(err);
  }
};

export const roleMiddleware = (allowedRoles: string[]) => {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const role = String(req.user?.role || '').toLowerCase().replace(/\s+/g, '_');
    const normalizedRole = role === 'quality_assurance' ? 'qa' : role;
    if (!req.user || !allowedRoles.includes(normalizedRole)) {
      return res.status(403).json({ message: 'Insufficient permissions' });
    }
    next();
  };
};

export const errorHandler = (err: any, req: Request, res: Response, next: NextFunction) => {
  const safeMessage = String(err?.message || 'Internal server error')
    .replace(/(\b(?:password|phone|mobile|token|authorization)\b\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^,\s]+)/gi, '$1[Filtered]')
    .replace(/\+?\d[\d\s().-]{7,}\d/g, '[Filtered]');
  console.error('Error:', { name: err?.name, message: safeMessage, status: err?.status });

  if (err?.name === 'MulterError') {
    const message = err.code === 'LIMIT_FILE_SIZE'
      ? 'Screenshot is too large. Maximum size is 6 MB'
      : err.message || 'Screenshot upload failed';
    return res.status(400).json({ message });
  }

  if (err.name === 'ValidationError') {
    return res.status(400).json({ message: err.message });
  }

  // Postgres errors carry a 5-character code; their text names tables and columns.
  const isDatabaseError = !err.status && /^[0-9A-Z]{5}$/.test(String(err.code || ''));
  const hideDetail = isDatabaseError && process.env.NODE_ENV === 'production';
  res.status(err.status || 500).json({
    message: hideDetail ? 'Something went wrong. Please try again.' : err.message || 'Internal server error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
};
