import fs from 'fs';
import path from 'path';
import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import {
  getExpectedAdminUsername,
  isAuthenticatedRequest,
  isEnvPasswordLocked,
  verifyOrigin,
} from '@/lib/auth';
import { readAdsTxt, readDb, writeDb } from '@/lib/db';
import { SiteSettings } from '@/types/blog';

async function listMediaFiles(): Promise<string[]> {
  const results: string[] = [];
  for (const folder of ['uploads', 'images', 'assets/aistudio']) {
    const dir = path.resolve(process.cwd(), 'public', folder);
    if (!fs.existsSync(dir)) continue;
    const files = await fs.promises.readdir(dir);
    for (const file of files) {
      if (/\.(jpg|jpeg|png|webp|gif|svg|ico)$/i.test(file)) {
        results.push(`/${folder}/${file}`);
      }
    }
  }
  return results;
}

export async function GET(req: NextRequest) {
  if (!isAuthenticatedRequest(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const [db, adsTxt, mediaFiles] = await Promise.all([
      readDb(),
      readAdsTxt(),
      listMediaFiles(),
    ]);
    // Never leak password hash/salt to client
    const { adminAuth: _omit, ...safeDb } = db;
    return NextResponse.json({
      db: safeDb,
      adsTxt,
      mediaFiles,
      adminMeta: {
        email: getExpectedAdminUsername(),
        envPasswordLocked: isEnvPasswordLocked(),
      },
    });
  } catch {
    return NextResponse.json({ error: 'Failed to load database.' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  if (!isAuthenticatedRequest(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as { settings?: Partial<SiteSettings> };
    if (!body.settings) {
      return NextResponse.json({ error: 'Settings payload required.' }, { status: 400 });
    }

    const db = await readDb();
    const rawLogoSize = Number(body.settings.logoSize ?? db.settings.logoSize ?? 56);
    const logoSize = Number.isFinite(rawLogoSize)
      ? Math.max(24, Math.min(140, Math.round(rawLogoSize)))
      : 56;
    db.settings = {
      ...db.settings,
      ...body.settings,
      logoSize,
      showTitleWithLogo: body.settings.showTitleWithLogo ?? db.settings.showTitleWithLogo ?? true,
      banner1: { ...db.settings.banner1, ...(body.settings.banner1 || {}) },
      banner2: { ...db.settings.banner2, ...(body.settings.banner2 || {}) },
      adCodes: { ...db.settings.adCodes, ...(body.settings.adCodes || {}) },
      layout: body.settings.layout
        ? {
            ...db.settings.layout!,
            ...body.settings.layout,
            sections: {
              ...(db.settings.layout?.sections || {}),
              ...(body.settings.layout.sections || {}),
            },
          }
        : db.settings.layout,
      navLinks: Array.isArray(body.settings.navLinks)
        ? body.settings.navLinks
        : db.settings.navLinks,
      footerLinks: Array.isArray(body.settings.footerLinks)
        ? body.settings.footerLinks
        : db.settings.footerLinks,
    };
    await writeDb(db);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true, settings: db.settings });
  } catch {
    return NextResponse.json({ error: 'Failed to update settings.' }, { status: 500 });
  }
}
