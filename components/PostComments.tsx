'use client';

import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestoreErrors';
import { SCHEMA_LIMITS } from '@/lib/validation';
import { PostComment } from '@/types/blog';

interface PostCommentsProps {
  postId: string;
  initialComments: PostComment[];
  blushBg: string;
  charcoalInk: string;
}

function mergeComments(base: PostComment[], incoming: PostComment[]): PostComment[] {
  const seen = new Set<string>();
  const out: PostComment[] = [];
  for (const item of [...base, ...incoming]) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

export default function PostComments({
  postId,
  initialComments,
  blushBg,
  charcoalInk,
}: PostCommentsProps) {
  const [comments, setComments] = useState<PostComment[]>(initialComments);
  const [author, setAuthor] = useState('');
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setComments(initialComments);
  }, [initialComments, postId]);

  useEffect(() => {
    let active = true;
    const path = `posts/${postId}/comments`;
    getDocs(query(collection(db, 'posts', postId, 'comments'), orderBy('createdAt', 'asc'), limit(50)))
      .then((snap) => {
        if (!active || snap.empty) return;
        const remote = snap.docs.map((d) => {
          const data = d.data() as PostComment;
          return {
            id: d.id,
            author: data.author,
            date: data.date,
            body: data.body,
          };
        });
        setComments((prev) => mergeComments(prev, remote));
      })
      .catch(() => {
        // Ignore if post hasn't been migrated to Firestore yet
        void path;
      });
    return () => {
      active = false;
    };
  }, [postId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanAuthor = author.trim().slice(0, SCHEMA_LIMITS.commentAuthorMax);
    const cleanBody = body.trim().slice(0, SCHEMA_LIMITS.commentBodyMax);

    if (!cleanAuthor || !cleanBody) {
      setError('Please enter your name and comment.');
      return;
    }

    setSubmitting(true);
    const commentId = `c-${Date.now()}`;
    const dateStr = new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

    try {
      try {
        await setDoc(doc(db, 'posts', postId, 'comments', commentId), {
          id: commentId,
          postId,
          author: cleanAuthor,
          date: dateStr,
          body: cleanBody,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `posts/${postId}/comments/${commentId}`);
      }

      setComments((prev) =>
        mergeComments(prev, [{ id: commentId, author: cleanAuthor, date: dateStr, body: cleanBody }])
      );
      setAuthor('');
      setBody('');
    } catch {
      setError('Could not save comment. Make sure posts have been migrated to Firestore.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="pt-6 border-t border-[#2B2B2B]/10">
      <h3 className="font-display text-xl font-semibold mb-4">
        Reader Comments ({comments.length})
      </h3>

      {comments.length === 0 ? (
        <p className="text-xs text-[#6B6266] mb-4">
          Be the first to leave a thoughtful note on this article.
        </p>
      ) : (
        <div className="space-y-3 mb-5">
          {comments.map((c) => (
            <div
              key={c.id}
              style={{ backgroundColor: blushBg }}
              className="rounded-xl p-4"
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <strong className="text-xs font-semibold">{c.author}</strong>
                <span className="text-[11px] text-[#6B6266]">{c.date}</span>
              </div>
              <p className="text-xs text-[#2B2B2B]/85 leading-relaxed">{c.body}</p>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        <input
          type="text"
          value={author}
          onChange={(e) => setAuthor(e.target.value)}
          placeholder="Your name"
          maxLength={60}
          className="w-full px-3.5 py-2.5 rounded-xl border border-[#2B2B2B]/15 text-xs outline-none focus:border-[#8A9A8B]"
        />
        <textarea
          rows={3}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Leave a thoughtful comment..."
          maxLength={1000}
          className="w-full px-3.5 py-2.5 rounded-xl border border-[#2B2B2B]/15 text-xs outline-none focus:border-[#8A9A8B]"
        />
        {error && <p className="text-xs text-rose-700">{error}</p>}
        <button
          type="submit"
          disabled={submitting}
          style={{ backgroundColor: charcoalInk }}
          className="px-5 py-2 rounded-xl text-xs font-medium text-white hover:bg-[#8A9A8B] transition-colors cursor-pointer disabled:opacity-60"
        >
          {submitting ? 'Publishing...' : 'Publish Comment'}
        </button>
      </form>
    </section>
  );
}
