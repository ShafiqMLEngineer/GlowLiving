'use client';

import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import ArticleLightboxRegion from '@/components/ArticleLightboxRegion';
import { buildArticleToc } from '@/lib/sanitize';
import { PostItem, SiteSettings } from '@/types/blog';

interface PostPreviewModalProps {
  post: Partial<PostItem> | null;
  settings: SiteSettings;
  onClose: () => void;
}

export default function PostPreviewModal({
  post,
  settings,
  onClose,
}: PostPreviewModalProps) {
  useEffect(() => {
    if (!post) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevGutter = document.documentElement.style.scrollbarGutter;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    document.documentElement.style.scrollbarGutter = 'auto';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[data-testid="image-lightbox-modal"]')) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.documentElement.style.scrollbarGutter = prevGutter;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [post, onClose]);

  if (!post) return null;

  const { headings, html } = buildArticleToc(post.content || '<p>No content written yet.</p>');
  const tags = Array.isArray(post.tags) ? post.tags : [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Article Preview"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[80] flex items-start justify-center bg-black/55 backdrop-blur-[2px] p-3 sm:p-5 overflow-y-auto"
    >
      <div
        style={{ backgroundColor: settings.blushBg, color: settings.charcoalInk }}
        className="w-full max-w-3xl rounded-xl shadow-[0_24px_60px_rgba(43,43,43,0.25)] overflow-hidden my-4 sm:my-6 min-w-0"
      >
        <div className="bg-white px-5 py-3.5 border-b border-[#2B2B2B]/10 flex items-center justify-between gap-3 sticky top-0 z-10">
          <div className="flex flex-wrap items-center gap-2 text-xs min-w-0">
            <span className="font-semibold">Article Preview</span>
            <span className="text-[#6B6266]">·</span>
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                post.status === 'draft'
                  ? 'bg-amber-50 text-amber-800'
                  : 'bg-emerald-50 text-emerald-800'
              }`}
            >
              {post.status === 'draft' ? 'Draft (Hidden from public)' : 'Published preview'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-[#2B2B2B] text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer hover:bg-[#8A9A8B] shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close Preview</span>
          </button>
        </div>

        <div className="p-4 sm:p-8 min-w-0">
          <article
            style={{ backgroundColor: settings.surfaceWhite }}
            className="rounded-xl p-5 sm:p-8 shadow-[0_10px_28px_rgba(43,43,43,0.06)] min-w-0"
          >
            <span
              style={{
                backgroundColor: settings.blushBadgeBg,
                color: settings.charcoalInk,
              }}
              className="inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-md mb-3"
            >
              {post.category || 'Uncategorized'}
            </span>

            <h1 className="font-display text-2xl sm:text-3xl font-bold mb-3">
              {post.title || 'Untitled Article'}
            </h1>

            <div className="text-xs text-[#6B6266] mb-5">
              By {post.author || settings.authorName} · {post.publishedAt || 'Draft'} ·{' '}
              {post.readTime || '5 min read'}
            </div>

            <ArticleLightboxRegion postTitle={post.title || 'Preview'}>
              {post.imageUrl && (
                <img
                  src={post.imageUrl}
                  data-original-src={post.imageUrl}
                  data-lightbox-image="true"
                  tabIndex={0}
                  alt={post.title || 'Featured image'}
                  referrerPolicy="no-referrer"
                  className="w-full h-[240px] sm:h-[320px] object-cover rounded-xl mb-6"
                />
              )}

              {headings.length > 0 && (
                <div
                  style={{ backgroundColor: settings.blushBg }}
                  className="rounded-xl p-5 mb-6"
                >
                  <h2 className="font-display text-base font-semibold mb-2">In This Guide</h2>
                  <ul className="text-xs sm:text-sm space-y-1.5 list-disc pl-5">
                    {headings.map((h, i) => (
                      <li key={h.id}>
                        <a href={`#${h.id}`} className="hover:underline">
                          {String(i + 1).padStart(2, '0')}. {h.text}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div
                className="bb-prose min-w-0"
                dangerouslySetInnerHTML={{ __html: html }}
              />
            </ArticleLightboxRegion>

            {tags.length > 0 && (
              <div className="mt-6 pt-4 border-t border-[#2B2B2B]/10 text-xs text-[#6B6266]">
                Tags: {tags.join(' · ')}
              </div>
            )}
          </article>
        </div>
      </div>
    </div>
  );
}
