import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticatedRequest, verifyOrigin } from '@/lib/auth';
import { DEFAULT_LAYOUT_SETTINGS, readDb, writeDb } from '@/lib/db';
import { LayoutSettings } from '@/types/blog';

export async function PUT(req: NextRequest) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as { layout?: Partial<LayoutSettings>; reset?: boolean };
    const db = await readDb();

    if (body.reset) {
      db.settings.layout = {
        ...DEFAULT_LAYOUT_SETTINGS,
        sections: { ...DEFAULT_LAYOUT_SETTINGS.sections },
        homepageOrder: [...DEFAULT_LAYOUT_SETTINGS.homepageOrder],
        ...(db.settings.layout?.navManaged ? { navManaged: true } : {}),
      };
    } else if (body.layout) {
      db.settings.layout = {
        ...(db.settings.layout || DEFAULT_LAYOUT_SETTINGS),
        ...body.layout,
        sections: {
          ...(db.settings.layout?.sections || DEFAULT_LAYOUT_SETTINGS.sections),
          ...(body.layout.sections || {}),
        },
        homepageOrder: Array.isArray(body.layout.homepageOrder)
          ? body.layout.homepageOrder
          : db.settings.layout?.homepageOrder || DEFAULT_LAYOUT_SETTINGS.homepageOrder,
      };
    } else {
      return NextResponse.json({ error: 'Layout payload required.' }, { status: 400 });
    }

    await writeDb(db);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true, layout: db.settings.layout, settings: db.settings });
  } catch {
    return NextResponse.json({ error: 'Failed to update layout configuration.' }, { status: 500 });
  }
}
