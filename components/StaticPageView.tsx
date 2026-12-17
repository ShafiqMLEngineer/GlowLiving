import React from 'react';
import Link from 'next/link';
import AdSlot from '@/components/AdSlot';
import EditorialAdBody from '@/components/EditorialAdBody';
import ArticleLightboxRegion from '@/components/ArticleLightboxRegion';
import Sidebar from '@/components/Sidebar';
import ContactFormClient from '@/components/ContactFormClient';
import { slimPostsForClient } from '@/lib/db';
import { sanitizeEditorialHtml } from '@/lib/sanitize';
import { BannerAdItem, CategoryItem, PageItem, PostItem, SiteSettings } from '@/types/blog';

interface StaticPageViewProps {
  page: PageItem;
  settings: SiteSettings;
  categories: (CategoryItem & { count: number })[];
  posts: PostItem[];
  bannerAds?: BannerAdItem[];
  showContactForm?: boolean;
}

export default function StaticPageView({
  page,
  settings,
  categories,
  posts,
  bannerAds,
  showContactForm = false,
}: StaticPageViewProps) {
  const safeContent = sanitizeEditorialHtml(page.content);
  const publishedPosts = posts.filter((p) => p.status !== 'draft');
  const sidebarPopularPosts = slimPostsForClient(publishedPosts.slice(0, 4));
  const galleryImages = publishedPosts.slice(0, 6).map((p) => p.imageUrl);
  const sections = settings.layout?.sections;
  const showSidebar = sections?.sidebar ?? true;
  const adsEnabled = (sections?.adsEnabled ?? true) && page.adsEnabled !== false;

  return (
    <div style={{ backgroundColor: settings.blushBg, color: settings.charcoalInk }}>
      <AdSlot
        slot="header"
        adCode={settings.adCodes.header}
        bannerAds={bannerAds}
        adsEnabled={adsEnabled}
        targetType="page"
        targetId={page.id}
        className="max-w-[1200px] mx-auto px-5 pt-6"
      />

      <main
        className={`max-w-[1200px] mx-auto px-5 py-6 grid grid-cols-1 gap-8 items-start ${
          showSidebar ? 'lg:grid-cols-[minmax(0,7fr)_minmax(0,3fr)]' : ''
        }`}
      >
        <article
          style={{ backgroundColor: settings.surfaceWhite }}
          className="rounded-xl p-6 sm:p-8 shadow-[0_10px_28px_rgba(43,43,43,0.06)] min-w-0"
        >
          <nav aria-label="Breadcrumb" className="text-xs text-[#6B6266] flex flex-wrap gap-1.5 mb-4">
            <Link href="/" className="hover:underline">
              Home
            </Link>
            <span>/</span>
            <span className="text-[#2B2B2B]">{page.title}</span>
          </nav>

          <h1 className="font-display text-2xl sm:text-3xl font-bold mb-2">
            {page.title}
          </h1>
          {page.subtitle && (
            <p className="text-sm text-[#6B6266] mb-6">{page.subtitle}</p>
          )}

          <ArticleLightboxRegion postTitle={page.title}>
            <EditorialAdBody
              html={safeContent}
              bannerAds={bannerAds}
              adsEnabled={adsEnabled}
              targetType="page"
              targetId={page.id}
            />
          </ArticleLightboxRegion>

          {showContactForm && (
            <ContactFormClient
              blushBg={settings.blushBg}
              charcoalInk={settings.charcoalInk}
            />
          )}
        </article>

        {showSidebar && (
          <Sidebar
            settings={settings}
            categories={categories}
            popularPosts={sidebarPopularPosts}
            galleryImages={galleryImages}
            bannerAds={bannerAds}
            targetType="page"
            targetId={page.id}
            entityAdsEnabled={page.adsEnabled !== false}
          />
        )}
      </main>
    </div>
  );
}
