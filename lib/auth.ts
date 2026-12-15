import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { cookies } from 'next/headers';
import { NextRequest } from 'next/server';
import { AdminAuthRecord } from '@/types/blog';

const COOKIE_NAME = 'bb_admin_session';
const DEFAULT_ADMIN_EMAIL = 'zsham433@gmail.com';
const DEFAULT_ENV_LOCAL_PATH = path.resolve(process.cwd(), '.env.local');
const MIN_ADMIN_PASSWORD_LENGTH = 10;
const MAX_ADMIN_PASSWORD_LENGTH = 128;

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_FAILURES = 10;

export interface ServerAdminAuthRecord extends AdminAuthRecord {
  email: string;
}

const globalForAuth = globalThis as unknown as {
  bbSessionSecret?: string;
  bbAuthFailures?: Map<string, { count: number; resetAt: number }>;
};

function parseDotEnvFile(filePath: string): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    if (!fs.existsSync(filePath)) return out;
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      out[key] = val;
    }
  } catch {
    // Ignore unreadable local env file
  }
  return out;
}

function getEnvValue(key: string, envFilePath: string = DEFAULT_ENV_LOCAL_PATH): string {
  const fromProcess = process.env[key];
  if (typeof fromProcess === 'string' && fromProcess.length > 0) {
    return fromProcess;
  }
  const fromLocal = parseDotEnvFile(envFilePath)[key];
  return typeof fromLocal === 'string' ? fromLocal : '';
}

function getSessionSecret(envFilePath: string = DEFAULT_ENV_LOCAL_PATH): string {
  const configured = getEnvValue('ADMIN_SESSION_SECRET', envFilePath).trim();
  if (configured.length >= 16) {
    return configured;
  }
  if (!globalForAuth.bbSessionSecret) {
    globalForAuth.bbSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalForAuth.bbSessionSecret;
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getExpectedAdminEmail(envFilePath: string = DEFAULT_ENV_LOCAL_PATH): string {
  const configured = (
    getEnvValue('ADMIN_EMAIL', envFilePath) || getEnvValue('ADMIN_USERNAME', envFilePath)
  ).trim();
  return (configured || DEFAULT_ADMIN_EMAIL).toLowerCase();
}

export function getExpectedAdminUsername(): string {
  return getExpectedAdminEmail();
}

export function isEnvPasswordLocked(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length > 0);
}

export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.length < MIN_ADMIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters long.`;
  }
  if (password.length > MAX_ADMIN_PASSWORD_LENGTH) {
    return `Password must be ${MAX_ADMIN_PASSWORD_LENGTH} characters or fewer.`;
  }
  return null;
}

export function hashPasswordWithSalt(
  password: string,
  salt?: string
): {
  passwordHash: string;
  passwordSalt: string;
} {
  const passwordSalt = salt || crypto.randomBytes(16).toString('hex');
  const passwordHash = crypto.scryptSync(password, passwordSalt, 64).toString('hex');
  return { passwordHash, passwordSalt };
}

export function readServerAdminAuthRecord(
  envFilePath: string = DEFAULT_ENV_LOCAL_PATH
): ServerAdminAuthRecord | null {
  const localEnv = parseDotEnvFile(envFilePath);
  const passwordHash = (localEnv.ADMIN_PASSWORD_HASH || process.env.ADMIN_PASSWORD_HASH || '').trim();
  const passwordSalt = (localEnv.ADMIN_PASSWORD_SALT || process.env.ADMIN_PASSWORD_SALT || '').trim();
  if (passwordHash.length !== 128 || passwordSalt.length < 16) {
    return null;
  }
  return {
    email: getExpectedAdminEmail(envFilePath),
    passwordHash,
    passwordSalt,
    updatedAt: localEnv.ADMIN_PASSWORD_UPDATED_AT || new Date().toISOString(),
  };
}

export function writeServerAdminAuthRecord(
  record: ServerAdminAuthRecord,
  envFilePath: string = DEFAULT_ENV_LOCAL_PATH
): void {
  const existing = parseDotEnvFile(envFilePath);
  const sessionSecret =
    existing.ADMIN_SESSION_SECRET ||
    (process.env.ADMIN_SESSION_SECRET && process.env.ADMIN_SESSION_SECRET.trim().length >= 16
      ? process.env.ADMIN_SESSION_SECRET.trim()
      : getSessionSecret(envFilePath));

  const merged: Record<string, string> = {
    ...existing,
    ADMIN_EMAIL: record.email.trim().toLowerCase(),
    ADMIN_PASSWORD_SALT: record.passwordSalt,
    ADMIN_PASSWORD_HASH: record.passwordHash,
    ADMIN_PASSWORD_UPDATED_AT: record.updatedAt,
    ADMIN_SESSION_SECRET: sessionSecret,
  };

  // Ensure plaintext ADMIN_PASSWORD is never persisted to disk
  delete merged.ADMIN_PASSWORD;

  const lines = Object.entries(merged).map(([k, v]) => `${k}=${v}`);
  const dir = path.dirname(envFilePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${envFilePath}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, `${lines.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, envFilePath);

  if (envFilePath === DEFAULT_ENV_LOCAL_PATH) {
    process.env.ADMIN_EMAIL = merged.ADMIN_EMAIL;
    process.env.ADMIN_PASSWORD_SALT = merged.ADMIN_PASSWORD_SALT;
    process.env.ADMIN_PASSWORD_HASH = merged.ADMIN_PASSWORD_HASH;
    process.env.ADMIN_SESSION_SECRET = merged.ADMIN_SESSION_SECRET;
  }
}

