import { NextRequest, NextResponse } from 'next/server';
import {
  buildSessionCookieHeader,
  extractAdminTokenFromRequest,
  getExpectedAdminEmail,
  verifyAdminRequest,
  verifyFirebaseIdToken,
  verifyOrigin,
} from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const result = await verifyAdminRequest(req);
  return NextResponse.json({
    authenticated: result.ok,
    expectedAdminEmail: getExpectedAdminEmail(),
    ...(result.ok ? { uid: result.uid, email: result.email, role: result.role } : { reason: result.reason }),
  });
}

export async function POST(req: NextRequest) {
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  let action: string | undefined;
  let bodyToken: string | undefined;
  try {
    const body = (await req.json()) as { action?: string; idToken?: string };
    action = body.action;
    bodyToken = body.idToken;
  } catch {
    // Empty body defaults to logout if no token header is present
  }

  const token = bodyToken || extractAdminTokenFromRequest(req);
  if (action === 'logout' || !token) {
    const res = NextResponse.json({ ok: true, authenticated: false });
    res.headers.append('Set-Cookie', buildSessionCookieHeader(req, '', 0));
    return res;
  }

  const verified = await verifyFirebaseIdToken(token);
  if (!verified.ok) {
    const status =
      verified.reason === 'lookup_failed'
        ? 503
        : verified.reason === 'not_admin' || verified.reason === 'unverified_email'
          ? 403
          : 401;
    return NextResponse.json({ error: status === 503 ? 'Service temporarily unavailable' : 'Unauthorized', reason: verified.reason }, { status });
  }

  const res = NextResponse.json({
    ok: true,
    authenticated: true,
    uid: verified.uid,
    email: verified.email,
    role: verified.role,
  });
  res.headers.append('Set-Cookie', buildSessionCookieHeader(req, token, 3600));
  return res;
}

export async function DELETE(req: NextRequest) {
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }
  const res = NextResponse.json({ ok: true, authenticated: false });
  res.headers.append('Set-Cookie', buildSessionCookieHeader(req, '', 0));
  return res;
}
