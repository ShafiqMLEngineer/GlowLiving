import { NextRequest, NextResponse } from 'next/server';
import {
  buildSessionCookieHeader,
  checkAuthRateLimit,
  clearAuthRateLimit,
  createSessionToken,
  recordAuthFailure,
  setupInitialAdminCredentials,
  verifyOrigin,
} from '@/lib/auth';

export async function POST(req: NextRequest) {
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const rateLimit = checkAuthRateLimit(req);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: `Too many setup attempts. Please wait ${rateLimit.retryAfterSeconds} seconds.` },
      { status: 429, headers: { 'Retry-After': String(rateLimit.retryAfterSeconds) } }
    );
  }

  try {
    const body = (await req.json()) as { email?: string; password?: string };
    const email = (body.email || '').trim();
    const password = body.password || '';

    if (!email || !password) {
      return NextResponse.json(
        { error: 'Administrator email and password are required.' },
        { status: 400 }
      );
    }

    const result = setupInitialAdminCredentials(email, password);
    if (!result.ok) {
      if (result.status === 403) {
        recordAuthFailure(req);
      }
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    clearAuthRateLimit(req);
    const token = createSessionToken(result.record.email);
    const res = NextResponse.json({ ok: true, token, email: result.record.email }, { status: 201 });
    res.headers.append('Set-Cookie', buildSessionCookieHeader(req, token, 86400));
    return res;
  } catch {
    return NextResponse.json({ error: 'Initial setup failed.' }, { status: 500 });
  }
}
