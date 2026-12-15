import { cookies } from 'next/headers';
import { NextRequest } from 'next/server';
import firebaseConfig from '../firebase-applet-config.json';
import { getConfiguredAdminEmail, isConfiguredAdminEmail } from '@/lib/adminConfig';

const COOKIE_NAME = 'bb_admin_session';

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_FAILURES = 10;

const globalForAuth = globalThis as unknown as {
  bbAuthFailures?: Map<string, { count: number; resetAt: number }>;
};

export interface VerifiedFirebaseAdmin {
  ok: true;
  uid: string;
  email: string;
  role: 'admin';
}

export interface FailedFirebaseAdmin {
  ok: false;
  reason: 'missing_token' | 'invalid_token' | 'unverified_email' | 'not_admin' | 'lookup_failed';
  email?: string;
}

export type FirebaseAdminVerificationResult = VerifiedFirebaseAdmin | FailedFirebaseAdmin;

export function getExpectedAdminEmail(): string {
  return getConfiguredAdminEmail();
}

export function getExpectedAdminUsername(): string {
  return getConfiguredAdminEmail();
}

export function isValidJwtShape(token: string | undefined | null): token is string {
  if (!token || typeof token !== 'string') return false;
  const trimmed = token.trim();
  if (trimmed.length < 40 || trimmed.length > 4096) return false;
  const parts = trimmed.split('.');
  return parts.length === 3 && parts.every((p) => p.length > 0 && /^[A-Za-z0-9\-_]+$/.test(p));
}

export async function verifyFirebaseIdToken(
  idToken: string | undefined | null,
  fetchImpl: typeof fetch = fetch
): Promise<FirebaseAdminVerificationResult> {
  if (!isValidJwtShape(idToken)) {
    return { ok: false, reason: 'missing_token' };
  }

  try {
    const lookupUrl = `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const lookupRes = await fetchImpl(lookupUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
      cache: 'no-store',
    });

    if (!lookupRes.ok) {
      return { ok: false, reason: 'invalid_token' };
    }

    const lookupData = (await lookupRes.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
      }>;
    };

    const userInfo = lookupData.users?.[0];
    if (!userInfo?.localId || !userInfo.email) {
      return { ok: false, reason: 'invalid_token' };
    }

    const uid = userInfo.localId;
    const email = userInfo.email.trim().toLowerCase();

    if (!userInfo.emailVerified) {
      return { ok: false, reason: 'unverified_email', email };
    }

    const firestoreDocBase = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;
    const userDocUrl = `${firestoreDocBase}/users/${encodeURIComponent(uid)}?key=${encodeURIComponent(firebaseConfig.apiKey)}`;

    const userDocRes = await fetchImpl(userDocUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${idToken}` },
      cache: 'no-store',
    });

    if (userDocRes.ok) {
      const docJson = (await userDocRes.json()) as {
        fields?: { role?: { stringValue?: string } };
      };
      const role = docJson.fields?.role?.stringValue;
      if (role === 'admin') {
        return { ok: true, uid, email, role: 'admin' };
      }
      return { ok: false, reason: 'not_admin', email };
    }

    if (isConfiguredAdminEmail(email)) {
      return { ok: true, uid, email, role: 'admin' };
    }

    const legacyAdminUrl = `${firestoreDocBase}/admins/${encodeURIComponent(uid)}?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const legacyAdminRes = await fetchImpl(legacyAdminUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${idToken}` },
      cache: 'no-store',
    });
    if (legacyAdminRes.ok) {
      return { ok: true, uid, email, role: 'admin' };
    }

    return { ok: false, reason: 'not_admin', email };
  } catch {
    return { ok: false, reason: 'lookup_failed' };
  }
}

export function extractAdminTokenFromRequest(req: NextRequest): string | null {
  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  const cookieToken = req.cookies.get(COOKIE_NAME)?.value;
  return cookieToken ? cookieToken.trim() : null;
}

export async function verifyAdminRequest(
  req: NextRequest,
  fetchImpl: typeof fetch = fetch
): Promise<FirebaseAdminVerificationResult> {
  const token = extractAdminTokenFromRequest(req);
  if (!token) {
    return { ok: false, reason: 'missing_token' };
  }
  return verifyFirebaseIdToken(token, fetchImpl);
}

export async function isAuthenticatedRequest(
  req: NextRequest,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  const result = await verifyAdminRequest(req, fetchImpl);
  return result.ok;
}

export async function isAuthenticatedServerCookies(
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  try {
    const cookieStore = cookies();
    const token = cookieStore.get(COOKIE_NAME)?.value;
    if (!token) return false;
    const result = await verifyFirebaseIdToken(token, fetchImpl);
    return result.ok;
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

export const SESSION_COOKIE_NAME = COOKIE_NAME;
