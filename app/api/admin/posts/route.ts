import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticatedRequest, verifyOrigin } from '@/lib/auth';
import { readDb, slugify, writeDb } from '@/lib/db';
import { normalizeAffiliateProducts } from '@/lib/affiliateProducts';
import { normalizeTextAlignment } from '@/lib/editorUtils';
import { sanitizeEditorialHtml } from '@/lib/sanitize';
import { PostItem, PostStatus } from '@/types/blog';

function normalizeTags(input: unknown): string[] {
  if (Array.isArray(input)) {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of input) {
      const clean = String(item || '').trim().slice(0, 40);
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        out.push(clean);
      }
    }
    return out;
  }
  if (typeof input === 'string') {
    return normalizeTags(input.split(','));
  }
  return [];
}

export async function POST(req: NextRequest) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as Partial<PostItem>;
    const title = (body.title || '').trim();
    const categoryName = (body.category || 'Home Decor').trim();
    if (!title) {
      return NextResponse.json({ error: 'Post title is required.' }, { status: 400 });
    }

    const rawContent = (body.content || '').trim();
    const plainContent = rawContent.replace(/<[^>]*>/g, '').trim();
    if (!rawContent || (!plainContent && !/<img\b/i.test(rawContent))) {
      return NextResponse.json({ error: 'Post content cannot be empty.' }, { status: 400 });
    }

    const db = await readDb();
    const matchedCat = db.categories.find(
      (c) => c.name.toLowerCase() === categoryName.toLowerCase() || c.slug === body.categorySlug
    );
    const category = matchedCat?.name || categoryName;
    const categorySlug = matchedCat?.slug || slugify(categoryName);

    const rawSlug = slugify(body.slug || title);
    const safeContent = sanitizeEditorialHtml(rawContent);
    const status: PostStatus = body.status === 'draft' ? 'draft' : 'published';
    const tags = normalizeTags(body.tags);
    const nowIso = new Date().toISOString().slice(0, 10);

    if (body.id) {
      const idx = db.posts.findIndex((p) => p.id === body.id);
      if (idx === -1) {
        return NextResponse.json({ error: 'Post not found.' }, { status: 404 });
      }

      // Ensure unique slug across other posts
      let uniqueSlug = rawSlug;
      let suffix = 2;
      while (db.posts.some((p) => p.id !== body.id && p.slug === uniqueSlug)) {
        uniqueSlug = `${rawSlug}-${suffix++}`;
      }

      const existing = db.posts[idx];
      const textAlignDesktop =
        'textAlignDesktop' in body
          ? normalizeTextAlignment(body.textAlignDesktop)
          : normalizeTextAlignment(existing.textAlignDesktop);
      const textAlignMobile =
        'textAlignMobile' in body
          ? normalizeTextAlignment(body.textAlignMobile)
          : normalizeTextAlignment(existing.textAlignMobile);
      const textAlignHeadings =
        'textAlignHeadings' in body
          ? body.textAlignHeadings === false
            ? false
            : undefined
          : existing.textAlignHeadings === false
            ? false
            : undefined;
      const textAlignOverride =
        'textAlignOverride' in body
          ? body.textAlignOverride === true
            ? true
            : undefined
          : existing.textAlignOverride === true
            ? true
            : undefined;
      const tocEnabled =
        'tocEnabled' in body
          ? body.tocEnabled === true
            ? true
            : undefined
          : existing.tocEnabled === true
            ? true
            : undefined;

      const updated: PostItem = {
        ...existing,
        title,
        slug: uniqueSlug,
        category,
        categorySlug,
        tags,
        status,
        excerpt: (body.excerpt ?? existing.excerpt ?? '').trim(),
        content: safeContent,
        imageUrl: (
          body.imageUrl ||
          existing.imageUrl ||
          '/images/bloom_home_category_1797197931695.jpg'
        ).trim(),
        author: (body.author || existing.author || db.settings.authorName).trim(),
        publishedAt: (body.publishedAt || existing.publishedAt || nowIso).trim(),
        updatedAt: nowIso,
        readTime: (body.readTime || existing.readTime || '5 min read').trim(),
        featuredInSlider: Boolean(body.featuredInSlider),
        trending: Boolean(body.trending),
        seoTitle: (body.seoTitle || `${title} | ${db.settings.siteTitle}`).trim(),
        seoDescription: (body.seoDescription || body.excerpt || existing.excerpt || '').trim(),
      };
      if (textAlignDesktop) updated.textAlignDesktop = textAlignDesktop;
      else delete updated.textAlignDesktop;
      if (textAlignMobile) updated.textAlignMobile = textAlignMobile;
      else delete updated.textAlignMobile;
      if (textAlignHeadings === false) updated.textAlignHeadings = false;
      else delete updated.textAlignHeadings;
      if (textAlignOverride === true) updated.textAlignOverride = true;
      else delete updated.textAlignOverride;
      if (tocEnabled === true) updated.tocEnabled = true;
      else delete updated.tocEnabled;
      const affiliateProducts =
        'affiliateProducts' in body
          ? normalizeAffiliateProducts(body.affiliateProducts)
          : normalizeAffiliateProducts(existing.affiliateProducts);
      if (affiliateProducts.length > 0) updated.affiliateProducts = affiliateProducts;
      else delete updated.affiliateProducts;

      db.posts[idx] = updated;
      await writeDb(db);
      revalidatePath('/', 'layout');
      return NextResponse.json({ ok: true, post: updated, posts: db.posts });
    }

    let uniqueSlug = rawSlug;
    let suffix = 2;
    while (db.posts.some((p) => p.slug === uniqueSlug)) {
      uniqueSlug = `${rawSlug}-${suffix++}`;
    }

    const created: PostItem = {
      id: `post-${Date.now()}`,
      slug: uniqueSlug,
      title,
      category,
      categorySlug,
      tags: tags.length > 0 ? tags : [category],
      status,
      excerpt: (body.excerpt || '').trim(),
      content: safeContent,
      imageUrl: (body.imageUrl || '/images/bloom_home_category_1797197931695.jpg').trim(),
      author: (body.author || db.settings.authorName).trim(),
      publishedAt: (body.publishedAt || nowIso).trim(),
      updatedAt: nowIso,
      readTime: (body.readTime || '5 min read').trim(),
      featuredInSlider: Boolean(body.featuredInSlider),
      trending: Boolean(body.trending),
      seoTitle: (body.seoTitle || `${title} | ${db.settings.siteTitle}`).trim(),
      seoDescription: (body.seoDescription || body.excerpt || '').trim(),
      comments: [],
    };
    const createdAlignDesktop = normalizeTextAlignment(body.textAlignDesktop);
    const createdAlignMobile = normalizeTextAlignment(body.textAlignMobile);
    if (createdAlignDesktop) created.textAlignDesktop = createdAlignDesktop;
    if (createdAlignMobile) created.textAlignMobile = createdAlignMobile;
    if (body.textAlignHeadings === false) created.textAlignHeadings = false;
    if (body.textAlignOverride === true) created.textAlignOverride = true;
    if (body.tocEnabled === true) created.tocEnabled = true;
    const createdAffiliateProducts = normalizeAffiliateProducts(body.affiliateProducts);
    if (createdAffiliateProducts.length > 0) {
      created.affiliateProducts = createdAffiliateProducts;
    }

    db.posts = [created, ...db.posts];
    await writeDb(db);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true, post: created, posts: db.posts }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Failed to save post.' }, { status: 500 });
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
    const body = (await req.json()) as {
      id?: string;
      status?: PostStatus;
      featuredInSlider?: boolean;
      trending?: boolean;
      deleteCommentId?: string;
    };
    const id = (body.id || '').trim();
    if (!id) {
      return NextResponse.json({ error: 'Post id is required.' }, { status: 400 });
    }

    const db = await readDb();
    const idx = db.posts.findIndex((p) => p.id === id);
    if (idx === -1) {
      return NextResponse.json({ error: 'Post not found.' }, { status: 404 });
    }

    const target = { ...db.posts[idx] };
    if (body.status === 'draft' || body.status === 'published') {
      target.status = body.status;
    }
    if (typeof body.featuredInSlider === 'boolean') {
      target.featuredInSlider = body.featuredInSlider;
    }
    if (typeof body.trending === 'boolean') {
      target.trending = body.trending;
    }
    if (body.deleteCommentId) {
      target.comments = (target.comments || []).filter((c) => c.id !== body.deleteCommentId);
    }
    target.updatedAt = new Date().toISOString().slice(0, 10);

    db.posts[idx] = target;
    await writeDb(db);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true, post: target, posts: db.posts });
  } catch {
    return NextResponse.json({ error: 'Failed to update post.' }, { status: 500 });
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
      return NextResponse.json({ error: 'Post id is required.' }, { status: 400 });
    }
    const db = await readDb();
    const exists = db.posts.some((p) => p.id === id);
    if (!exists) {
      return NextResponse.json({ error: 'Post not found.' }, { status: 404 });
    }
    db.posts = db.posts.filter((p) => p.id !== id);
    await writeDb(db);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true, posts: db.posts });
  } catch {
    return NextResponse.json({ error: 'Failed to delete post.' }, { status: 500 });
  }
}
