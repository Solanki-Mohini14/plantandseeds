import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { db } from '../utils/dbRepository.ts';

const JWT_SECRET = process.env.JWT_SECRET || 'greenroots_botanical_dev_secret_change_in_prod';

export interface AuthRequest extends Request {
  user?: {
    _id: string;
    name: string;
    email: string;
    role: 'customer' | 'admin';
  };
}

export function signAuthToken(user: { _id: string; email: string; role: string }) {
  return jwt.sign(
    { id: String(user._id), email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

export function setAuthCookie(res: Response, token: string) {
  res.cookie('gr_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function extractToken(req: Request): string | null {
  if (req.cookies?.gr_token) return req.cookies.gr_token;
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7);
  }
  return null;
}

export async function protect(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ success: false, message: 'Please sign in to continue.' });
    }
    const decoded = jwt.verify(token, JWT_SECRET) as { id: string; email: string; role: string };
    const user = await db.findUserById(decoded.id);
    if (!user) {
      return res.status(401).json({ success: false, message: 'Account not found or session expired.' });
    }
    req.user = {
      _id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
    };
    next();
  } catch {
    return res.status(401).json({ success: false, message: 'Invalid or expired session.' });
  }
}

export async function optionalAuth(req: AuthRequest, _res: Response, next: NextFunction) {
  try {
    const token = extractToken(req);
    if (token) {
      const decoded = jwt.verify(token, JWT_SECRET) as { id: string };
      const user = await db.findUserById(decoded.id);
      if (user) {
        req.user = {
          _id: String(user._id),
          name: user.name,
          email: user.email,
          role: user.role,
        };
      }
    }
  } catch {
    // Ignore invalid optional token
  }
  next();
}

export function adminOnly(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ success: false, message: 'Administrator access required.' });
  }
  next();
}
