import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import AdSlot from '@/components/AdSlot';
import Sidebar from '@/components/Sidebar';
import {
  getActiveBannerAds,
  getCategoryCounts,
  getPublishedPosts,
  readDb,
  slimPostsForClient,
} from '@/lib/db';
import { getOptimizedCloudinaryUrl } from '@/lib/cloudinaryUrl';

export const dynamic = 'force-dynamic';

interface SearchPageProps {
  searchParams: { q?: string; tag?: string };
}

export async function generateMetadata({ searchParams }: SearchPageProps): Promise<Metadata> {
  const db = await readDb();
  const q = (searchParams.q || '').trim();
  const tag = (searchParams.tag || '').trim();
  const label = tag ? `Tag: ${tag}` : q ? `Search: ${q}` : 'Search';
  return {
    title: `${label} | ${db.settings.siteTitle}`,
    robots: { index: false, follow: true },
  };
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const db = await readDb();
  const categories = await getCategoryCounts(db);
  const publishedPosts = getPublishedPosts(db.posts);
  const activeBannerAds = getActiveBannerAds(db.bannerAds);
  const query = (searchParams.q || '').trim();
  const tagQuery = (searchParams.tag || '').trim();
  const lower = query.toLowerCase();
  const lowerTag = tagQuery.toLowerCase();

  const matches = publishedPosts.filter((p) => {
    if (lowerTag) {
      return (p.tags || []).some((t) => t.toLowerCase() === lowerTag);
    }
    if (lower) {
      return (
        p.title.toLowerCase().includes(lower) ||
        p.category.toLowerCase().includes(lower) ||
        p.excerpt.toLowerCase().includes(lower) ||
        p.content.toLowerCase().includes(lower) ||
        (p.tags || []).some((t) => t.toLowerCase().includes(lower))
      );
    }
    return true;
  });

  const galleryImages = publishedPosts.slice(0, 6).map((p) => p.imageUrl);
  const sections = db.settings.layout?.sections;
  const showSidebar = sections?.sidebar ?? true;
  const adsEnabled = sections?.adsEnabled ?? true;

  return (
    <div style={{ backgroundColor: db.settings.blushBg, color: db.settings.charcoalInk }}>
      <AdSlot
        slot="header"
        adCode={db.settings.adCodes.header}
        bannerAds={activeBannerAds}
        adsEnabled={adsEnabled}
        className="max-w-[1200px] mx-auto px-5 pt-6"
      />

      <main
        className={`max-w-[1200px] mx-auto px-5 py-6 grid grid-cols-1 gap-8 items-start ${
          showSidebar ? 'lg:grid-cols-[minmax(0,7fr)_minmax(0,3fr)]' : ''
        }`}
      >
        <div className="min-w-0 space-y-6">
          <div
            style={{ backgroundColor: db.settings.surfaceWhite }}
            className="rounded-xl p-6 shadow-[0_8px_22px_rgba(43,43,43,0.05)]"
          >
            <h1 className="font-display text-2xl font-bold mb-2">
              {tagQuery
                ? `Articles tagged "${tagQuery}"`
                : query
                  ? `Search results for "${query}"`
                  : 'Browse All Articles'}
            </h1>
            <p className="text-xs text-[#6B6266]">
              {matches.length} {matches.length === 1 ? 'article' : 'articles'} found
            </p>
          </div>

          {matches.length === 0 ? (
            <div
              style={{ backgroundColor: db.settings.surfaceWhite }}
              className="rounded-xl p-8 text-center shadow-[0_8px_22px_rgba(43,43,43,0.05)]"
            >
              <p className="text-sm text-[#6B6266] mb-3">
                No matching stories found. Try another keyword like skincare, rose, or travertine.
              </p>
              <Link
                href="/"
                style={{ backgroundColor: db.settings.charcoalInk }}
                className="inline-block px-5 py-2 rounded-xl text-xs font-medium text-white"
              >
                Back to Home
              </Link>
            </div>
          ) : (
            <div className="space-y-5">
              {matches.map((post) => (
                <article
                  key={post.id}
                  style={{ backgroundColor: db.settings.surfaceWhite }}
                  className="rounded-xl overflow-hidden shadow-[0_8px_22px_rgba(43,43,43,0.05)] grid grid-cols-1 sm:grid-cols-[260px_1fr] sm:h-[216px]"
                >
                  <Link
                    href={`/post/${post.slug}`}
                    className="w-full h-[200px] sm:w-[260px] sm:h-[216px] overflow-hidden shrink-0 block bg-[#FFF0F5]"
                  >
                    <img
                      src={getOptimizedCloudinaryUrl(post.imageUrl, { width: 520 })}
                      alt={post.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-center block"
                    />
                  </Link>
                  <div className="p-5 sm:p-6 flex flex-col justify-center min-w-0">
                    <span
                      style={{
                        backgroundColor: db.settings.blushBadgeBg,
                        color: db.settings.charcoalInk,
                      }}
                      className="self-start text-[11px] font-semibold px-2.5 py-0.5 rounded-md mb-2"
                    >
                      {post.category}
                    </span>
                    <Link href={`/post/${post.slug}`}>
                      <h2 className="font-display text-xl font-semibold leading-snug line-clamp-2 mb-1.5 hover:text-[#5E6E5F] transition-colors">
                        {post.title}
                      </h2>
                    </Link>
                    <p className="text-xs sm:text-[13.5px] text-[#6B6266] leading-relaxed line-clamp-2 mb-2.5">
                      {post.excerpt}
                    </p>
                    <div className="text-xs text-[#6B6266] mt-auto">
                      {post.author} · {post.publishedAt} · {post.readTime}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        {showSidebar && (
          <Sidebar
            settings={db.settings}
            categories={categories}
            popularPosts={slimPostsForClient(publishedPosts.slice(0, 4))}
            galleryImages={galleryImages}
            bannerAds={activeBannerAds}
          />
        )}
      </main>
    </div>
  );
}
