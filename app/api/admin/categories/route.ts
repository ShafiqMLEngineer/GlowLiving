import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticatedRequest, verifyOrigin } from '@/lib/auth';
import { readDb, slugify, writeDb } from '@/lib/db';
import { CategoryItem } from '@/types/blog';

export async function POST(req: NextRequest) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as Partial<CategoryItem>;
    const name = (body.name || '').trim();
    if (!name) {
      return NextResponse.json({ error: 'Category name is required.' }, { status: 400 });
    }

    const db = await readDb();
    const slug = slugify(body.slug || name);
    const group = (body.group || 'Beauty Care').trim();
    const description = (body.description || '').trim();

    if (body.id) {
      const idx = db.categories.findIndex((c) => c.id === body.id);
      if (idx === -1) {
        return NextResponse.json({ error: 'Category not found.' }, { status: 404 });
      }
      if (db.categories.some((c) => c.id !== body.id && c.slug === slug)) {
        return NextResponse.json({ error: 'Another category already uses that slug.' }, { status: 409 });
      }
      const oldSlug = db.categories[idx].slug;
      db.categories[idx] = { ...db.categories[idx], name, slug, group, description };
      db.posts = db.posts.map((p) =>
        p.categorySlug === oldSlug ? { ...p, category: name, categorySlug: slug } : p
      );
      await writeDb(db);
      revalidatePath('/', 'layout');
      return NextResponse.json({ ok: true, categories: db.categories, posts: db.posts });
    }

    if (db.categories.some((c) => c.slug === slug)) {
      return NextResponse.json({ error: 'Category slug already exists.' }, { status: 409 });
    }

    const created: CategoryItem = {
      id: `cat-${Date.now()}`,
      name,
      slug,
      group,
      description,
    };
    db.categories.push(created);
    await writeDb(db);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true, categories: db.categories }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Failed to save category.' }, { status: 500 });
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
      return NextResponse.json({ error: 'Category id is required.' }, { status: 400 });
    }
    const db = await readDb();
    db.categories = db.categories.filter((c) => c.id !== id);
    await writeDb(db);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true, categories: db.categories });
  } catch {
    return NextResponse.json({ error: 'Failed to delete category.' }, { status: 500 });
  }
}
