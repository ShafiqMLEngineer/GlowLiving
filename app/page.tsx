import React from 'react';
import {
  getActiveBannerAds,
  getCategoryCounts,
  getPublishedPosts,
  readDb,
  slimPostsForClient,
} from '@/lib/db';
import HomeFeedClient from '@/components/HomeFeedClient';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const db = await readDb();
  const categories = await getCategoryCounts(db);
  const publishedPosts = slimPostsForClient(getPublishedPosts(db.posts));
  const activeBannerAds = getActiveBannerAds(db.bannerAds);

  return (
    <HomeFeedClient
      settings={db.settings}
      categories={categories}
      posts={publishedPosts}
      bannerAds={activeBannerAds}
    />
  );
}
