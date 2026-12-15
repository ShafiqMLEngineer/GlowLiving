'use client';

import React, { useState } from 'react';
import { Share2 } from 'lucide-react';

interface PostInteractionBarProps {
  title: string;
  slug: string;
  blushBg: string;
  instagramHandle: string;
}

export default function PostInteractionBar({
  title,
  slug,
  blushBg,
  instagramHandle,
}: PostInteractionBarProps) {
  const [notice, setNotice] = useState<string | null>(null);

  const shareTo = (network: 'pinterest' | 'instagram' | 'facebook') => {
    const pageUrl =
      typeof window !== 'undefined' ? window.location.href : `/post/${slug}`;
    const encodedUrl = encodeURIComponent(pageUrl);
    const encodedTitle = encodeURIComponent(title);

    if (network === 'pinterest') {
      window.open(
        `https://pinterest.com/pin/create/button/?url=${encodedUrl}&description=${encodedTitle}`,
        '_blank',
        'noopener,noreferrer'
      );
      return;
    }
    if (network === 'facebook') {
      window.open(
        `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
        '_blank',
        'noopener,noreferrer'
      );
      return;
    }
    const handle = instagramHandle.replace(/^@/, '') || 'glowlivingdecor';
    window.open(`https://instagram.com/${handle}`, '_blank', 'noopener,noreferrer');
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setNotice('Article link copied!');
      setTimeout(() => setNotice(null), 2800);
    } catch {
      setNotice('Copy from your browser address bar.');
      setTimeout(() => setNotice(null), 2800);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3 py-5 my-6 border-y border-[#2B2B2B]/10">
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
        <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
        Share:
      </span>
      <button
        type="button"
        onClick={() => shareTo('pinterest')}
        style={{ backgroundColor: blushBg }}
        className="px-4 py-1.5 rounded-xl text-xs font-medium hover:bg-[#8A9A8B] hover:text-white transition-colors cursor-pointer"
      >
        Pinterest
      </button>
      <button
        type="button"
        onClick={() => shareTo('instagram')}
        style={{ backgroundColor: blushBg }}
        className="px-4 py-1.5 rounded-xl text-xs font-medium hover:bg-[#8A9A8B] hover:text-white transition-colors cursor-pointer"
      >
        Instagram
      </button>
      <button
        type="button"
        onClick={() => shareTo('facebook')}
        style={{ backgroundColor: blushBg }}
        className="px-4 py-1.5 rounded-xl text-xs font-medium hover:bg-[#8A9A8B] hover:text-white transition-colors cursor-pointer"
      >
        Facebook
      </button>
      <button
        type="button"
        onClick={copyLink}
        style={{ backgroundColor: blushBg }}
        className="px-4 py-1.5 rounded-xl text-xs font-medium hover:bg-[#8A9A8B] hover:text-white transition-colors cursor-pointer"
      >
        Copy Link
      </button>
      {notice && <span className="text-xs text-[#5E6E5F] font-medium">{notice}</span>}
    </div>
  );
}
