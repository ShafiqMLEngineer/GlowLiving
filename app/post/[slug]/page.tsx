import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import AdSlot from '@/components/AdSlot';
import EditorialAdBody from '@/components/EditorialAdBody';
import ArticleLightboxRegion from '@/components/ArticleLightboxRegion';
import AffiliateProductShowcase from '@/components/AffiliateProductShowcase';
import Sidebar from '@/components/Sidebar';
import PostInteractionBar from '@/components/PostInteractionBar';
import PostComments from '@/components/PostComments';
import { isAuthenticatedServerCookies } from '@/lib/auth';
import {
  getActiveBannerAds,
  getCategoryCounts,
  getPublishedPosts,
  readDb,
  slimPostsForClient,
} from '@/lib/db';
import { getOptimizedCloudinaryUrl } from '@/lib/cloudinaryUrl';
import { fetchPostCommentsRest } from '@/lib/firestoreRest';
import { resolveArticleToc } from '@/lib/sanitize';
import { normalizeAffiliateProducts } from '@/lib/affiliateProducts';

export const dynamic = 'force-dynamic';

interface PostPageProps {
  params: { slug: string };
  searchParams?: { preview?: string };
}

export async function generateMetadata({ params, searchParams }: PostPageProps): Promise<Metadata> {
  const db = await readDb();
  const post = db.posts.find((p) => p.slug === params.slug);
  const isAdminPreview =
    searchParams?.preview === '1' && (await isAuthenticatedServerCookies());
  if (!post || (post.status === 'draft' && !isAdminPreview)) {
    return { title: `Article Not Found | ${db.settings.siteTitle}` };
  }

  return {
    title: post.seoTitle || `${post.title} | ${db.settings.siteTitle}`,
    description: post.seoDescription || post.excerpt,
    robots: post.status === 'draft' ? { index: false, follow: false } : undefined,
    openGraph: {
      type: 'article',
      title: post.seoTitle || post.title,
      description: post.seoDescription || post.excerpt,
      images: post.imageUrl ? [{ url: post.imageUrl }] : undefined,
      publishedTime: post.publishedAt,
      authors: [post.author],
    },
    twitter: {
      card: 'summary_large_image',
      title: post.seoTitle || post.title,
      description: post.seoDescription || post.excerpt,
    },
  };
}

