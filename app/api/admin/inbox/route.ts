import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticatedRequest, verifyOrigin } from '@/lib/auth';
import { readDb, writeDb } from '@/lib/db';

export async function DELETE(req: NextRequest) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  try {
    const type = req.nextUrl.searchParams.get('type') || '';
    const id = req.nextUrl.searchParams.get('id') || '';
    const db = await readDb();

    if (type === 'message' && id) {
      db.contactMessages = (db.contactMessages || []).filter((m) => m.id !== id);
      await writeDb(db);
      revalidatePath('/', 'layout');
      return NextResponse.json({ ok: true, contactMessages: db.contactMessages });
    }

    if (type === 'subscriber' && id) {
      const lower = id.toLowerCase();
      db.newsletterSubscribers = (db.newsletterSubscribers || []).filter(
        (email) => email.toLowerCase() !== lower
      );
      await writeDb(db);
      revalidatePath('/', 'layout');
      return NextResponse.json({ ok: true, newsletterSubscribers: db.newsletterSubscribers });
    }

    return NextResponse.json({ error: 'Valid type and id are required.' }, { status: 400 });
  } catch {
    return NextResponse.json({ error: 'Failed to delete item.' }, { status: 500 });
  }
}
