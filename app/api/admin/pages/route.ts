import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticatedRequest, verifyOrigin } from '@/lib/auth';
import { readDb, slugify, writeDb } from '@/lib/db';
import { sanitizeEditorialHtml } from '@/lib/sanitize';
import { PageItem } from '@/types/blog';

const CORE_SLUGS = new Set(['about', 'contact', 'privacy-policy', 'disclaimer']);

export async function POST(req: NextRequest) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as Partial<PageItem>;
    const title = (body.title || '').trim();
    if (!title) {
      return NextResponse.json({ error: 'Page title is required.' }, { status: 400 });
    }

    const db = await readDb();
    const safeContent = sanitizeEditorialHtml(body.content || '<p></p>');
    const today = new Date().toISOString().slice(0, 10);

    if (body.id) {
      const idx = db.pages.findIndex((p) => p.id === body.id);
      if (idx === -1) {
        return NextResponse.json({ error: 'Page not found.' }, { status: 404 });
      }
      const existing = db.pages[idx];
      const nextSlug = CORE_SLUGS.has(existing.slug)
        ? existing.slug
        : slugify(body.slug || title);

      db.pages[idx] = {
        ...existing,
        slug: nextSlug,
        title,
        subtitle: (body.subtitle || '').trim(),
        content: safeContent,
        seoTitle: (body.seoTitle || `${title} | ${db.settings.siteTitle}`).trim(),
        seoDescription: (body.seoDescription || body.subtitle || '').trim(),
        showInNav: Boolean(body.showInNav),
        showInFooter: Boolean(body.showInFooter),
        updatedAt: today,
      };
      await writeDb(db);
      revalidatePath('/', 'layout');
      return NextResponse.json({ ok: true, pages: db.pages });
    }

    let slug = slugify(body.slug || title);
    let suffix = 2;
    while (db.pages.some((p) => p.slug === slug)) {
      slug = `${slugify(body.slug || title)}-${suffix++}`;
    }

    const created: PageItem = {
      id: `page-${Date.now()}`,
      slug,
      title,
      subtitle: (body.subtitle || '').trim(),
      content: safeContent,
      seoTitle: (body.seoTitle || `${title} | ${db.settings.siteTitle}`).trim(),
      seoDescription: (body.seoDescription || body.subtitle || '').trim(),
      showInNav: Boolean(body.showInNav),
      showInFooter: Boolean(body.showInFooter ?? true),
      updatedAt: today,
    };
    db.pages.push(created);
    await writeDb(db);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true, pages: db.pages }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Failed to save page.' }, { status: 500 });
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
    const db = await readDb();
    const target = db.pages.find((p) => p.id === id);
    if (!target) {
      return NextResponse.json({ error: 'Page not found.' }, { status: 404 });
    }
    if (CORE_SLUGS.has(target.slug)) {
      return NextResponse.json(
        { error: 'Core legal/editorial pages cannot be deleted (you can edit them anytime).' },
        { status: 400 }
      );
    }
    db.pages = db.pages.filter((p) => p.id !== id);
    await writeDb(db);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true, pages: db.pages });
  } catch {
    return NextResponse.json({ error: 'Failed to delete page.' }, { status: 500 });
  }
}
