import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import AdSlot from '@/components/AdSlot';
import Sidebar from '@/components/Sidebar';
import {
  getActiveBannerAds,
  getCategoryCounts,
  getPostsByGroup,
  getPublishedPosts,
  readDb,
  slimPostsForClient,
  slugify,
} from '@/lib/db';
import { getOptimizedCloudinaryUrl } from '@/lib/cloudinaryUrl';

export const dynamic = 'force-dynamic';

interface CategoryPageProps {
  params: { slug: string };
}

export async function generateMetadata({ params }: CategoryPageProps): Promise<Metadata> {
  const db = await readDb();
  const cat = db.categories.find((c) => c.slug === params.slug);
  const matchedGroup = db.categories.find((c) => slugify(c.group) === params.slug)?.group;
  const label =
    cat?.name ||
    matchedGroup ||
    (params.slug === 'beauty-care'
      ? 'Beauty Care'
      : params.slug === 'home-living'
        ? 'Home Living'
        : params.slug.replace(/-/g, ' '));

  return {
    title: `${label} | ${db.settings.siteTitle}`,
    description:
      cat?.description ||
      `Explore ${label} articles, tutorials, and editor picks on ${db.settings.siteTitle}.`,
  };
}

export default async function CategoryPage({ params }: CategoryPageProps) {
  const db = await readDb();
  const categories = await getCategoryCounts(db);
  const publishedPosts = getPublishedPosts(db.posts);
  const activeBannerAds = getActiveBannerAds(db.bannerAds);
  const matchedCat = db.categories.find((c) => c.slug === params.slug);
  const matchedGroup = db.categories.find((c) => slugify(c.group) === params.slug)?.group;
  const posts = getPostsByGroup(publishedPosts, db.categories, params.slug);
  const galleryImages = publishedPosts.slice(0, 6).map((p) => p.imageUrl);

  const sections = db.settings.layout?.sections;
  const showSidebar = sections?.sidebar ?? true;
  const adsEnabled = sections?.adsEnabled ?? true;

  const headingTitle =
    matchedCat?.name ||
    matchedGroup ||
    (params.slug === 'beauty-care'
      ? 'Beauty Care'
      : params.slug === 'home-living'
        ? 'Home Living'
        : params.slug.replace(/-/g, ' '));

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
            <nav aria-label="Breadcrumb" className="text-xs text-[#6B6266] flex gap-1.5 mb-2">
              <Link href="/" className="hover:underline">
                Home
              </Link>
              <span>/</span>
              <span>{headingTitle}</span>
            </nav>
            <h1 className="font-display text-2xl sm:text-3xl font-bold mb-1 capitalize">
              {headingTitle}
            </h1>
            {matchedCat?.description && (
              <p className="text-xs sm:text-sm text-[#6B6266]">{matchedCat.description}</p>
            )}
            {matchedCat?.imageUrl && (
              <div className="w-full h-44 sm:h-52 overflow-hidden rounded-xl mt-4 bg-[#FFF0F5]">
                <img
                  src={getOptimizedCloudinaryUrl(matchedCat.imageUrl, { width: 1000 })}
                  alt={headingTitle}
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-center block"
                />
              </div>
            )}
          </div>

          {posts.length === 0 ? (
            <div
              style={{ backgroundColor: db.settings.surfaceWhite }}
              className="rounded-xl p-8 text-center shadow-[0_8px_22px_rgba(43,43,43,0.05)]"
            >
              <p className="text-sm text-[#6B6266] mb-3">
                No articles published in this category yet.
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
              {posts.map((post, idx) => (
                <React.Fragment key={post.id}>
                  <article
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
                  {idx === 1 && (
                    <AdSlot
                      slot="between-posts"
                      bannerAds={activeBannerAds}
                      adsEnabled={adsEnabled}
                    />
                  )}
                </React.Fragment>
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
