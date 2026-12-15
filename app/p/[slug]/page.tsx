import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import StaticPageView from '@/components/StaticPageView';
import {
  findPageBySlug,
  getActiveBannerAds,
  getCategoryCounts,
  getPublishedPosts,
  readDb,
} from '@/lib/db';

export const dynamic = 'force-dynamic';

interface DynamicPageProps {
  params: { slug: string };
}

export async function generateMetadata({ params }: DynamicPageProps): Promise<Metadata> {
  const db = await readDb();
  const page = findPageBySlug(db.pages, params.slug);
  if (!page) return { title: `Page Not Found | ${db.settings.siteTitle}` };
  return {
    title: page.seoTitle || `${page.title} | ${db.settings.siteTitle}`,
    description: page.seoDescription || page.subtitle || db.settings.seoDescription,
  };
}

export default async function CustomStaticPage({ params }: DynamicPageProps) {
  const db = await readDb();
  const page = findPageBySlug(db.pages, params.slug);
  if (!page) notFound();
  const categories = await getCategoryCounts(db);

  return (
    <StaticPageView
      page={page}
      settings={db.settings}
      categories={categories}
      posts={getPublishedPosts(db.posts)}
      bannerAds={getActiveBannerAds(db.bannerAds)}
    />
  );
}
