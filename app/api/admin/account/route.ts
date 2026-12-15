import { NextRequest, NextResponse } from 'next/server';
import {
  getExpectedAdminUsername,
  hashPasswordWithSalt,
  isAuthenticatedRequest,
  isEnvPasswordLocked,
  verifyAdminCredentials,
  verifyOrigin,
} from '@/lib/auth';
import { readDb, writeDb } from '@/lib/db';

export async function POST(req: NextRequest) {
  if (!isAuthenticatedRequest(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  if (isEnvPasswordLocked()) {
    return NextResponse.json(
      { error: 'Password is managed by ADMIN_PASSWORD environment variable.' },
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

    if (newPassword.length < 8) {
      return NextResponse.json(
        { error: 'New password must be at least 8 characters long.' },
        { status: 400 }
      );
    }

    const db = await readDb();
    const adminEmail = getExpectedAdminUsername();
    if (!verifyAdminCredentials(adminEmail, currentPassword, db.adminAuth)) {
      return NextResponse.json({ error: 'Current password is incorrect.' }, { status: 401 });
    }

    const { passwordHash, passwordSalt } = hashPasswordWithSalt(newPassword);
    db.adminAuth = {
      passwordHash,
      passwordSalt,
      updatedAt: new Date().toISOString(),
    };
    await writeDb(db);

    return NextResponse.json({ ok: true, updatedAt: db.adminAuth.updatedAt });
  } catch {
    return NextResponse.json({ error: 'Failed to update admin password.' }, { status: 500 });
  }
}
