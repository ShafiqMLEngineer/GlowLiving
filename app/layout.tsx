import React from 'react';
import type { Metadata } from 'next';
import './globals.css';
import {
  getActiveBannerAds,
  getPublishedPosts,
  readDb,
  slimPagesForNav,
  slimPostsForClient,
} from '@/lib/db';
import { AdSlotProvider } from '@/components/AdSlot';
import { FirebaseProvider } from '@/lib/firebaseProvider';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import CookieConsent from '@/components/CookieConsent';
import RouteTransitionShell from '@/components/RouteTransitionShell';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const db = await readDb();
  const baseUrl =
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.APP_URL ||
    'http://localhost:3000';

  const ogImage = db.settings.banner1?.imageUrl || db.settings.logoUrl || undefined;

  return {
    metadataBase: new URL(baseUrl),
    title: db.settings.seoTitle || db.settings.siteTitle,
    description: db.settings.seoDescription || db.settings.tagline,
    icons: {
      icon: db.settings.faviconUrl || '/favicon.svg',
      shortcut: db.settings.faviconUrl || '/favicon.svg',
      apple: db.settings.faviconUrl || '/favicon.svg',
    },
    alternates: {
      types: {
        'application/rss+xml': '/rss.xml',
      },
    },
    openGraph: {
      type: 'website',
      title: db.settings.seoTitle || db.settings.siteTitle,
      description: db.settings.seoDescription || db.settings.tagline,
      siteName: db.settings.siteTitle,
      ...(ogImage ? { images: [{ url: ogImage }] } : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title: db.settings.seoTitle || db.settings.siteTitle,
      description: db.settings.seoDescription || db.settings.tagline,
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const db = await readDb();
  const publishedPosts = getPublishedPosts(db.posts);
  const slimPosts = slimPostsForClient(publishedPosts);
  const slimPages = slimPagesForNav(db.pages);
  const activeBannerAds = getActiveBannerAds(db.bannerAds);
  const baseUrl =
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.APP_URL ||
    'http://localhost:3000';

  const organizationLd = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: db.settings.siteTitle,
    url: baseUrl,
    description: db.settings.seoDescription,
    sameAs: [
      db.settings.pinterestUrl,
      db.settings.facebookUrl,
      `https://instagram.com/${db.settings.instagramHandle.replace(/^@/, '')}`,
    ].filter(Boolean),
  };

  return (
    <html
      lang="en"
      style={
        {
          '--bb-blush': db.settings.blushBg,
          '--bb-white': db.settings.surfaceWhite,
          '--bb-charcoal': db.settings.charcoalInk,
          '--bb-sage': db.settings.sageAccent,
          '--bb-badge': db.settings.blushBadgeBg,
        } as React.CSSProperties
      }
    >
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://res.cloudinary.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,500;0,600;0,700;1,400&family=Poppins:wght@400;500;600;700&display=swap"
        />
      </head>
      <body
        style={{
          backgroundColor: db.settings.blushBg,
          color: db.settings.charcoalInk,
        }}
        className="antialiased selection:bg-[#8A9A8B]/20 min-h-screen flex flex-col"
      >
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationLd) }}
        />
        <FirebaseProvider>
          <AdSlotProvider>
            <SiteHeader
              settings={db.settings}
              categories={db.categories}
              posts={slimPosts}
              pages={slimPages}
            />
            <RouteTransitionShell>{children}</RouteTransitionShell>
            <SiteFooter
              settings={db.settings}
              posts={slimPosts}
              pages={slimPages}
              bannerAds={activeBannerAds}
            />
            <CookieConsent />
          </AdSlotProvider>
        </FirebaseProvider>
      </body>
    </html>
  );
}
