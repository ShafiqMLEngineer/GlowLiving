import crypto from 'crypto';
import { cookies } from 'next/headers';
import { NextRequest } from 'next/server';
import { AdminAuthRecord } from '@/types/blog';

const COOKIE_NAME = 'bb_admin_session';
const DEFAULT_SALT = 'bb_admin_salt_2026';
const DEFAULT_PASSWORD_HASH =
  'fda3359387ed6163647ae86b43286447fb683128099874dcc9b8e18c24e838e23f15a9492be7a232327e4bcea331e7a7d8f9fe58e9f0152e2f515e36a1495ffe';

const globalForAuth = globalThis as unknown as {
  bbSessionSecret?: string;
};

function getSessionSecret(): string {
  if (process.env.ADMIN_SESSION_SECRET && process.env.ADMIN_SESSION_SECRET.trim().length >= 16) {
    return process.env.ADMIN_SESSION_SECRET.trim();
  }
  if (!globalForAuth.bbSessionSecret) {
    globalForAuth.bbSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalForAuth.bbSessionSecret;
}

export function getExpectedAdminUsername(): string {
  return ((process.env.ADMIN_USERNAME || '').trim() || 'Zsham433@gmail.com').toLowerCase();
}

export function isEnvPasswordLocked(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length > 0);
}

export function hashPasswordWithSalt(password: string, salt?: string): {
  passwordHash: string;
  passwordSalt: string;
} {
  const passwordSalt = salt || crypto.randomBytes(16).toString('hex');
  const passwordHash = crypto.scryptSync(password, passwordSalt, 64).toString('hex');
  return { passwordHash, passwordSalt };
}

export function verifyAdminCredentials(
  username: string,
  password: string,
  storedAuth?: AdminAuthRecord
): boolean {
  const expectedUser = getExpectedAdminUsername();
  const userBuf = Buffer.from(username.trim().toLowerCase(), 'utf8');
  const expectedUserBuf = Buffer.from(expectedUser, 'utf8');
  if (userBuf.length !== expectedUserBuf.length || !crypto.timingSafeEqual(userBuf, expectedUserBuf)) {
    return false;
  }

  const envPass = process.env.ADMIN_PASSWORD;
  if (envPass && envPass.length > 0) {
    const passHash = crypto.scryptSync(password, DEFAULT_SALT, 64);
    const expectedHash = crypto.scryptSync(envPass, DEFAULT_SALT, 64);
    return crypto.timingSafeEqual(passHash, expectedHash);
  }

  if (storedAuth?.passwordHash && storedAuth?.passwordSalt) {
    const submittedHash = crypto.scryptSync(password, storedAuth.passwordSalt, 64);
    const storedBuf = Buffer.from(storedAuth.passwordHash, 'hex');
    if (submittedHash.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(submittedHash, storedBuf);
  }

  const submittedHash = crypto.scryptSync(password, DEFAULT_SALT, 64);
  const storedHash = Buffer.from(DEFAULT_PASSWORD_HASH, 'hex');
  return crypto.timingSafeEqual(submittedHash, storedHash);
}

export function createSessionToken(username: string): string {
  const payload = {
    u: username,
    exp: Date.now() + 24 * 60 * 60 * 1000,
    n: crypto.randomBytes(8).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): boolean {
  if (!token || !token.includes('.')) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      u?: string;
      exp?: number;
    };
    if (!payload.exp || payload.exp < Date.now()) return false;
    return Boolean(payload.u);
  } catch {
    return false;
  }
}

export function verifyOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  const requestedWith = req.headers.get('x-requested-with');
  if (!origin) {
    return Boolean(requestedWith);
  }
  const forwardedHost = req.headers.get('x-forwarded-host');
  const directHost = req.headers.get('host');
  const candidateHosts = new Set<string>();
  if (forwardedHost) {
    for (const part of forwardedHost.split(',')) {
      const trimmed = part.trim();
      if (trimmed) candidateHosts.add(trimmed);
    }
  }
  if (directHost) candidateHosts.add(directHost.trim());

  if (candidateHosts.size === 0) return false;
  try {
    const parsed = new URL(origin);
    return candidateHosts.has(parsed.host);
  } catch {
    return false;
  }
}

export function buildSessionCookieHeader(req: NextRequest, token: string, maxAgeSeconds: number): string {
  const proto = req.headers.get('x-forwarded-proto') || req.nextUrl.protocol.replace(':', '');
  const isHttps = proto === 'https';
  if (isHttps) {
    return `${COOKIE_NAME}=${token}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=None; Partitioned`;
  }
  return `${COOKIE_NAME}=${token}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax`;
}

export function isAuthenticatedRequest(req: NextRequest): boolean {
  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearerToken = authHeader.slice(7).trim();
    if (verifySessionToken(bearerToken)) return true;
  }
  const cookieToken = req.cookies.get(COOKIE_NAME)?.value;
  return verifySessionToken(cookieToken);
}

export function isAuthenticatedServerCookies(): boolean {
  try {
    const cookieStore = cookies();
    const token = cookieStore.get(COOKIE_NAME)?.value;
    return verifySessionToken(token);
  } catch {
    return false;
  }
}

export const SESSION_COOKIE_NAME = COOKIE_NAME;
