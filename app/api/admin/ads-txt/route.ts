import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticatedRequest, verifyOrigin } from '@/lib/auth';
import { readAdsTxt, writeAdsTxt } from '@/lib/db';

export async function GET(req: NextRequest) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const content = await readAdsTxt();
  return NextResponse.json({ content });
}

export async function PUT(req: NextRequest) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as { content?: string };
    const content = typeof body.content === 'string' ? body.content : '';
    if (content.length > 50000) {
      return NextResponse.json({ error: 'ads.txt is too large.' }, { status: 400 });
    }
    await writeAdsTxt(content);
    return NextResponse.json({ ok: true, content });
  } catch {
    return NextResponse.json({ error: 'Failed to update ads.txt.' }, { status: 500 });
  }
}
