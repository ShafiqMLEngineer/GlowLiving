import { NextRequest, NextResponse } from 'next/server';
import { readDb, writeDb } from '@/lib/db';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      postId?: string;
      author?: string;
      body?: string;
    };
    const postId = (body.postId || '').trim();
    const author = (body.author || '').trim().slice(0, 60);
    const text = (body.body || '').trim().slice(0, 1000);

    if (!postId || !author || !text) {
      return NextResponse.json(
        { error: 'Post ID, name, and comment are required.' },
        { status: 400 }
      );
    }

    const db = await readDb();
    const postIndex = db.posts.findIndex((p) => p.id === postId);
    if (postIndex === -1) {
      return NextResponse.json({ error: 'Post not found.' }, { status: 404 });
    }

    const newComment = {
      id: `c-${Date.now()}`,
      author,
      date: new Date().toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
      body: text,
    };

    const updatedPosts = db.posts.map((p, idx) =>
      idx === postIndex
        ? { ...p, comments: [...(p.comments || []), newComment] }
        : p
    );
    await writeDb({ ...db, posts: updatedPosts });

    return NextResponse.json({ comment: newComment }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Failed to save comment.' }, { status: 500 });
  }
}
