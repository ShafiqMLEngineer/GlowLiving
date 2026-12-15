import { NextRequest, NextResponse } from 'next/server';
import {
  buildSessionCookieHeader,
  createSessionToken,
  verifyAdminCredentials,
  verifyOrigin,
} from '@/lib/auth';
import { readDb } from '@/lib/db';

export async function POST(req: NextRequest) {
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as { username?: string; password?: string };
    const username = (body.username || '').trim();
    const password = body.password || '';
    const db = await readDb();

    if (!verifyAdminCredentials(username, password, db.adminAuth)) {
      return NextResponse.json(
        { error: 'Invalid username or password.' },
        { status: 401 }
      );
    }

    const token = createSessionToken(username);
    const res = NextResponse.json({ ok: true, token });
    res.headers.append('Set-Cookie', buildSessionCookieHeader(req, token, 86400));
    return res;
  } catch {
    return NextResponse.json({ error: 'Login failed.' }, { status: 500 });
  }
}
