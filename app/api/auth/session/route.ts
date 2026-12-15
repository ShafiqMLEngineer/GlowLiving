import { NextRequest, NextResponse } from 'next/server';
import {
  buildSessionCookieHeader,
  getExpectedAdminEmail,
  isAdminPasswordConfigured,
  isAuthenticatedRequest,
  isEnvPasswordLocked,
  verifyOrigin,
} from '@/lib/auth';

export async function GET(req: NextRequest) {
  const authenticated = isAuthenticatedRequest(req);
  return NextResponse.json({
    authenticated,
    passwordConfigured: isAdminPasswordConfigured(),
    envPasswordLocked: isEnvPasswordLocked(),
    ...(authenticated ? { email: getExpectedAdminEmail() } : {}),
  });
}

export async function POST(req: NextRequest) {
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }
  const res = NextResponse.json({ ok: true });
  res.headers.append('Set-Cookie', buildSessionCookieHeader(req, '', 0));
  return res;
}