export default async function SinglePostPage({ params, searchParams }: PostPageProps) {
  const db = await readDb();
  const post = db.posts.find((p) => p.slug === params.slug);
  const isAdminPreview =
    searchParams?.preview === '1' && (await isAuthenticatedServerCookies());

  if (!post || (post.status === 'draft' && !isAdminPreview)) {
    notFound();
  }

  const publishedPosts = getPublishedPosts(db.posts);
  const activeBannerAds = getActiveBannerAds(db.bannerAds);
  const categories = await getCategoryCounts(db);
  const tocEnabled = post.tocEnabled === true;
  const { headings, html: sanitizedArticleHtml } = resolveArticleToc(post.content, tocEnabled);
  const featuredProducts = normalizeAffiliateProducts(post.affiliateProducts);

  const sameCat = publishedPosts.filter(
    (p) => p.id !== post.id && p.categorySlug === post.categorySlug
  );
  const others = publishedPosts.filter(
    (p) => p.id !== post.id && p.categorySlug !== post.categorySlug
  );
  const relatedPosts = [...sameCat, ...others].slice(0, 3);
  const galleryImages = publishedPosts.slice(0, 6).map((p) => p.imageUrl);

  const sections = db.settings.layout?.sections;
  const showSidebar = sections?.sidebar ?? true;
  const adsEnabled = (sections?.adsEnabled ?? true) && post.adsEnabled !== false;

  const baseUrl =
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.APP_URL ||
    'http://localhost:3000';

  const remoteComments = await fetchPostCommentsRest(post.id);
  const commentMap = new Map<string, (typeof remoteComments)[number]>();
  for (const c of post.comments || []) {
    commentMap.set(c.id, c);
  }
  for (const c of remoteComments) {
    commentMap.set(c.id, c);
  }
  const mergedComments = Array.from(commentMap.values());

  const resolvedPostImage = post.imageUrl
    ? post.imageUrl.startsWith('http://') || post.imageUrl.startsWith('https://')
      ? post.imageUrl
      : `${baseUrl}${post.imageUrl.startsWith('/') ? post.imageUrl : `/${post.imageUrl}`}`
    : undefined;

  const articleLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.seoDescription || post.excerpt,
    image: resolvedPostImage ? [resolvedPostImage] : [],
    datePublished: post.publishedAt,
    author: {
      '@type': 'Person',
      name: post.author,
    },
    publisher: {
      '@type': 'Organization',
      name: db.settings.siteTitle,
    },
  };

  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
      {
        '@type': 'ListItem',
        position: 2,
        name: post.category,
        item: `${baseUrl}/category/${post.categorySlug}`,
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: post.title,
        item: `${baseUrl}/post/${post.slug}`,
      },
    ],
  };

  return (
    <div style={{ backgroundColor: db.settings.blushBg, color: db.settings.charcoalInk }}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(articleLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd) }}
      />

      {post.status === 'draft' && isAdminPreview && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-5 py-2 text-xs text-center font-medium">
          Admin Draft Preview — This article is currently a draft and is hidden from public visitors.
        </div>
      )}

      {/* Ad Slot 1: Header */}
      <AdSlot
        slot="header"
        adCode={db.settings.adCodes.header}
        bannerAds={activeBannerAds}
        adsEnabled={adsEnabled}
        targetType="post"
        targetId={post.id}
        className="max-w-[1200px] mx-auto px-5 pt-6"
      />

      {/* 70 / 30 Content Wrapper */}
      <main
        className={`max-w-[1200px] mx-auto px-5 py-6 grid grid-cols-1 gap-8 items-start ${
          showSidebar ? 'lg:grid-cols-[minmax(0,7fr)_minmax(0,3fr)]' : ''
        }`}
      >
        <article
          style={{ backgroundColor: db.settings.surfaceWhite }}
          className="rounded-xl p-6 sm:p-8 shadow-[0_10px_28px_rgba(43,43,43,0.06)] min-w-0"
        >
          {/* Breadcrumbs */}
          <nav
            aria-label="Breadcrumb"
            className="text-xs text-[#6B6266] flex flex-wrap gap-1.5 mb-4"
          >
            <Link href="/" className="hover:underline">
              Home
            </Link>
            <span>/</span>
            <Link href={`/category/${post.categorySlug}`} className="hover:underline">
              {post.category}
            </Link>
            <span>/</span>
            <span className="text-[#2B2B2B]">{post.title}</span>
          </nav>

          <Link
            href={`/category/${post.categorySlug}`}
            style={{
              backgroundColor: db.settings.blushBadgeBg,
              color: db.settings.charcoalInk,
            }}
            className="inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-md mb-3"
          >
            {post.category}
          </Link>

          <h1 className="font-display text-2xl sm:text-3xl font-bold mb-3">{post.title}</h1>

          <div className="text-xs text-[#6B6266] mb-5">
            By {post.author} · {post.publishedAt} · {post.readTime}
          </div>

          <ArticleLightboxRegion postTitle={post.title}>
            <img
              src={getOptimizedCloudinaryUrl(post.imageUrl, { width: 1200 })}
              data-original-src={post.imageUrl}
              data-lightbox-image="true"
              tabIndex={0}
              alt={post.title}
              fetchPriority="high"
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-full h-[260px] sm:h-[360px] object-cover rounded-xl mb-6"
            />

            {/* Auto-Generated Table of Contents */}
            {tocEnabled && headings.length > 0 && (
              <div style={{ backgroundColor: db.settings.blushBg }} className="rounded-xl p-5 mb-6">
                <h2 className="font-display text-base font-semibold mb-2">In This Guide</h2>
                <ul className="text-xs sm:text-sm space-y-1.5 text-[#2B2B2B] list-disc pl-5">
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

            {/* Article Body + Targeted / Multi-Position Ads */}
            <EditorialAdBody
              html={sanitizedArticleHtml}
              bannerAds={activeBannerAds}
              inArticleAdCode={db.settings.adCodes.inArticle}
              adsEnabled={adsEnabled}
              targetType="post"
              targetId={post.id}
              responsiveAlignment={{
                desktop: post.textAlignDesktop,
                mobile: post.textAlignMobile,
                includeHeadings: post.textAlignHeadings,
                overrideInline: post.textAlignOverride,
              }}
            />
          </ArticleLightboxRegion>

          {/* Auto-Extracted Affiliate Product Showcase */}
          <AffiliateProductShowcase
            products={featuredProducts}
            blushBg={db.settings.blushBg}
            surfaceWhite={db.settings.surfaceWhite}
            charcoalInk={db.settings.charcoalInk}
            sageAccent={db.settings.sageAccent}
          />

          {/* Tags */}
          {post.tags && post.tags.length > 0 && (
            <div className="mt-6 pt-4 border-t border-[#2B2B2B]/10 flex flex-wrap items-center gap-2 text-xs text-[#6B6266]">
              <span className="font-semibold text-[#2B2B2B]">Tags:</span>
              {post.tags.map((tag, idx) => (
                <React.Fragment key={tag}>
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <Link
                    href={`/search?tag=${encodeURIComponent(tag)}`}
                    className="hover:text-[#5E6E5F] hover:underline"
                  >
                    {tag}
                  </Link>
                </React.Fragment>
              ))}
            </div>
          )}

          {/* Social Share Buttons */}
          <PostInteractionBar
            title={post.title}
            slug={post.slug}
            blushBg={db.settings.blushBg}
            instagramHandle={db.settings.instagramHandle}
          />

          {/* Author Box */}
          <div
            style={{ backgroundColor: db.settings.blushBg }}
            className="rounded-xl p-5 flex flex-col sm:flex-row items-center sm:items-start gap-4 mb-8"
          >
            <img
              src={getOptimizedCloudinaryUrl(
                db.settings.authorAvatar || '/images/bloom_author_portrait_1797197932818.jpg',
                { width: 160 }
              )}
              alt={db.settings.authorName}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-full object-cover shrink-0"
            />
            <div className="text-center sm:text-left">
              <div className="text-[11px] uppercase tracking-wider text-[#8A9A8B] font-semibold">
                {db.settings.authorRole}
              </div>
              <h3 className="font-display text-lg font-semibold mb-1">
                {db.settings.authorName}
              </h3>
              <p className="text-xs text-[#6B6266] leading-relaxed">{db.settings.authorBio}</p>
            </div>
          </div>

          {/* Related Posts */}
          {relatedPosts.length > 0 && (
            <section className="mb-8">
              <h3 className="font-display text-xl font-semibold mb-4">You May Also Love</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {relatedPosts.map((rel) => (
                  <Link
                    key={rel.id}
                    href={`/post/${rel.slug}`}
                    className="text-left rounded-xl overflow-hidden border border-[#2B2B2B]/10 hover:-translate-y-0.5 transition-transform block"
                  >
                    <div className="w-full h-28 overflow-hidden shrink-0 bg-[#FFF0F5]">
                      <img
                        src={getOptimizedCloudinaryUrl(rel.imageUrl, { width: 440 })}
                        alt={rel.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover object-center block"
                      />
                    </div>
                    <div className="p-3">
                      <div className="text-[11px] text-[#8A9A8B] font-medium mb-1">
                        {rel.category}
                      </div>
                      <div className="font-display text-sm font-semibold line-clamp-2">
                        {rel.title}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Reader Comments */}
          <PostComments
            postId={post.id}
            initialComments={mergedComments}
            blushBg={db.settings.blushBg}
            charcoalInk={db.settings.charcoalInk}
          />
        </article>

        {/* Right 30% Sidebar */}
        {showSidebar && (
          <Sidebar
            settings={db.settings}
            categories={categories}
            popularPosts={slimPostsForClient(publishedPosts.slice(0, 4))}
            galleryImages={galleryImages}
            bannerAds={activeBannerAds}
            targetType="post"
            targetId={post.id}
            entityAdsEnabled={post.adsEnabled !== false}
          />
        )}
      </main>
    </div>
  );
}
