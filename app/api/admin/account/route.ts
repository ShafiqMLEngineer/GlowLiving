import { NextRequest, NextResponse } from 'next/server';
import {
  getExpectedAdminEmail,
  hashPasswordWithSalt,
  isAuthenticatedRequest,
  isEnvPasswordLocked,
  validatePasswordStrength,
  verifyAdminCredentials,
  verifyOrigin,
  writeServerAdminAuthRecord,
} from '@/lib/auth';

export async function POST(req: NextRequest) {
  if (!isAuthenticatedRequest(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  if (isEnvPasswordLocked()) {
    return NextResponse.json(
      { error: 'Password is managed by the ADMIN_PASSWORD environment variable.' },
      { status: 400 }
    );
  }

  try {
    const body = (await req.json()) as {
      currentPassword?: string;
      newPassword?: string;
    };
    const currentPassword = body.currentPassword || '';
    const newPassword = body.newPassword || '';

    const strengthError = validatePasswordStrength(newPassword);
    if (strengthError) {
      return NextResponse.json({ error: strengthError }, { status: 400 });
    }

    const adminEmail = getExpectedAdminEmail();
    if (!verifyAdminCredentials(adminEmail, currentPassword)) {
      return NextResponse.json({ error: 'Current password is incorrect.' }, { status: 401 });
    }

    const { passwordHash, passwordSalt } = hashPasswordWithSalt(newPassword);
    const updatedAt = new Date().toISOString();
    writeServerAdminAuthRecord({
      email: adminEmail,
      passwordHash,
      passwordSalt,
      updatedAt,
    });

    return NextResponse.json({ ok: true, updatedAt });
  } catch {
    return NextResponse.json({ error: 'Failed to update admin password.' }, { status: 500 });
  }
}
