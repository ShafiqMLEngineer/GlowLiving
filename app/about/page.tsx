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

export async function generateMetadata(): Promise<Metadata> {
  const db = await readDb();
  const page = findPageBySlug(db.pages, 'about');
  return {
    title: page?.seoTitle || `About Us | ${db.settings.siteTitle}`,
    description: page?.seoDescription || db.settings.seoDescription,
  };
}

export default async function AboutPage() {
  const db = await readDb();
  const page = findPageBySlug(db.pages, 'about');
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
