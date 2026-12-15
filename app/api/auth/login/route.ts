import { NextRequest, NextResponse } from 'next/server';
import {
  buildSessionCookieHeader,
  checkAuthRateLimit,
  clearAuthRateLimit,
  createSessionToken,
  getExpectedAdminEmail,
  isAdminPasswordConfigured,
  recordAuthFailure,
  verifyAdminCredentials,
  verifyOrigin,
} from '@/lib/auth';

export async function POST(req: NextRequest) {
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const rateLimit = checkAuthRateLimit(req);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: `Too many sign-in attempts. Please wait ${rateLimit.retryAfterSeconds} seconds.` },
      { status: 429, headers: { 'Retry-After': String(rateLimit.retryAfterSeconds) } }
    );
  }

  if (!isAdminPasswordConfigured()) {
    return NextResponse.json(
      { error: 'Admin password is not configured yet. Complete initial setup first.' },
      { status: 428 }
    );
  }

  try {
    const body = (await req.json()) as { email?: string; username?: string; password?: string };
    const email = (body.email || body.username || '').trim();
    const password = body.password || '';

    if (!email || !password) {
      return NextResponse.json(
        { error: 'Email and password are required.' },
        { status: 400 }
      );
    }

    if (!verifyAdminCredentials(email, password)) {
      recordAuthFailure(req);
      return NextResponse.json(
        { error: 'Invalid email or password.' },
        { status: 401 }
      );
    }

    clearAuthRateLimit(req);
    const expectedEmail = getExpectedAdminEmail();
    const token = createSessionToken(expectedEmail);
    const res = NextResponse.json({ ok: true, token, email: expectedEmail });
    res.headers.append('Set-Cookie', buildSessionCookieHeader(req, token, 86400));
    return res;
  } catch {
    return NextResponse.json({ error: 'Login failed.' }, { status: 500 });
  }
}
