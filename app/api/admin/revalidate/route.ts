import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import {
  checkAuthRateLimit,
  clearAuthRateLimit,
  isAuthenticatedRequest,
  recordAuthFailure,
  verifyOrigin,
} from '@/lib/auth';
import { invalidatePublicFirestoreCache } from '@/lib/firestoreRest';
import { invalidateLocalDbCache } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const limit = checkAuthRateLimit(req);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many requests. Please try again later.' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } }
    );
  }

  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  if (!(await isAuthenticatedRequest(req))) {
    recordAuthFailure(req);
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  clearAuthRateLimit(req);
  invalidatePublicFirestoreCache();
  invalidateLocalDbCache();
  revalidatePath('/', 'layout');

  return NextResponse.json({ ok: true });
}
