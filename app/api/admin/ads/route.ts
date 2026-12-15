import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { validateAndProcessAdCode } from '@/lib/adSanitizer';
import { isAuthenticatedRequest, verifyOrigin } from '@/lib/auth';
import { readDb, writeDb } from '@/lib/db';
import { AdPlacement, BannerAdItem, BlogDatabase } from '@/types/blog';

const VALID_PLACEMENTS = new Set<AdPlacement>([
  'header',
  'homepage',
  'between-posts',
  'in-article',
  'sidebar',
  'footer',
]);

function syncLegacyAdCodes(db: BlogDatabase) {
  const ads = db.bannerAds || [];
  const joinPlacement = (p: AdPlacement) =>
    ads
      .filter((a) => a.enabled && a.placement === p)
      .map((a) => a.code.trim())
      .filter(Boolean)
      .join('\n');

  db.settings.adCodes = {
    ...db.settings.adCodes,
    header: joinPlacement('header'),
    inArticle: joinPlacement('in-article'),
    sidebar: joinPlacement('sidebar'),
    footer: joinPlacement('footer'),
  };
}

export async function POST(req: NextRequest) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as Partial<BannerAdItem>;
    const name = (body.name || '').trim();
    const placement = body.placement as AdPlacement;
    const rawCode = body.code || '';

    if (!name) {
      return NextResponse.json({ error: 'Advertisement name is required.' }, { status: 400 });
    }
    if (!VALID_PLACEMENTS.has(placement)) {
      return NextResponse.json({ error: 'Invalid advertisement placement.' }, { status: 400 });
    }

    const validation = validateAndProcessAdCode(rawCode);
    if (!validation.valid) {
      return NextResponse.json(
        { error: validation.error || 'Invalid advertisement code.' },
        { status: 400 }
      );
    }

    const db = await readDb();
    const ads = [...(db.bannerAds || [])];
    const today = new Date().toISOString().slice(0, 10);

    if (body.id) {
      const idx = ads.findIndex((a) => a.id === body.id);
      if (idx === -1) {
        return NextResponse.json({ error: 'Advertisement not found.' }, { status: 404 });
      }
      ads[idx] = {
        ...ads[idx],
        name,
        placement,
        code: validation.sanitizedHtml,
        enabled: body.enabled ?? ads[idx].enabled,
        updatedAt: today,
      };
    } else {
      ads.unshift({
        id: `ad-${Date.now()}`,
        name,
        placement,
        code: validation.sanitizedHtml,
        enabled: body.enabled ?? true,
        updatedAt: today,
      });
    }

    db.bannerAds = ads;
    syncLegacyAdCodes(db);
    await writeDb(db);
    revalidatePath('/', 'layout');

    return NextResponse.json({
      ok: true,
      bannerAds: db.bannerAds,
      adCodes: db.settings.adCodes,
      mode: validation.mode,
    });
  } catch {
    return NextResponse.json({ error: 'Failed to save advertisement.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as { id?: string; enabled?: boolean };
    const id = (body.id || '').trim();
    if (!id || typeof body.enabled !== 'boolean') {
      return NextResponse.json({ error: 'Ad id and enabled state required.' }, { status: 400 });
    }

    const db = await readDb();
    const ads = [...(db.bannerAds || [])];
    const idx = ads.findIndex((a) => a.id === id);
    if (idx === -1) {
      return NextResponse.json({ error: 'Advertisement not found.' }, { status: 404 });
    }

    ads[idx] = {
      ...ads[idx],
      enabled: body.enabled,
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    db.bannerAds = ads;
    syncLegacyAdCodes(db);
    await writeDb(db);
    revalidatePath('/', 'layout');

    return NextResponse.json({
      ok: true,
      bannerAds: db.bannerAds,
      adCodes: db.settings.adCodes,
    });
  } catch {
    return NextResponse.json({ error: 'Failed to update advertisement status.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  try {
    const id = req.nextUrl.searchParams.get('id') || '';
    if (!id) {
      return NextResponse.json({ error: 'Advertisement id is required.' }, { status: 400 });
    }

    const db = await readDb();
    const existing = db.bannerAds || [];
    if (!existing.some((a) => a.id === id)) {
      return NextResponse.json({ error: 'Advertisement not found.' }, { status: 404 });
    }

    db.bannerAds = existing.filter((a) => a.id !== id);
    syncLegacyAdCodes(db);
    await writeDb(db);
    revalidatePath('/', 'layout');

    return NextResponse.json({
      ok: true,
      bannerAds: db.bannerAds,
      adCodes: db.settings.adCodes,
    });
  } catch {
    return NextResponse.json({ error: 'Failed to delete advertisement.' }, { status: 500 });
  }
}
