import { NextRequest, NextResponse } from 'next/server';
import {
  buildSessionCookieHeader,
  isAuthenticatedRequest,
  verifyOrigin,
} from '@/lib/auth';

export async function GET(req: NextRequest) {
  return NextResponse.json({ authenticated: isAuthenticatedRequest(req) });
}

export async function POST(req: NextRequest) {
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }
  const res = NextResponse.json({ ok: true });
  res.headers.append('Set-Cookie', buildSessionCookieHeader(req, '', 0));
  return res;
}