export function isAdminPasswordConfigured(envFilePath: string = DEFAULT_ENV_LOCAL_PATH): boolean {
  if (isEnvPasswordLocked()) return true;
  return Boolean(readServerAdminAuthRecord(envFilePath));
}

export function verifyAdminCredentials(
  emailOrUsername: string,
  password: string,
  storedAuth?: AdminAuthRecord | null,
  envFilePath: string = DEFAULT_ENV_LOCAL_PATH
): boolean {
  const expectedEmail = getExpectedAdminEmail(envFilePath);
  const normalizedInputEmail = (emailOrUsername || '').trim().toLowerCase();
  if (!normalizedInputEmail || !password) return false;
  if (!safeEqualStrings(normalizedInputEmail, expectedEmail)) {
    return false;
  }

  const envPass = process.env.ADMIN_PASSWORD;
  if (envPass && envPass.length > 0) {
    const ephemeralSalt = crypto.randomBytes(16).toString('hex');
    const passHash = crypto.scryptSync(password, ephemeralSalt, 64);
    const expectedHash = crypto.scryptSync(envPass, ephemeralSalt, 64);
    return crypto.timingSafeEqual(passHash, expectedHash);
  }

  const record = storedAuth ?? readServerAdminAuthRecord(envFilePath);
  if (!record?.passwordHash || !record?.passwordSalt) {
    return false;
  }

  try {
    const submittedHash = crypto.scryptSync(password, record.passwordSalt, 64);
    const storedBuf = Buffer.from(record.passwordHash, 'hex');
    if (submittedHash.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(submittedHash, storedBuf);
  } catch {
    return false;
  }
}

function getRateLimitKey(req: NextRequest): string {
  const forwardedFor = req.headers.get('x-forwarded-for') || '';
  const firstIp = forwardedFor.split(',')[0]?.trim();
  const realIp = req.headers.get('x-real-ip')?.trim();
  return firstIp || realIp || 'global';
}

export function checkAuthRateLimit(req: NextRequest): { allowed: boolean; retryAfterSeconds: number } {
  if (!globalForAuth.bbAuthFailures) {
    globalForAuth.bbAuthFailures = new Map();
  }
  const key = getRateLimitKey(req);
  const entry = globalForAuth.bbAuthFailures.get(key);
  const now = Date.now();
  if (!entry || entry.resetAt <= now) {
    if (entry) globalForAuth.bbAuthFailures.delete(key);
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (entry.count >= RATE_LIMIT_MAX_FAILURES) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordAuthFailure(req: NextRequest): void {
  if (!globalForAuth.bbAuthFailures) {
    globalForAuth.bbAuthFailures = new Map();
  }
  const key = getRateLimitKey(req);
  const now = Date.now();
  const current = globalForAuth.bbAuthFailures.get(key);
  if (!current || current.resetAt <= now) {
    globalForAuth.bbAuthFailures.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
  } else {
    current.count += 1;
  }
}

export function clearAuthRateLimit(req: NextRequest): void {
  globalForAuth.bbAuthFailures?.delete(getRateLimitKey(req));
}

export function createSessionToken(email: string): string {
  const payload = {
    u: email.trim().toLowerCase(),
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
  if (!safeEqualStrings(sig, expectedSig)) {
    return false;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      u?: string;
      exp?: number;
    };
    if (!payload.exp || payload.exp < Date.now() || typeof payload.u !== 'string') {
      return false;
    }
    return safeEqualStrings(payload.u.trim().toLowerCase(), getExpectedAdminEmail());
  } catch {
    return false;
  }
}

function addCandidateHostFromUrl(candidateHosts: Set<string>, rawUrl: string | undefined) {
  if (!rawUrl || !rawUrl.trim()) return;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.host) {
      candidateHosts.add(parsed.host.toLowerCase());
      if (parsed.host.startsWith('ais-dev-')) {
        candidateHosts.add(parsed.host.replace(/^ais-dev-/, 'ais-pre-').toLowerCase());
      }
    }
  } catch {
    // Ignore invalid URL env values
  }
}

export function verifyOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  const requestedWith = req.headers.get('x-requested-with');
  if (!origin) {
    return Boolean(requestedWith);
  }

  const candidateHosts = new Set<string>();
  const forwardedHost = req.headers.get('x-forwarded-host');
  const directHost = req.headers.get('host');

  if (forwardedHost) {
    for (const part of forwardedHost.split(',')) {
      const trimmed = part.trim().toLowerCase();
      if (trimmed) candidateHosts.add(trimmed);
    }
  }
  if (directHost) candidateHosts.add(directHost.trim().toLowerCase());
  if (req.nextUrl?.host) candidateHosts.add(req.nextUrl.host.toLowerCase());

  addCandidateHostFromUrl(candidateHosts, process.env.APP_URL);
  addCandidateHostFromUrl(candidateHosts, process.env.NEXT_PUBLIC_SITE_URL);

  if (candidateHosts.size === 0) return false;
  try {
    const parsedOrigin = new URL(origin);
    return candidateHosts.has(parsedOrigin.host.toLowerCase());
  } catch {
    return false;
  }
}

export function buildSessionCookieHeader(req: NextRequest, token: string, maxAgeSeconds: number): string {
  const proto = req.headers.get('x-forwarded-proto') || req.nextUrl.protocol.replace(':', '');
  const isHttps = proto === 'https' || (req.headers.get('origin') || '').startsWith('https://');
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
export const ADMIN_PASSWORD_MIN_LENGTH = MIN_ADMIN_PASSWORD_LENGTH;
