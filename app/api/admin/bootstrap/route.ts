import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedAdminBootstrap } from '@/lib/adminBootstrap';
import { isAuthenticatedRequest } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const payload = await getAuthenticatedAdminBootstrap();
    return NextResponse.json(payload);
  } catch {
    return NextResponse.json({ error: 'Failed to load admin bootstrap data.' }, { status: 500 });
  }
}
