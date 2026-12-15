import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticatedRequest, verifyOrigin } from '@/lib/auth';
import { getTagCounts, readDb, writeDb } from '@/lib/db';

export async function POST(req: NextRequest) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as { oldTag?: string; newTag?: string };
    const oldTag = (body.oldTag || '').trim();
    const newTag = (body.newTag || '').trim().slice(0, 40);
    if (!oldTag || !newTag) {
      return NextResponse.json({ error: 'Both old and new tag names are required.' }, { status: 400 });
    }

    const db = await readDb();
    const oldLower = oldTag.toLowerCase();
    db.posts = db.posts.map((post) => {
      const tags = post.tags || [];
      if (!tags.some((t) => t.toLowerCase() === oldLower)) return post;
      const seen = new Set<string>();
      const nextTags: string[] = [];
      for (const t of tags) {
        const replaced = t.toLowerCase() === oldLower ? newTag : t;
        const key = replaced.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          nextTags.push(replaced);
        }
      }
      return { ...post, tags: nextTags };
    });

    await writeDb(db);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true, posts: db.posts, tags: getTagCounts(db.posts) });
  } catch {
    return NextResponse.json({ error: 'Failed to rename tag.' }, { status: 500 });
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
    const tag = (req.nextUrl.searchParams.get('tag') || '').trim();
    if (!tag) {
      return NextResponse.json({ error: 'Tag name is required.' }, { status: 400 });
    }
    const db = await readDb();
    const lower = tag.toLowerCase();
    db.posts = db.posts.map((post) => ({
      ...post,
      tags: (post.tags || []).filter((t) => t.toLowerCase() !== lower),
    }));
    await writeDb(db);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true, posts: db.posts, tags: getTagCounts(db.posts) });
  } catch {
    return NextResponse.json({ error: 'Failed to delete tag.' }, { status: 500 });
  }
}
