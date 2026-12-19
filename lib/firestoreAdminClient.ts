'use client';

import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { isConfiguredAdminEmail } from '@/lib/adminConfig';
import { uploadToCloudinary, uploadToCloudinaryWithMeta } from '@/lib/cloudinary';
import {
  buildPostDraftId,
  isDefinitiveAuthSessionError,
  isPermissionDeniedError,
  isTransientNetworkError,
  PostDraftSnapshot,
} from '@/lib/draftAutosave';
import { normalizeAffiliateProducts } from '@/lib/affiliateProducts';
import { normalizeTextAlignment } from '@/lib/editorUtils';
import { auth, db as firestoreDb } from '@/lib/firebase';
import { getFirestoreErrorCode, handleFirestoreError, OperationType } from '@/lib/firestoreErrors';
import { sanitizeEditorialHtml } from '@/lib/sanitize';
import { validateAndProcessAdCode } from '@/lib/adSanitizer';
import {
  CORE_PAGE_SLUGS,
  emailToSubscriberDocId,
  isValidFirestoreId,
  normalizeTagList,
  SCHEMA_LIMITS,
  slugifyText,
  validatePostPayload,
} from '@/lib/validation';
import { normalizeAdParagraphIndex } from '@/lib/adTargeting';
import {
  AdPlacement,
  AdTargetType,
  BannerAdItem,
  BlogDatabase,
  CategoryItem,
  ContactMessage,
  HomepageSectionId,
  LayoutSettings,
  PageItem,
  PostDraft,
  PostDraftStatus,
  PostItem,
  PostStatus,
  SiteSettings,
} from '@/types/blog';

export interface SubscriberRecord {
  id: string;
  email: string;
  subscribedAt?: unknown;
}

const DEFAULT_ADS_TXT = 'google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0\n';

const DEFAULT_HOMEPAGE_ORDER: HomepageSectionId[] = [
  'homepageBanners',
  'heroSlider',
  'trendingPosts',
  'homepageAd',
  'latestPosts',
];

export const CLIENT_DEFAULT_LAYOUT: LayoutSettings = {
  sections: {
    topBar: true,
    header: true,
    navigation: true,
    homepageBanners: true,
    heroSlider: true,
    trendingPosts: true,
    latestPosts: true,
    sidebar: true,
    sidebarAuthor: true,
    sidebarCategories: true,
    sidebarPopular: true,
    sidebarInstagram: true,
    sidebarNewsletter: true,
    adsEnabled: true,
    homepageNewsletter: true,
    footer: true,
  },
  homepageOrder: [...DEFAULT_HOMEPAGE_ORDER],
  trendingTitle: 'Trending Now',
  latestTitle: 'Latest Stories',
  newsletterTitle: '',
  newsletterSubtitle: '',
  sidebarPopularTitle: 'Popular Posts',
  sidebarCategoriesTitle: 'Categories',
  postsPerPage: 4,
};

const ADMIN_VERIFY_CACHE_TTL_MS = 30 * 60 * 1000;
let cachedVerifiedAdmin: { uid: string; email: string; expiresAt: number } | null = null;

export function clearVerifiedAdminCache(): void {
  cachedVerifiedAdmin = null;
}

function utf8CodePointLength(cp: number): number {
  if (cp <= 0x7f) return 1;
  if (cp <= 0x7ff) return 2;
  if (cp <= 0xffff) return 3;
  return 4;
}

function truncateUtf8(input: string, maxBytes: number): string {
  if (!input || maxBytes <= 0) return '';
  if (input.length * 4 <= maxBytes) return input;
  let bytes = 0;
  let i = 0;
  while (i < input.length) {
    const cp = input.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    const cpBytes = utf8CodePointLength(cp);
    if (bytes + cpBytes > maxBytes) break;
    bytes += cpBytes;
    i += step;
  }
  return i === input.length ? input : input.slice(0, i);
}

function isFirestoreNotFoundError(err: unknown): boolean {
  const code = getFirestoreErrorCode(err).toLowerCase();
  return code === 'not-found' || code === 'firestore/not-found';
}

function isRetryableAuthCode(err: unknown): boolean {
  const code = getFirestoreErrorCode(err).toLowerCase();
  return (
    code === 'unauthenticated' ||
    code === 'firestore/unauthenticated' ||
    code === 'permission-denied' ||
    code === 'firestore/permission-denied' ||
    code.includes('unauthenticated') ||
    isPermissionDeniedError(err)
  );
}

async function requireVerifiedAdminUser(
  operationType: OperationType,
  path: string,
  options?: { forceRefreshToken?: boolean }
): Promise<User> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady().catch(() => {});
  }
  const currentUser = auth.currentUser;
  if (!currentUser) {
    cachedVerifiedAdmin = null;
    handleFirestoreError(
      new Error('Authentication required: sign in as zsham433@gmail.com to access admin Firestore.'),
      operationType,
      path
    );
  }
  const normalizedEmail = (currentUser.email || '').trim().toLowerCase();
  if (!isConfiguredAdminEmail(normalizedEmail)) {
    cachedVerifiedAdmin = null;
    handleFirestoreError(
      new Error('Unauthorized access: only zsham433@gmail.com can perform admin Firestore operations.'),
      operationType,
      path
    );
  }
  if (!currentUser.emailVerified) {
    cachedVerifiedAdmin = null;
    handleFirestoreError(
      new Error('Email verification is required for zsham433@gmail.com before writing to Firestore.'),
      operationType,
      path
    );
  }

  try {
    await currentUser.getIdToken(Boolean(options?.forceRefreshToken));
  } catch (err) {
    if (!isTransientNetworkError(err)) {
      cachedVerifiedAdmin = null;
    }
    handleFirestoreError(err, operationType, path);
  }

  const now = Date.now();
  const isCachedVerified =
    cachedVerifiedAdmin &&
    cachedVerifiedAdmin.uid === currentUser.uid &&
    cachedVerifiedAdmin.email === normalizedEmail &&
    cachedVerifiedAdmin.expiresAt > now;

  if (
    operationType !== OperationType.GET &&
    operationType !== OperationType.LIST &&
    !isCachedVerified
  ) {
    const userRef = doc(firestoreDb, 'users', currentUser.uid);
    try {
      const userSnap = await getDoc(userRef);
      if (!userSnap.exists()) {
        await setDoc(userRef, {
          uid: currentUser.uid,
          email: normalizedEmail,
          role: 'admin',
          createdAt: serverTimestamp(),
        });
      } else {
        const role = (userSnap.data() as { role?: string }).role;
        if (role !== 'admin') {
          cachedVerifiedAdmin = null;
          handleFirestoreError(
            new Error(`Unauthorized access: users/${currentUser.uid} does not have admin role.`),
            operationType,
            `users/${currentUser.uid}`
          );
        }
      }
      cachedVerifiedAdmin = {
        uid: currentUser.uid,
        email: normalizedEmail,
        expiresAt: now + ADMIN_VERIFY_CACHE_TTL_MS,
      };
    } catch (err) {
      if (!isTransientNetworkError(err)) {
        cachedVerifiedAdmin = null;
      }
      handleFirestoreError(err, operationType, `users/${currentUser.uid}`);
    }
  }

  return currentUser;
}

async function withAdminTokenRefreshRetry<T>(
  operationType: OperationType,
  path: string,
  fn: (user: User) => Promise<T>
): Promise<T> {
  const user = await requireVerifiedAdminUser(operationType, path);
  try {
    return await fn(user);
  } catch (err) {
    if (!isRetryableAuthCode(err) || !auth.currentUser) {
      throw err;
    }
    try {
      await auth.currentUser.getIdToken(true);
    } catch (refreshErr) {
      if (isDefinitiveAuthSessionError(refreshErr)) {
        cachedVerifiedAdmin = null;
        handleFirestoreError(refreshErr, operationType, path);
      }
      throw err;
    }
    cachedVerifiedAdmin = null;
    return fn(auth.currentUser);
  }
}

function cleanSettingsForFirestore(
  settings: SiteSettings,
  adsTxt?: string
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    siteTitle: (settings.siteTitle || 'Glow Living Decor').trim().slice(0, 120),
    tagline: (settings.tagline || '').trim().slice(0, 300),
    logoUrl: (settings.logoUrl || '').trim().slice(0, 1000),
    logoSize: Math.max(24, Math.min(140, Math.round(Number(settings.logoSize ?? 56) || 56))),
    showTitleWithLogo: settings.showTitleWithLogo ?? true,
    faviconUrl: (settings.faviconUrl || '/favicon.svg').trim().slice(0, 1000),
    seoTitle: (settings.seoTitle || '').trim().slice(0, 200),
    seoDescription: (settings.seoDescription || '').trim().slice(0, 500),
    contactEmail: (settings.contactEmail || 'Zsham433@gmail.com').trim().slice(0, 120),
    instagramHandle: (settings.instagramHandle || '').trim().slice(0, 100),
    pinterestUrl: (settings.pinterestUrl || '').trim().slice(0, 500),
    facebookUrl: (settings.facebookUrl || '').trim().slice(0, 500),
    followItActionUrl: (settings.followItActionUrl || '').trim().slice(0, 500),
    authorName: (settings.authorName || '').trim().slice(0, 100),
    authorRole: (settings.authorRole || '').trim().slice(0, 120),
    authorBio: (settings.authorBio || '').trim().slice(0, 600),
    authorAvatar: (settings.authorAvatar || '').trim().slice(0, 1000),
    blushBg: (settings.blushBg || '#FFF0F5').trim().slice(0, 32),
    surfaceWhite: (settings.surfaceWhite || '#FFFFFF').trim().slice(0, 32),
    charcoalInk: (settings.charcoalInk || '#2B2B2B').trim().slice(0, 32),
    sageAccent: (settings.sageAccent || '#8A9A8B').trim().slice(0, 32),
    blushBadgeBg: (settings.blushBadgeBg || '#FCE4EC').trim().slice(0, 32),
    footerCopyright: (
      settings.footerCopyright || `© 2026 ${settings.siteTitle}. All rights reserved.`
    )
      .trim()
      .slice(0, 200),
    navLinks: Array.isArray(settings.navLinks) ? settings.navLinks.slice(0, 30) : [],
    footerLinks: Array.isArray(settings.footerLinks) ? settings.footerLinks.slice(0, 30) : [],
    layout: settings.navManaged
      ? { ...(settings.layout || CLIENT_DEFAULT_LAYOUT), navManaged: true }
      : settings.layout || CLIENT_DEFAULT_LAYOUT,
    adCodes: settings.adCodes || {
      header: '',
      inArticle: '',
      sidebar: '',
      footer: '',
      autoAdsHead: '',
    },
    updatedAt: new Date().toISOString().slice(0, 10),
  };

  if (settings.banner1 && typeof settings.banner1 === 'object') {
    payload.banner1 = settings.banner1;
  }
  if (settings.banner2 && typeof settings.banner2 === 'object') {
    payload.banner2 = settings.banner2;
  }
  if (typeof adsTxt === 'string') {
    payload.adsTxt = adsTxt.slice(0, 50000);
  }
  return payload;
}

function cleanPostForFirestore(post: PostItem): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: post.id,
    slug: post.slug.slice(0, SCHEMA_LIMITS.slugMax),
    title: post.title.slice(0, SCHEMA_LIMITS.titleMax),
    category: post.category.slice(0, SCHEMA_LIMITS.categoryNameMax),
    categorySlug: post.categorySlug.slice(0, 100),
    tags: normalizeTagList(post.tags),
    status: post.status === 'draft' ? 'draft' : 'published',
    excerpt: (post.excerpt || '').slice(0, SCHEMA_LIMITS.excerptMax),
    content: (post.content || '<p></p>').slice(0, SCHEMA_LIMITS.contentMax),
    imageUrl: (post.imageUrl || '').slice(0, SCHEMA_LIMITS.urlMax),
    author: (post.author || '').slice(0, 100),
    publishedAt: (post.publishedAt || new Date().toISOString().slice(0, 10)).slice(0, 40),
    updatedAt: (post.updatedAt || new Date().toISOString().slice(0, 10)).slice(0, 40),
    readTime: (post.readTime || '5 min read').slice(0, 40),
    featuredInSlider: Boolean(post.featuredInSlider),
    trending: Boolean(post.trending),
    seoTitle: (post.seoTitle || '').slice(0, 240),
    seoDescription: (post.seoDescription || '').slice(0, 500),
    comments: Array.isArray(post.comments) ? post.comments.slice(0, 50) : [],
    adsEnabled: post.adsEnabled !== false,
  };
  const alignDesktop = normalizeTextAlignment(post.textAlignDesktop);
  const alignMobile = normalizeTextAlignment(post.textAlignMobile);
  if (alignDesktop) payload.textAlignDesktop = alignDesktop;
  if (alignMobile) payload.textAlignMobile = alignMobile;
  if (post.textAlignHeadings === false) payload.textAlignHeadings = false;
  if (post.textAlignOverride === true) payload.textAlignOverride = true;
  if (post.tocEnabled === true) payload.tocEnabled = true;
  const affiliateProducts = normalizeAffiliateProducts(post.affiliateProducts);
  if (affiliateProducts.length > 0) payload.affiliateProducts = affiliateProducts;
  return payload;
}

function cleanCategoryForFirestore(cat: CategoryItem): Record<string, unknown> {
  return {
    id: cat.id,
    name: cat.name.slice(0, 80),
    slug: slugifyText(cat.slug || cat.name).slice(0, 100),
    group: cat.group.slice(0, 80),
    description: (cat.description || '').slice(0, 400),
    imageUrl: (cat.imageUrl || '').trim().slice(0, SCHEMA_LIMITS.urlMax),
  };
}

function cleanPageForFirestore(page: PageItem): Record<string, unknown> {
  return {
    id: page.id,
    slug: slugifyText(page.slug || page.title).slice(0, 120),
    title: page.title.slice(0, 160),
    subtitle: (page.subtitle || '').slice(0, 400),
    content: (page.content || '<p></p>').slice(0, SCHEMA_LIMITS.contentMax),
    seoTitle: (page.seoTitle || '').slice(0, 240),
    seoDescription: (page.seoDescription || '').slice(0, 500),
    showInNav: Boolean(page.showInNav),
    showInFooter: Boolean(page.showInFooter),
    updatedAt: (page.updatedAt || new Date().toISOString().slice(0, 10)).slice(0, 40),
    adsEnabled: page.adsEnabled !== false,
  };
}

export function collectKnownMediaUrls(
  posts: PostItem[],
  settings?: SiteSettings | null,
  categories?: CategoryItem[],
  extraUrls: string[] = []
): string[] {
  const urls = new Set<string>(extraUrls.filter(Boolean));
  if (settings) {
    if (settings.logoUrl) urls.add(settings.logoUrl);
    if (settings.faviconUrl && settings.faviconUrl !== '/favicon.svg') urls.add(settings.faviconUrl);
    if (settings.authorAvatar) urls.add(settings.authorAvatar);
    if (settings.banner1?.imageUrl) urls.add(settings.banner1.imageUrl);
    if (settings.banner2?.imageUrl) urls.add(settings.banner2.imageUrl);
  }
  for (const cat of categories || []) {
    if (cat.imageUrl) urls.add(cat.imageUrl);
  }
  for (const post of posts) {
    if (post.imageUrl) urls.add(post.imageUrl);
    const imgRegex = /<img[^>]+src=["']([^"']+)["']/gi;
    let m: RegExpExecArray | null;
    while ((m = imgRegex.exec(post.content || '')) !== null) {
      if (m[1]) urls.add(m[1]);
    }
  }
  return Array.from(urls);
}

/**
 * Reads live Firestore collections for the verified admin user without performing
 * any automatic unauthenticated or background batch writes.
 */
export async function fetchAdminDatabaseFromFirestore(seedFallback: BlogDatabase): Promise<{
  seeded: boolean;
  db: BlogDatabase;
  adsTxt: string;
  subscribers: SubscriberRecord[];
}> {
  await requireVerifiedAdminUser(OperationType.LIST, 'settings/site');

  let settingsSnap;
  let categories: CategoryItem[] = [];
  let posts: PostItem[] = [];
  let pages: PageItem[] = [];
  let bannerAds: BannerAdItem[] = [];
  let contactMessages: ContactMessage[] = [];
  let subscribers: SubscriberRecord[] = [];

  try {
    const [fetchedSettings, catSnap, postSnap, pageSnap, adsSnap, msgSnap, subSnap] =
      await Promise.all([
        getDoc(doc(firestoreDb, 'settings', 'site')),
        getDocs(query(collection(firestoreDb, 'categories'), limit(100))),
        getDocs(query(collection(firestoreDb, 'posts'), limit(200))),
        getDocs(query(collection(firestoreDb, 'pages'), limit(50))),
        getDocs(query(collection(firestoreDb, 'bannerAds'), limit(50))),
        getDocs(
          query(collection(firestoreDb, 'contactMessages'), orderBy('createdAt', 'desc'), limit(100))
        ),
        getDocs(query(collection(firestoreDb, 'newsletterSubscribers'), limit(200))),
      ]);
    settingsSnap = fetchedSettings;

    categories = catSnap.docs.map((d) => ({ ...(d.data() as CategoryItem), id: d.id }));
    posts = postSnap.docs
      .map((d) => ({ ...(d.data() as PostItem), id: d.id }))
      .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
    pages = pageSnap.docs.map((d) => ({ ...(d.data() as PageItem), id: d.id }));
    bannerAds = adsSnap.docs.map((d) => ({ ...(d.data() as BannerAdItem), id: d.id }));
    contactMessages = msgSnap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const rawCreated = data.createdAt as { toDate?: () => Date } | string | undefined;
      const createdAt =
        typeof rawCreated === 'string'
          ? rawCreated
          : rawCreated && typeof rawCreated.toDate === 'function'
            ? rawCreated.toDate().toISOString()
            : new Date().toISOString();
      return {
        id: d.id,
        name: String(data.name || ''),
        email: String(data.email || ''),
        subject: String(data.subject || ''),
        message: String(data.message || ''),
        createdAt,
      };
    });
    subscribers = subSnap.docs.map((d) => {
      const data = d.data() as { email?: string; subscribedAt?: unknown };
      return {
        id: d.id,
        email: String(data.email || ''),
        subscribedAt: data.subscribedAt,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin-collections');
  }

  const hasSettings = settingsSnap.exists();
  const rawSettings = (hasSettings ? settingsSnap.data() : seedFallback.settings) as SiteSettings & {
    adsTxt?: string;
  };
  const { adsTxt = DEFAULT_ADS_TXT, ...settings } = rawSettings;

  console.info('[Firestore] Loaded live admin database:', {
    hasSettings,
    posts: posts.length,
    categories: categories.length,
    pages: pages.length,
    bannerAds: bannerAds.length,
    contactMessages: contactMessages.length,
    subscribers: subscribers.length,
  });

  return {
    seeded: hasSettings,
    db: {
      settings: {
        ...seedFallback.settings,
        ...settings,
        layout: settings.layout || CLIENT_DEFAULT_LAYOUT,
      },
      categories,
      posts,
      pages,
      bannerAds,
      contactMessages,
      newsletterSubscribers: subscribers.map((s) => s.email),
    },
    adsTxt,
    subscribers,
  };
}

/**
 * Explicitly triggered by the authenticated administrator (zsham433@gmail.com)
 * to fill missing seed documents per collection without overwriting existing edits.
 */
export async function migrateJsonToFirestore(
  seedDb: BlogDatabase,
  adsTxt = DEFAULT_ADS_TXT
): Promise<{ counts: Record<string, number> }> {
  await requireVerifiedAdminUser(OperationType.WRITE, 'settings/site');

  const [settingsSnap, catSnap, postSnap, pageSnap, adsSnap] = await Promise.all([
    getDoc(doc(firestoreDb, 'settings', 'site')),
    getDocs(query(collection(firestoreDb, 'categories'), limit(100))),
    getDocs(query(collection(firestoreDb, 'posts'), limit(200))),
    getDocs(query(collection(firestoreDb, 'pages'), limit(50))),
    getDocs(query(collection(firestoreDb, 'bannerAds'), limit(50))),
  ]);

  const existingCategoryIds = new Set(catSnap.docs.map((d) => d.id));
  const existingPostIds = new Set(postSnap.docs.map((d) => d.id));
  const existingPageIds = new Set(pageSnap.docs.map((d) => d.id));
  const existingAdIds = new Set(adsSnap.docs.map((d) => d.id));

  const counts = {
    settings: 0,
    categories: 0,
    posts: 0,
    pages: 0,
    bannerAds: 0,
  };

  if (!settingsSnap.exists()) {
    try {
      await setDoc(
        doc(firestoreDb, 'settings', 'site'),
        cleanSettingsForFirestore(seedDb.settings, adsTxt)
      );
      counts.settings = 1;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'settings/site');
    }
  }

  const missingCats = (seedDb.categories || []).filter((c) => !existingCategoryIds.has(c.id));
  if (missingCats.length > 0) {
    const catBatch = writeBatch(firestoreDb);
    for (const cat of missingCats) {
      catBatch.set(doc(firestoreDb, 'categories', cat.id), cleanCategoryForFirestore(cat));
    }
    try {
      await catBatch.commit();
      counts.categories = missingCats.length;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'categories');
    }
  }

  const missingPosts = (seedDb.posts || []).filter((p) => !existingPostIds.has(p.id));
  if (missingPosts.length > 0) {
    const postBatch = writeBatch(firestoreDb);
    for (const post of missingPosts) {
      postBatch.set(doc(firestoreDb, 'posts', post.id), cleanPostForFirestore(post));
    }
    try {
      await postBatch.commit();
      counts.posts = missingPosts.length;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'posts');
    }

    // Write nested comments only AFTER parent posts have been committed
    const commentEntries: { postId: string; comment: NonNullable<PostItem['comments']>[number] }[] =
      [];
    for (const post of missingPosts) {
      for (const c of post.comments || []) {
        commentEntries.push({ postId: post.id, comment: c });
      }
    }
    if (commentEntries.length > 0) {
      const commentBatch = writeBatch(firestoreDb);
      for (const entry of commentEntries) {
        commentBatch.set(
          doc(firestoreDb, 'posts', entry.postId, 'comments', entry.comment.id),
          {
            id: entry.comment.id,
            postId: entry.postId,
            author: entry.comment.author.slice(0, 60),
            date: entry.comment.date.slice(0, 40),
            body: entry.comment.body.slice(0, 1000),
            createdAt: serverTimestamp(),
          }
        );
      }
      try {
        await commentBatch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'posts/comments');
      }
    }
  }

  const missingPages = (seedDb.pages || []).filter((p) => !existingPageIds.has(p.id));
  if (missingPages.length > 0) {
    const pageBatch = writeBatch(firestoreDb);
    for (const page of missingPages) {
      pageBatch.set(doc(firestoreDb, 'pages', page.id), cleanPageForFirestore(page));
    }
    try {
      await pageBatch.commit();
      counts.pages = missingPages.length;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'pages');
    }
  }

  const missingAds = (seedDb.bannerAds || []).filter((a) => !existingAdIds.has(a.id));
  if (missingAds.length > 0) {
    const adBatch = writeBatch(firestoreDb);
    for (const ad of missingAds) {
      adBatch.set(doc(firestoreDb, 'bannerAds', ad.id), {
        id: ad.id,
        name: ad.name.slice(0, 120),
        placement: ad.placement,
        code: ad.code.slice(0, 20000),
        enabled: Boolean(ad.enabled),
        updatedAt: ad.updatedAt || new Date().toISOString().slice(0, 10),
      });
    }
    try {
      await adBatch.commit();
      counts.bannerAds = missingAds.length;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'bannerAds');
    }
  }

  console.info('[Firestore] Admin seed sync completed:', counts);
  return { counts };
}

// --- CLOUDINARY IMAGE UPLOAD HELPERS ---
export async function uploadImageToCloudinary(
  file: File
): Promise<{ ok: true; url: string; reused: boolean } | { ok: false; error: string }> {
  try {
    const { url, reused } = await uploadToCloudinaryWithMeta(file);
    return { ok: true, url, reused };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Cloudinary upload failed.';
    return { ok: false, error: msg };
  }
}

export async function migratePublicImagesToCloudinary(
  localPaths: string[],
  currentDb: BlogDatabase
): Promise<{
  uploadedMap: Record<string, string>;
  updatedPosts: PostItem[];
  updatedSettings: SiteSettings;
  error?: string;
}> {
  await requireVerifiedAdminUser(OperationType.WRITE, 'settings/site');

  const uploadedMap: Record<string, string> = {};

  for (const localPath of localPaths) {
    if (!localPath.startsWith('/')) continue;
    try {
      const response = await fetch(localPath);
      if (!response.ok) continue;
      const blob = await response.blob();
      const filename = localPath.split('/').pop() || 'image.jpg';
      const file = new File([blob], filename, { type: blob.type || 'image/jpeg' });
      const secureUrl = await uploadToCloudinary(file);
      uploadedMap[localPath] = secureUrl;
    } catch (err) {
      return {
        uploadedMap,
        updatedPosts: currentDb.posts,
        updatedSettings: currentDb.settings,
        error: err instanceof Error ? err.message : 'Cloudinary migration failed.',
      };
    }
  }

  const batch = writeBatch(firestoreDb);
  const updatedPosts = currentDb.posts.map((post) => {
    const mappedImage = uploadedMap[post.imageUrl] || post.imageUrl;
    let nextContent = post.content;
    for (const [oldPath, remoteUrl] of Object.entries(uploadedMap)) {
      nextContent = nextContent.split(oldPath).join(remoteUrl);
    }
    const nextPost = { ...post, imageUrl: mappedImage, content: nextContent };
    if (mappedImage !== post.imageUrl || nextContent !== post.content) {
      batch.set(doc(firestoreDb, 'posts', post.id), cleanPostForFirestore(nextPost));
    }
    return nextPost;
  });

  const s = currentDb.settings;
  const updatedSettings: SiteSettings = {
    ...s,
    logoUrl: uploadedMap[s.logoUrl] || s.logoUrl,
    authorAvatar: uploadedMap[s.authorAvatar] || s.authorAvatar,
    banner1: {
      ...s.banner1,
      imageUrl: uploadedMap[s.banner1.imageUrl] || s.banner1.imageUrl,
    },
    banner2: {
      ...s.banner2,
      imageUrl: uploadedMap[s.banner2.imageUrl] || s.banner2.imageUrl,
    },
  };

  const settingsRef = doc(firestoreDb, 'settings', 'site');
  const settingsSnap = await getDoc(settingsRef);
  if (settingsSnap.exists()) {
    batch.update(settingsRef, cleanSettingsForFirestore(updatedSettings));
  } else {
    batch.set(settingsRef, cleanSettingsForFirestore(updatedSettings));
  }

  try {
    await batch.commit();
    console.info('[Cloudinary] Migrated local assets to Cloudinary & Firestore:', uploadedMap);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/site');
  }

  return { uploadedMap, updatedPosts, updatedSettings };
}

// --- FIRESTORE CRUD OPERATIONS ---
export async function fetchPostByIdFromFirestore(postId: string): Promise<PostItem | null> {
  if (!postId || !isValidFirestoreId(postId)) {
    return null;
  }
  await requireVerifiedAdminUser(OperationType.GET, `posts/${postId}`);
  const postRef = doc(firestoreDb, 'posts', postId);
  try {
    const snap = await getDoc(postRef);
    if (!snap.exists()) {
      console.warn('[Firestore] Post doc not found by ID:', postId);
      return null;
    }
    const post = { ...(snap.data() as PostItem), id: snap.id };
    console.info('[Firestore] Loaded post for editing:', { id: post.id, title: post.title });
    return post;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `posts/${postId}`);
  }
}

// --- AUTOMATIC POST DRAFT PERSISTENCE (/postDrafts/{draftId}) ---

function firestoreTimestampToIso(raw: unknown): string | undefined {
  if (typeof raw === 'string' && raw.trim()) return raw;
  if (raw && typeof raw === 'object' && 'toDate' in raw && typeof (raw as { toDate?: unknown }).toDate === 'function') {
    try {
      return (raw as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function mapDocToPostDraft(id: string, data: Record<string, unknown>): PostDraft {
  const alignDesktop = normalizeTextAlignment(
    typeof data.textAlignDesktop === 'string' ? data.textAlignDesktop : undefined
  );
  const alignMobile = normalizeTextAlignment(
    typeof data.textAlignMobile === 'string' ? data.textAlignMobile : undefined
  );
  return {
    id,
    blogId: typeof data.blogId === 'string' && data.blogId ? data.blogId : null,
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
    ownerEmail: typeof data.ownerEmail === 'string' ? data.ownerEmail : '',
    draftStatus: data.draftStatus === 'pending_publish' ? 'pending_publish' : 'editing',
    version: typeof data.version === 'number' && Number.isFinite(data.version) ? Math.floor(data.version) : 1,
    clientUpdatedAt:
      typeof data.clientUpdatedAt === 'number' && Number.isFinite(data.clientUpdatedAt)
        ? Math.floor(data.clientUpdatedAt)
        : Date.now(),
    lastSavedAt: firestoreTimestampToIso(data.lastSavedAt),
    createdAt: firestoreTimestampToIso(data.createdAt),
    updatedAt: firestoreTimestampToIso(data.updatedAt),
    title: typeof data.title === 'string' ? data.title : '',
    slug: typeof data.slug === 'string' ? data.slug : '',
    postStatus: data.postStatus === 'draft' ? 'draft' : 'published',
    category: typeof data.category === 'string' ? data.category : '',
    categorySlug: typeof data.categorySlug === 'string' ? data.categorySlug : '',
    tags: normalizeTagList(data.tags),
    excerpt: typeof data.excerpt === 'string' ? data.excerpt : '',
    content: typeof data.content === 'string' ? data.content : '',
    imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : '',
    author: typeof data.author === 'string' ? data.author : '',
    publishedAt: typeof data.publishedAt === 'string' ? data.publishedAt : '',
    readTime: typeof data.readTime === 'string' ? data.readTime : '',
    featuredInSlider: Boolean(data.featuredInSlider),
    trending: Boolean(data.trending),
    seoTitle: typeof data.seoTitle === 'string' ? data.seoTitle : '',
    seoDescription: typeof data.seoDescription === 'string' ? data.seoDescription : '',
    adsEnabled: data.adsEnabled !== false,
    ...(alignDesktop ? { textAlignDesktop: alignDesktop } : {}),
    ...(alignMobile ? { textAlignMobile: alignMobile } : {}),
    ...(data.textAlignHeadings === false ? { textAlignHeadings: false } : {}),
    ...(data.textAlignOverride === true ? { textAlignOverride: true } : {}),
    ...(data.tocEnabled === true ? { tocEnabled: true } : {}),
    ...(() => {
      const affiliateProducts = normalizeAffiliateProducts(data.affiliateProducts);
      return affiliateProducts.length > 0 ? { affiliateProducts } : {};
    })(),
    ...(typeof data.basePostUpdatedAt === 'string' && data.basePostUpdatedAt
      ? { basePostUpdatedAt: data.basePostUpdatedAt }
      : {}),
  };
}

function clampDraftEpochMs(raw: number): number {
  const floored = Math.floor(Number.isFinite(raw) ? raw : Date.now());
  return Math.max(1_000_000_000_000, Math.min(9_999_999_999_999, floored));
}

export async function fetchAdminPostDraftsFromFirestore(): Promise<PostDraft[]> {
  try {
    return await withAdminTokenRefreshRetry(OperationType.LIST, 'postDrafts', async (currentUser) => {
      const q = query(
        collection(firestoreDb, 'postDrafts'),
        where('ownerUid', '==', currentUser.uid),
        limit(50)
      );
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => mapDocToPostDraft(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.clientUpdatedAt || 0) - (a.clientUpdatedAt || 0));
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'postDrafts');
  }
}

export async function savePostDraftToFirestore(params: {
  draftId: string;
  blogId: string | null;
  version: number;
  clientUpdatedAt: number;
  snapshot: PostDraftSnapshot;
  draftStatus?: PostDraftStatus;
}): Promise<
  | { status: 'saved'; draft: PostDraft }
  | { status: 'stale'; remoteVersion: number; draft: PostDraft }
> {
  const draftId = (params.draftId || '').trim();
  if (!isValidFirestoreId(draftId)) {
    throw new Error('Invalid draft ID.');
  }
  const blogId = params.blogId && params.blogId.trim() ? params.blogId.trim() : null;
  if (blogId !== null && !isValidFirestoreId(blogId)) {
    throw new Error('Invalid linked blog ID.');
  }
  const version = Math.max(1, Math.min(1_000_000_000, Math.floor(params.version)));
  const clientUpdatedAt = clampDraftEpochMs(params.clientUpdatedAt);
  const draftStatus: PostDraftStatus =
    params.draftStatus === 'pending_publish' ? 'pending_publish' : 'editing';

  const draftRef = doc(firestoreDb, 'postDrafts', draftId);
  const snapInput = params.snapshot;
  const safeContent = truncateUtf8(sanitizeEditorialHtml(snapInput.content || ''), SCHEMA_LIMITS.contentMax);
  const alignDesktop = normalizeTextAlignment(snapInput.textAlignDesktop);
  const alignMobile = normalizeTextAlignment(snapInput.textAlignMobile);
  const basePostUpdatedAt = truncateUtf8((snapInput.basePostUpdatedAt || '').trim(), 40);
  const safeTags = normalizeTagList(snapInput.tags)
    .map((t) => truncateUtf8(t, SCHEMA_LIMITS.tagMaxLen))
    .filter(Boolean);

  let parentMissing = false;
  try {
    return await withAdminTokenRefreshRetry(
      OperationType.WRITE,
      `postDrafts/${draftId}`,
      async (currentUser) => {
        const ownerEmail = truncateUtf8(
          (currentUser.email || '').trim().toLowerCase(),
          SCHEMA_LIMITS.emailMax
        );
        const baseFields: Record<string, unknown> = {
          id: draftId,
          blogId,
          ownerUid: currentUser.uid,
          ownerEmail,
          draftStatus,
          version,
          clientUpdatedAt,
          title: truncateUtf8(snapInput.title || '', SCHEMA_LIMITS.titleMax),
          slug: truncateUtf8(snapInput.slug || '', SCHEMA_LIMITS.slugMax),
          postStatus: snapInput.postStatus === 'draft' ? 'draft' : 'published',
          category: truncateUtf8(snapInput.category || '', SCHEMA_LIMITS.categoryNameMax),
          categorySlug: truncateUtf8(snapInput.categorySlug || '', 100),
          tags: safeTags,
          excerpt: truncateUtf8(snapInput.excerpt || '', SCHEMA_LIMITS.excerptMax),
          content: safeContent,
          imageUrl: truncateUtf8(snapInput.imageUrl || '', SCHEMA_LIMITS.urlMax),
          author: truncateUtf8(snapInput.author || '', 100),
          publishedAt: truncateUtf8(snapInput.publishedAt || '', 40),
          readTime: truncateUtf8(snapInput.readTime || '', 40),
          featuredInSlider: Boolean(snapInput.featuredInSlider),
          trending: Boolean(snapInput.trending),
          seoTitle: truncateUtf8(snapInput.seoTitle || '', 240),
          seoDescription: truncateUtf8(snapInput.seoDescription || '', 500),
          adsEnabled: snapInput.adsEnabled !== false,
          ...(alignDesktop ? { textAlignDesktop: alignDesktop } : {}),
          ...(alignMobile ? { textAlignMobile: alignMobile } : {}),
          ...(snapInput.textAlignHeadings === false ? { textAlignHeadings: false } : {}),
          ...(snapInput.textAlignOverride === true ? { textAlignOverride: true } : {}),
          ...(snapInput.tocEnabled === true ? { tocEnabled: true } : {}),
          ...(() => {
            const affiliateProducts = normalizeAffiliateProducts(snapInput.affiliateProducts);
            return affiliateProducts.length > 0 ? { affiliateProducts } : {};
          })(),
          ...(basePostUpdatedAt ? { basePostUpdatedAt } : {}),
        };

        parentMissing = false;
        const result = await runTransaction(firestoreDb, async (tx) => {
          parentMissing = false;
          const existingSnap = await tx.get(draftRef);
          if (existingSnap.exists()) {
            const existingData = existingSnap.data() as Record<string, unknown>;
            if (existingData.ownerUid !== currentUser.uid) {
              const ownerErr = new Error('Missing or insufficient permissions.');
              (ownerErr as Error & { code?: string }).code = 'permission-denied';
              throw ownerErr;
            }
            const existingVersion =
              typeof existingData.version === 'number' && Number.isFinite(existingData.version)
                ? Math.floor(existingData.version)
                : 0;
            if (version <= existingVersion) {
              return {
                status: 'stale' as const,
                remoteVersion: existingVersion,
                draft: mapDocToPostDraft(draftId, existingData),
              };
            }
            const {
              id: _omitId,
              blogId: _omitBlogId,
              ownerUid: _omitOwnerUid,
              ...mutableFields
            } = baseFields;
            const updatePatch: Record<string, unknown> = {
              ...mutableFields,
              updatedAt: serverTimestamp(),
              lastSavedAt: serverTimestamp(),
            };
            const optionalKeys = [
              'textAlignDesktop',
              'textAlignMobile',
              'textAlignHeadings',
              'textAlignOverride',
              'tocEnabled',
              'affiliateProducts',
              'basePostUpdatedAt',
            ] as const;
            for (const key of optionalKeys) {
              if (
                !Object.prototype.hasOwnProperty.call(updatePatch, key) &&
                Object.prototype.hasOwnProperty.call(existingData, key)
              ) {
                updatePatch[key] = deleteField();
              }
            }
            tx.update(draftRef, updatePatch);
          } else {
            if (blogId !== null) {
              const parentSnap = await tx.get(doc(firestoreDb, 'posts', blogId));
              if (!parentSnap.exists()) {
                parentMissing = true;
                return null;
              }
            }
            tx.set(draftRef, {
              ...baseFields,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
              lastSavedAt: serverTimestamp(),
            });
          }

          const nowIso = new Date(clientUpdatedAt).toISOString();
          return {
            status: 'saved' as const,
            draft: mapDocToPostDraft(draftId, {
              ...baseFields,
              lastSavedAt: nowIso,
              updatedAt: nowIso,
              createdAt: existingSnap.exists()
                ? firestoreTimestampToIso((existingSnap.data() as Record<string, unknown>).createdAt) ||
                  nowIso
                : nowIso,
            }),
          };
        });

        if (parentMissing || !result) {
          throw new Error('The linked article no longer exists in Firestore.');
        }
        return result;
      }
    );
  } catch (err) {
    if (parentMissing) throw err;
    handleFirestoreError(err, OperationType.WRITE, `postDrafts/${draftId}`);
  }
}

export async function deletePostDraftFromFirestore(draftId: string): Promise<void> {
  const cleanId = (draftId || '').trim();
  if (!isValidFirestoreId(cleanId)) return;
  const draftRef = doc(firestoreDb, 'postDrafts', cleanId);
  try {
    await withAdminTokenRefreshRetry(
      OperationType.DELETE,
      `postDrafts/${cleanId}`,
      async (currentUser) => {
        await runTransaction(firestoreDb, async (tx) => {
          const snap = await tx.get(draftRef);
          if (!snap.exists()) return;
          const ownerUid = (snap.data() as Record<string, unknown>).ownerUid;
          if (ownerUid === currentUser.uid) {
            tx.delete(draftRef);
          }
        });
      }
    );
  } catch (err) {
    if (isFirestoreNotFoundError(err)) return;
    handleFirestoreError(err, OperationType.DELETE, `postDrafts/${cleanId}`);
  }
}

export async function saveSettingsToFirestore(
  settings: SiteSettings,
  adsTxt?: string
): Promise<SiteSettings> {
  await requireVerifiedAdminUser(OperationType.WRITE, 'settings/site');
  const settingsRef = doc(firestoreDb, 'settings', 'site');
  const payload = cleanSettingsForFirestore(settings, adsTxt);
  try {
    await updateDoc(settingsRef, payload);
  } catch (err) {
    if (isFirestoreNotFoundError(err)) {
      try {
        await setDoc(settingsRef, payload);
      } catch (createErr) {
        handleFirestoreError(createErr, OperationType.CREATE, 'settings/site');
      }
    } else {
      handleFirestoreError(err, OperationType.WRITE, 'settings/site');
    }
  }
  const { navManaged: _omitTopFlag, ...rest } = settings;
  return {
    ...rest,
    layout: (payload.layout as LayoutSettings) || settings.layout,
  };
}

/**
 * Sends only the changed fields of `settings/site` via `updateDoc` (avoiding a
 * pre-read `getDoc` and avoiding rewriting unchanged `adsTxt`, `layout`, or
 * `adCodes`), and skips the write altogether when nothing changed.
 */
export async function patchSettingsInFirestore(
  updates: Partial<SiteSettings>,
  currentSettings: SiteSettings,
  options?: { adsTxt?: string; currentAdsTxt?: string }
): Promise<{ settings: SiteSettings; skipped: boolean }> {
  const nextLayout =
    updates.layout ||
    (updates.navManaged
      ? { ...(currentSettings.layout || CLIENT_DEFAULT_LAYOUT), navManaged: true }
      : currentSettings.layout);

  const merged: SiteSettings = {
    ...currentSettings,
    ...updates,
    ...(nextLayout ? { layout: nextLayout } : {}),
  };

  const nextClean = cleanSettingsForFirestore(
    merged,
    options?.adsTxt !== undefined ? options.adsTxt : options?.currentAdsTxt
  );
  const prevClean = cleanSettingsForFirestore(
    currentSettings,
    options?.currentAdsTxt !== undefined ? options.currentAdsTxt : options?.adsTxt
  );

  const diffPatch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(nextClean)) {
    if (key === 'updatedAt') continue;
    if (JSON.stringify(value) !== JSON.stringify(prevClean[key])) {
      diffPatch[key] = value;
    }
  }

  if (Object.keys(diffPatch).length === 0) {
    return { settings: currentSettings, skipped: true };
  }

  diffPatch.updatedAt = nextClean.updatedAt;

  await requireVerifiedAdminUser(OperationType.UPDATE, 'settings/site');
  const settingsRef = doc(firestoreDb, 'settings', 'site');

  try {
    await updateDoc(settingsRef, diffPatch);
  } catch (err) {
    if (isFirestoreNotFoundError(err)) {
      try {
        await setDoc(settingsRef, nextClean);
      } catch (createErr) {
        handleFirestoreError(createErr, OperationType.CREATE, 'settings/site');
      }
    } else {
      handleFirestoreError(err, OperationType.WRITE, 'settings/site');
    }
  }

  const { navManaged: _omitTopFlag, ...rest } = merged;
  return {
    settings: {
      ...rest,
      layout: (nextClean.layout as LayoutSettings) || merged.layout,
    },
    skipped: false,
  };
}

export async function savePostToFirestore(
  draft: Partial<PostItem>,
  existingPosts: PostItem[],
  categories: CategoryItem[],
  settings: SiteSettings,
  options?: { draftId?: string | null }
): Promise<{ post: PostItem; posts: PostItem[]; deletedDraftIds: string[] }> {
  const isExplicitEdit = Boolean(draft.id && draft.id.trim());
  const generatedNewId = isExplicitEdit
    ? draft.id!.trim()
    : doc(collection(firestoreDb, 'posts')).id;

  const validated = validatePostPayload({
    id: generatedNewId,
    title: draft.title,
    slug: draft.slug,
    content: draft.content,
    status: draft.status,
  });
  if (!validated.ok) {
    throw new Error(validated.error);
  }

  const postOperationType = isExplicitEdit ? OperationType.UPDATE : OperationType.CREATE;
  const postRef = doc(firestoreDb, 'posts', validated.id);
  const existing = existingPosts.find((p) => p.id === validated.id);

  const categoryName = (draft.category || categories[0]?.name || 'Home Decor').trim();
  const matchedCat = categories.find(
    (c) => c.name.toLowerCase() === categoryName.toLowerCase() || c.slug === draft.categorySlug
  );
  const category = matchedCat?.name || categoryName;
  const categorySlug = matchedCat?.slug || slugifyText(categoryName);
  const safeContent = sanitizeEditorialHtml(draft.content || '');
  const safePlain = safeContent.replace(/<[^>]*>/g, '').trim();
  if (!safeContent.trim() || (!safePlain && !/<img\b/i.test(safeContent))) {
    throw new Error('Post content cannot be empty.');
  }
  const tags = normalizeTagList(draft.tags);
  const nowIso = new Date().toISOString().slice(0, 10);

  let uniqueSlug = validated.slug;
  let suffix = 2;
  while (existingPosts.some((p) => p.id !== validated.id && p.slug === uniqueSlug)) {
    uniqueSlug = `${validated.slug}-${suffix++}`;
  }

  const textAlignDesktop =
    'textAlignDesktop' in draft
      ? normalizeTextAlignment(draft.textAlignDesktop)
      : normalizeTextAlignment(existing?.textAlignDesktop);
  const textAlignMobile =
    'textAlignMobile' in draft
      ? normalizeTextAlignment(draft.textAlignMobile)
      : normalizeTextAlignment(existing?.textAlignMobile);
  const textAlignHeadings =
    'textAlignHeadings' in draft
      ? draft.textAlignHeadings === false
        ? false
        : undefined
      : existing?.textAlignHeadings === false
        ? false
        : undefined;
  const textAlignOverride =
    'textAlignOverride' in draft
      ? draft.textAlignOverride === true
        ? true
        : undefined
      : existing?.textAlignOverride === true
        ? true
        : undefined;
  const tocEnabled =
    'tocEnabled' in draft
      ? draft.tocEnabled === true
        ? true
        : undefined
      : existing?.tocEnabled === true
        ? true
        : undefined;
  const affiliateProducts =
    'affiliateProducts' in draft
      ? normalizeAffiliateProducts(draft.affiliateProducts)
      : normalizeAffiliateProducts(existing?.affiliateProducts);

  const savedPost: PostItem = {
    id: validated.id,
    slug: uniqueSlug,
    title: validated.title,
    category,
    categorySlug,
    tags: tags.length > 0 ? tags : [category],
    status: validated.status as PostStatus,
    excerpt: (draft.excerpt ?? existing?.excerpt ?? '').trim(),
    content: safeContent,
    imageUrl: (
      draft.imageUrl ||
      existing?.imageUrl ||
      '/images/bloom_home_category_1797197931695.jpg'
    ).trim(),
    author: (draft.author || existing?.author || settings.authorName).trim(),
    publishedAt: (draft.publishedAt || existing?.publishedAt || nowIso).trim(),
    updatedAt: nowIso,
    readTime: (draft.readTime || existing?.readTime || '5 min read').trim(),
    featuredInSlider: Boolean(draft.featuredInSlider),
    trending: Boolean(draft.trending),
    seoTitle: (draft.seoTitle || `${validated.title} | ${settings.siteTitle}`).trim(),
    seoDescription: (draft.seoDescription || draft.excerpt || existing?.excerpt || '').trim(),
    comments: existing?.comments || draft.comments || [],
    adsEnabled: draft.adsEnabled ?? existing?.adsEnabled ?? true,
    ...(textAlignDesktop ? { textAlignDesktop } : {}),
    ...(textAlignMobile ? { textAlignMobile } : {}),
    ...(textAlignHeadings === false ? { textAlignHeadings: false } : {}),
    ...(textAlignOverride === true ? { textAlignOverride: true } : {}),
    ...(tocEnabled === true ? { tocEnabled: true } : {}),
    ...(affiliateProducts.length > 0 ? { affiliateProducts } : {}),
  };

  const firestorePayload = cleanPostForFirestore(savedPost);
  const candidateDraftIds = Array.from(
    new Set(
      [options?.draftId, isExplicitEdit ? buildPostDraftId(validated.id) : null].filter(
        (id): id is string => Boolean(id && isValidFirestoreId(id))
      )
    )
  );
  const deletedDraftIds: string[] = [];

  try {
    await withAdminTokenRefreshRetry(
      postOperationType,
      `posts/${savedPost.id}`,
      async (currentUser) => {
        await runTransaction(firestoreDb, async (tx) => {
          deletedDraftIds.length = 0;
          const postSnap = await tx.get(postRef);
          const draftRefs = candidateDraftIds.map((id) => doc(firestoreDb, 'postDrafts', id));
          const draftSnaps = await Promise.all(draftRefs.map((ref) => tx.get(ref)));

          let shouldWritePost = true;
          if (postSnap.exists()) {
            const liveData = postSnap.data() as Partial<PostItem>;
            if (Array.isArray(liveData.comments)) {
              const preservedComments = liveData.comments.slice(0, 50);
              savedPost.comments = preservedComments;
              firestorePayload.comments = preservedComments;
            }
            const prevClean = cleanPostForFirestore({
              ...(existing || savedPost),
              ...liveData,
              id: savedPost.id,
            } as PostItem);
            const allKeys = new Set([...Object.keys(firestorePayload), ...Object.keys(prevClean)]);
            let postChanged = false;
            for (const key of allKeys) {
              if (key === 'updatedAt' || key === 'comments') continue;
              const hasNext = Object.prototype.hasOwnProperty.call(firestorePayload, key);
              const hasPrev = Object.prototype.hasOwnProperty.call(prevClean, key);
              if (
                hasNext !== hasPrev ||
                (hasNext && JSON.stringify(firestorePayload[key]) !== JSON.stringify(prevClean[key]))
              ) {
                postChanged = true;
                break;
              }
            }
            shouldWritePost = postChanged;
            if (!postChanged && typeof liveData.updatedAt === 'string') {
              savedPost.updatedAt = liveData.updatedAt;
            }
          }

          if (shouldWritePost) {
            tx.set(postRef, firestorePayload);
          }

          for (const draftSnap of draftSnaps) {
            if (!draftSnap.exists()) continue;
            const ownerUid = (draftSnap.data() as Record<string, unknown>).ownerUid;
            if (ownerUid === currentUser.uid) {
              tx.delete(draftSnap.ref);
              deletedDraftIds.push(draftSnap.id);
            }
          }
        });
      }
    );
  } catch (err) {
    handleFirestoreError(err, postOperationType, `posts/${savedPost.id}`);
  }

  const nextPosts = existingPosts.some((p) => p.id === savedPost.id)
    ? existingPosts.map((p) => (p.id === savedPost.id ? savedPost : p))
    : [savedPost, ...existingPosts];

  return { post: savedPost, posts: nextPosts, deletedDraftIds };
}

export async function togglePostStatusInFirestore(
  post: PostItem,
  existingPosts: PostItem[]
): Promise<PostItem[]> {
  await requireVerifiedAdminUser(OperationType.UPDATE, `posts/${post.id}`);
  const nextStatus: PostStatus = post.status === 'draft' ? 'published' : 'draft';
  const updatedAt = new Date().toISOString().slice(0, 10);
  const updated: PostItem = {
    ...post,
    status: nextStatus,
    updatedAt,
  };
  try {
    await updateDoc(doc(firestoreDb, 'posts', post.id), {
      status: nextStatus,
      updatedAt,
    });
    console.info('[Firestore] Toggled post status via updateDoc:', {
      id: post.id,
      status: nextStatus,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
  }
  return existingPosts.map((p) => (p.id === post.id ? updated : p));
}

export async function deletePostFromFirestore(
  postId: string,
  existingPosts: PostItem[]
): Promise<PostItem[]> {
  const currentUser = await requireVerifiedAdminUser(OperationType.DELETE, `posts/${postId}`);
  const postRef = doc(firestoreDb, 'posts', postId);
  const linkedDraftId = buildPostDraftId(postId);
  const draftRef = doc(firestoreDb, 'postDrafts', linkedDraftId);
  try {
    await runTransaction(firestoreDb, async (tx) => {
      const draftSnap = await tx.get(draftRef);
      tx.delete(postRef);
      if (draftSnap.exists() && (draftSnap.data() as Record<string, unknown>).ownerUid === currentUser.uid) {
        tx.delete(draftRef);
      }
    });
    console.info('[Firestore] Deleted post:', postId);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `posts/${postId}`);
  }
  return existingPosts.filter((p) => p.id !== postId);
}

export async function deletePostCommentFromFirestore(
  post: PostItem,
  commentId: string,
  existingPosts: PostItem[]
): Promise<{ post: PostItem; posts: PostItem[] }> {
  await requireVerifiedAdminUser(OperationType.UPDATE, `posts/${post.id}`);
  const updatedComments = (post.comments || []).filter((c) => c.id !== commentId);
  const updatedAt = new Date().toISOString().slice(0, 10);
  const updatedPost: PostItem = {
    ...post,
    comments: updatedComments,
    updatedAt,
  };

  try {
    await deleteDoc(doc(firestoreDb, 'posts', post.id, 'comments', commentId));
  } catch {
    // Ignore if comment only existed in embedded array
  }

  try {
    await updateDoc(doc(firestoreDb, 'posts', post.id), {
      comments: updatedComments.slice(0, 50),
      updatedAt,
    });
    console.info('[Firestore] Deleted post comment via updateDoc:', { postId: post.id, commentId });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
  }

  return {
    post: updatedPost,
    posts: existingPosts.map((p) => (p.id === post.id ? updatedPost : p)),
  };
}

export async function saveCategoryToFirestore(
  draft: Partial<CategoryItem>,
  existingCategories: CategoryItem[],
  existingPosts: PostItem[]
): Promise<{ categories: CategoryItem[]; posts: PostItem[] }> {
  const name = (draft.name || '').trim().slice(0, 80);
  if (!name) throw new Error('Category name is required.');
  const slug = slugifyText(draft.slug || name).slice(0, 100);
  const group = (draft.group || 'Beauty Care').trim().slice(0, 80);
  const description = (draft.description || '').trim().slice(0, 400);
  const imageUrl = (draft.imageUrl || '').trim().slice(0, SCHEMA_LIMITS.urlMax);

  if (existingCategories.some((c) => c.id !== draft.id && c.slug.toLowerCase() === slug.toLowerCase())) {
    throw new Error('Another category already uses that slug.');
  }
  if (
    existingCategories.some(
      (c) => c.id !== draft.id && c.name.trim().toLowerCase() === name.toLowerCase()
    )
  ) {
    throw new Error('Another category already uses that name.');
  }

  const isExisting = Boolean(draft.id && draft.id.trim());
  const preferredId = `cat-${slug}`.slice(0, 120);
  const id = isExisting
    ? draft.id!.trim()
    : existingCategories.some((c) => c.id === preferredId)
      ? `cat-${Date.now()}`
      : preferredId;
  await requireVerifiedAdminUser(
    isExisting ? OperationType.UPDATE : OperationType.CREATE,
    `categories/${id}`
  );

  const savedCat: CategoryItem = {
    id,
    name,
    slug,
    group,
    description,
    ...(imageUrl ? { imageUrl } : {}),
  };
  const oldCat = existingCategories.find((c) => c.id === id);
  const cleanedCat = cleanCategoryForFirestore(savedCat);

  const catRef = doc(firestoreDb, 'categories', id);
  const needsPostSync = Boolean(
    oldCat &&
      (oldCat.slug !== slug || oldCat.name !== name) &&
      existingPosts.some((p) => p.categorySlug === oldCat.slug)
  );

  if (oldCat && JSON.stringify(cleanCategoryForFirestore(oldCat)) === JSON.stringify(cleanedCat)) {
    return { categories: existingCategories, posts: existingPosts };
  }

  let nextPosts = existingPosts;
  try {
    if (!needsPostSync) {
      if (isExisting) {
        try {
          await updateDoc(catRef, cleanedCat);
        } catch (err) {
          if (isFirestoreNotFoundError(err)) {
            await setDoc(catRef, cleanedCat);
          } else {
            throw err;
          }
        }
      } else {
        await setDoc(catRef, cleanedCat);
      }
    } else {
      const batch = writeBatch(firestoreDb);
      batch.set(catRef, cleanedCat);
      nextPosts = existingPosts.map((p) => {
        if (p.categorySlug !== oldCat!.slug) return p;
        const updated = { ...p, category: name, categorySlug: slug };
        batch.update(doc(firestoreDb, 'posts', p.id), {
          category: name,
          categorySlug: slug,
        });
        return updated;
      });
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(
      err,
      isExisting ? OperationType.UPDATE : OperationType.CREATE,
      `categories/${id}`
    );
  }

  const nextCategories = oldCat
    ? existingCategories.map((c) => (c.id === id ? savedCat : c))
    : [...existingCategories, savedCat];

  return { categories: nextCategories, posts: nextPosts };
}

export async function deleteCategoryFromFirestore(
  catId: string,
  existingCategories: CategoryItem[]
): Promise<CategoryItem[]> {
  await requireVerifiedAdminUser(OperationType.DELETE, `categories/${catId}`);
  try {
    await deleteDoc(doc(firestoreDb, 'categories', catId));
    console.info('[Firestore] Deleted category:', catId);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `categories/${catId}`);
  }
  return existingCategories.filter((c) => c.id !== catId);
}

export async function renameTagInFirestore(
  oldTag: string,
  newTag: string,
  existingPosts: PostItem[]
): Promise<PostItem[]> {
  const oldLower = oldTag.trim().toLowerCase();
  const cleanNew = newTag.trim().slice(0, 40);
  if (!oldLower || !cleanNew) throw new Error('Both old and new tag names are required.');
  await requireVerifiedAdminUser(OperationType.UPDATE, 'posts');

  const batch = writeBatch(firestoreDb);
  let updateCount = 0;
  const nextPosts = existingPosts.map((post) => {
    const tags = post.tags || [];
    if (!tags.some((t) => t.toLowerCase() === oldLower)) return post;
    const seen = new Set<string>();
    const nextTags: string[] = [];
    for (const t of tags) {
      const replaced = t.toLowerCase() === oldLower ? cleanNew : t;
      const key = replaced.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        nextTags.push(replaced);
      }
    }
    const updated = { ...post, tags: nextTags };
    batch.update(doc(firestoreDb, 'posts', post.id), {
      tags: normalizeTagList(nextTags),
    });
    updateCount += 1;
    return updated;
  });

  if (updateCount > 0) {
    try {
      await batch.commit();
      console.info('[Firestore] Renamed tag:', { oldTag, newTag: cleanNew, posts: updateCount });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'posts');
    }
  }
  return nextPosts;
}

export async function deleteTagFromFirestore(
  tag: string,
  existingPosts: PostItem[]
): Promise<PostItem[]> {
  await requireVerifiedAdminUser(OperationType.UPDATE, 'posts');
  const lower = tag.trim().toLowerCase();
  const batch = writeBatch(firestoreDb);
  let updateCount = 0;
  const nextPosts = existingPosts.map((post) => {
    const tags = post.tags || [];
    if (!tags.some((t) => t.toLowerCase() === lower)) return post;
    const filteredTags = tags.filter((t) => t.toLowerCase() !== lower);
    const updated = { ...post, tags: filteredTags };
    batch.update(doc(firestoreDb, 'posts', post.id), {
      tags: normalizeTagList(filteredTags),
    });
    updateCount += 1;
    return updated;
  });

  if (updateCount > 0) {
    try {
      await batch.commit();
      console.info('[Firestore] Deleted tag:', { tag, posts: updateCount });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'posts');
    }
  }
  return nextPosts;
}

function syncSettingsAdCodes(settings: SiteSettings, ads: BannerAdItem[]): SiteSettings {
  const joinPlacement = (p: AdPlacement) =>
    ads
      .filter(
        (a) =>
          a.enabled &&
          (!a.targetType || a.targetType === 'global') &&
          a.placement === p
      )
      .map((a) => a.code.trim())
      .filter(Boolean)
      .join('\n');

  return {
    ...settings,
    adCodes: {
      ...settings.adCodes,
      header: joinPlacement('header'),
      inArticle: joinPlacement('in-article'),
      sidebar: joinPlacement('sidebar'),
      footer: joinPlacement('footer'),
    },
  };
}

export async function saveBannerAdToFirestore(
  draft: Partial<BannerAdItem>,
  existingAds: BannerAdItem[],
  settings: SiteSettings
): Promise<{ bannerAds: BannerAdItem[]; settings: SiteSettings }> {
  const name = (draft.name || '').trim().slice(0, 120);
  if (!name) throw new Error('Advertisement name is required.');
  const placement = draft.placement as AdPlacement;
  const validation = validateAndProcessAdCode(draft.code || '');
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid advertisement code.');
  }

  const today = new Date().toISOString().slice(0, 10);
  const isExisting = Boolean(draft.id && draft.id.trim());
  const id = isExisting ? draft.id!.trim() : `ad-${Date.now()}`;
  await requireVerifiedAdminUser(OperationType.WRITE, `bannerAds/${id}`);

  const existing = existingAds.find((a) => a.id === id);

  const rawTargetType = draft.targetType ?? existing?.targetType ?? 'global';
  const targetType: AdTargetType =
    rawTargetType === 'post' || rawTargetType === 'page' ? rawTargetType : 'global';
  const rawTargetIds = Array.isArray(draft.targetIds)
    ? draft.targetIds
    : existing?.targetIds || [];
  const targetIds =
    targetType === 'global'
      ? []
      : Array.from(
          new Set(
            rawTargetIds
              .map((tid) => String(tid).trim())
              .filter((tid) => tid.length > 0 && isValidFirestoreId(tid))
          )
        ).slice(0, 100);

  if (targetType !== 'global' && targetIds.length === 0) {
    throw new Error(
      targetType === 'post'
        ? 'Please select at least one blog post for this targeted advertisement.'
        : 'Please select at least one static page for this targeted advertisement.'
    );
  }

  const paragraphIndex = normalizeAdParagraphIndex(
    draft.paragraphIndex ?? existing?.paragraphIndex
  );

  const savedAd: BannerAdItem = {
    id,
    name,
    placement,
    code: validation.sanitizedHtml,
    enabled: draft.enabled ?? existing?.enabled ?? true,
    updatedAt: today,
    targetType,
    targetIds,
    paragraphIndex,
  };

  // Prevent accidental duplicate active ads with identical placement, target, and code.
  const sortedTargetsKey = [...targetIds].sort().join(',');
  const trimmedCode = savedAd.code.trim();
  const duplicateAd = existingAds.find((other) => {
    if (other.id === id) return false;
    const otherTargetType = other.targetType || 'global';
    const otherTargetsKey = [...(other.targetIds || [])].sort().join(',');
    return (
      other.placement === savedAd.placement &&
      otherTargetType === savedAd.targetType &&
      otherTargetsKey === sortedTargetsKey &&
      (other.code || '').trim() === trimmedCode
    );
  });
  if (duplicateAd) {
    throw new Error(
      `An identical advertisement ("${duplicateAd.name}") already exists for this placement and target.`
    );
  }

  const nextAds = existing
    ? existingAds.map((a) => (a.id === id ? savedAd : a))
    : [savedAd, ...existingAds];
  const nextSettings = syncSettingsAdCodes(settings, nextAds);
  const adCodesChanged =
    JSON.stringify(nextSettings.adCodes) !== JSON.stringify(settings.adCodes);

  const adRef = doc(firestoreDb, 'bannerAds', id);
  const settingsRef = doc(firestoreDb, 'settings', 'site');

  try {
    if (!adCodesChanged) {
      await setDoc(adRef, savedAd);
    } else {
      const batch = writeBatch(firestoreDb);
      batch.set(adRef, savedAd);
      batch.set(
        settingsRef,
        cleanSettingsForFirestore(nextSettings),
        { merge: true }
      );
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `bannerAds/${id}`);
  }

  return { bannerAds: nextAds, settings: nextSettings };
}

export async function toggleBannerAdInFirestore(
  id: string,
  enabled: boolean,
  existingAds: BannerAdItem[],
  settings: SiteSettings
): Promise<{ bannerAds: BannerAdItem[]; settings: SiteSettings }> {
  await requireVerifiedAdminUser(OperationType.UPDATE, `bannerAds/${id}`);
  const target = existingAds.find((a) => a.id === id);
  if (!target) throw new Error('Advertisement not found.');
  if (target.enabled === enabled) {
    return { bannerAds: existingAds, settings };
  }
  const updatedAt = new Date().toISOString().slice(0, 10);
  const updated: BannerAdItem = {
    ...target,
    enabled,
    updatedAt,
  };
  const nextAds = existingAds.map((a) => (a.id === id ? updated : a));
  const nextSettings = syncSettingsAdCodes(settings, nextAds);
  const adCodesChanged =
    JSON.stringify(nextSettings.adCodes) !== JSON.stringify(settings.adCodes);

  try {
    if (!adCodesChanged) {
      await updateDoc(doc(firestoreDb, 'bannerAds', id), { enabled, updatedAt });
    } else {
      const batch = writeBatch(firestoreDb);
      batch.update(doc(firestoreDb, 'bannerAds', id), { enabled, updatedAt });
      batch.update(doc(firestoreDb, 'settings', 'site'), {
        adCodes: nextSettings.adCodes,
        updatedAt,
      });
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `bannerAds/${id}`);
  }

  return { bannerAds: nextAds, settings: nextSettings };
}

export async function deleteBannerAdFromFirestore(
  id: string,
  existingAds: BannerAdItem[],
  settings: SiteSettings
): Promise<{ bannerAds: BannerAdItem[]; settings: SiteSettings }> {
  await requireVerifiedAdminUser(OperationType.DELETE, `bannerAds/${id}`);
  const nextAds = existingAds.filter((a) => a.id !== id);
  const nextSettings = syncSettingsAdCodes(settings, nextAds);
  const adCodesChanged =
    JSON.stringify(nextSettings.adCodes) !== JSON.stringify(settings.adCodes);

  try {
    if (!adCodesChanged) {
      await deleteDoc(doc(firestoreDb, 'bannerAds', id));
    } else {
      const batch = writeBatch(firestoreDb);
      batch.delete(doc(firestoreDb, 'bannerAds', id));
      batch.update(doc(firestoreDb, 'settings', 'site'), {
        adCodes: nextSettings.adCodes,
        updatedAt: new Date().toISOString().slice(0, 10),
      });
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `bannerAds/${id}`);
  }

  return { bannerAds: nextAds, settings: nextSettings };
}

export async function savePageToFirestore(
  draft: Partial<PageItem>,
  existingPages: PageItem[],
  settings: SiteSettings
): Promise<PageItem[]> {
  const title = (draft.title || '').trim().slice(0, 160);
  if (!title) throw new Error('Page title is required.');

  const safeContent = sanitizeEditorialHtml(draft.content || '<p></p>');
  const today = new Date().toISOString().slice(0, 10);
  const isExplicitEdit = Boolean(draft.id && draft.id.trim());
  const existing = isExplicitEdit ? existingPages.find((p) => p.id === draft.id!.trim()) : undefined;

  let slug =
    existing && CORE_PAGE_SLUGS.has(existing.slug)
      ? existing.slug
      : slugifyText(draft.slug || title).slice(0, 120);

  if (existing && existingPages.some((p) => p.id !== existing.id && p.slug === slug)) {
    throw new Error('Another page already uses that URL slug.');
  }

  if (!existing) {
    let suffix = 2;
    const baseSlug = slug;
    while (existingPages.some((p) => p.slug === slug)) {
      slug = `${baseSlug}-${suffix++}`;
    }
  }

  const preferredId = `page-${slug}`.slice(0, 120);
  const id = isExplicitEdit
    ? draft.id!.trim()
    : existingPages.some((p) => p.id === preferredId)
      ? `page-${Date.now()}`
      : preferredId;

  await requireVerifiedAdminUser(
    isExplicitEdit ? OperationType.UPDATE : OperationType.CREATE,
    `pages/${id}`
  );

  const savedPage: PageItem = {
    id,
    slug,
    title,
    subtitle: (draft.subtitle || '').trim().slice(0, 400),
    content: safeContent.slice(0, SCHEMA_LIMITS.contentMax),
    seoTitle: (draft.seoTitle || `${title} | ${settings.siteTitle}`).trim().slice(0, 240),
    seoDescription: (draft.seoDescription || draft.subtitle || '').trim().slice(0, 500),
    showInNav: Boolean(draft.showInNav),
    showInFooter: Boolean(draft.showInFooter ?? true),
    updatedAt: today,
    adsEnabled: draft.adsEnabled ?? existing?.adsEnabled ?? true,
  };

  const pageRef = doc(firestoreDb, 'pages', id);
  try {
    const payload = cleanPageForFirestore(savedPage);
    if (isExplicitEdit && existing) {
      const prevClean = cleanPageForFirestore(existing);
      const diff: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(payload)) {
        if (key === 'updatedAt') continue;
        if (JSON.stringify(value) !== JSON.stringify(prevClean[key])) {
          diff[key] = value;
        }
      }
      if (Object.keys(diff).length === 0) {
        return existingPages;
      }
      diff.updatedAt = payload.updatedAt;
      try {
        await updateDoc(pageRef, diff);
      } catch (err) {
        if (isFirestoreNotFoundError(err)) {
          await setDoc(pageRef, payload);
        } else {
          throw err;
        }
      }
    } else if (isExplicitEdit) {
      try {
        await updateDoc(pageRef, payload);
      } catch (err) {
        if (isFirestoreNotFoundError(err)) {
          await setDoc(pageRef, payload);
        } else {
          throw err;
        }
      }
    } else {
      await setDoc(pageRef, payload);
    }
  } catch (err) {
    handleFirestoreError(
      err,
      isExplicitEdit ? OperationType.UPDATE : OperationType.CREATE,
      `pages/${savedPage.id}`
    );
  }

  return existing
    ? existingPages.map((p) => (p.id === savedPage.id ? savedPage : p))
    : [...existingPages, savedPage];
}

export async function deletePageFromFirestore(
  page: PageItem,
  existingPages: PageItem[]
): Promise<PageItem[]> {
  if (CORE_PAGE_SLUGS.has(page.slug)) {
    throw new Error('Core legal/editorial pages cannot be deleted (you can edit them anytime).');
  }
  await requireVerifiedAdminUser(OperationType.DELETE, `pages/${page.id}`);
  try {
    await deleteDoc(doc(firestoreDb, 'pages', page.id));
    console.info('[Firestore] Deleted page:', page.id);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `pages/${page.id}`);
  }
  return existingPages.filter((p) => p.id !== page.id);
}

export async function togglePostAdsEnabledInFirestore(
  post: PostItem,
  adsEnabled: boolean,
  existingPosts: PostItem[]
): Promise<PostItem[]> {
  await requireVerifiedAdminUser(OperationType.UPDATE, `posts/${post.id}`);
  const updatedAt = new Date().toISOString().slice(0, 10);
  try {
    await updateDoc(doc(firestoreDb, 'posts', post.id), {
      adsEnabled,
      updatedAt,
    });
    console.info('[Firestore] Toggled post adsEnabled:', { id: post.id, adsEnabled });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
  }
  return existingPosts.map((p) => (p.id === post.id ? { ...p, adsEnabled, updatedAt } : p));
}

export async function togglePageAdsEnabledInFirestore(
  page: PageItem,
  adsEnabled: boolean,
  existingPages: PageItem[]
): Promise<PageItem[]> {
  await requireVerifiedAdminUser(OperationType.UPDATE, `pages/${page.id}`);
  const updatedAt = new Date().toISOString().slice(0, 10);
  try {
    await updateDoc(doc(firestoreDb, 'pages', page.id), {
      adsEnabled,
      updatedAt,
    });
    console.info('[Firestore] Toggled page adsEnabled:', { id: page.id, adsEnabled });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `pages/${page.id}`);
  }
  return existingPages.map((p) => (p.id === page.id ? { ...p, adsEnabled, updatedAt } : p));
}

export async function deleteContactMessageFromFirestore(
  messageId: string,
  existingMessages: ContactMessage[]
): Promise<ContactMessage[]> {
  await requireVerifiedAdminUser(OperationType.DELETE, `contactMessages/${messageId}`);
  try {
    await deleteDoc(doc(firestoreDb, 'contactMessages', messageId));
    console.info('[Firestore] Deleted contact message:', messageId);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `contactMessages/${messageId}`);
  }
  return existingMessages.filter((m) => m.id !== messageId);
}

export async function deleteNewsletterSubscriberFromFirestore(
  subscriberIdOrEmail: string,
  subscribers: SubscriberRecord[]
): Promise<SubscriberRecord[]> {
  const match = subscribers.find(
    (s) =>
      s.id === subscriberIdOrEmail ||
      s.email.toLowerCase() === subscriberIdOrEmail.toLowerCase()
  );
  const docId = match?.id || emailToSubscriberDocId(subscriberIdOrEmail);
  await requireVerifiedAdminUser(OperationType.DELETE, `newsletterSubscribers/${docId}`);

  try {
    await deleteDoc(doc(firestoreDb, 'newsletterSubscribers', docId));
    console.info('[Firestore] Deleted newsletter subscriber:', docId);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `newsletterSubscribers/${docId}`);
  }
  return subscribers.filter(
    (s) =>
      s.id !== docId &&
      s.email.toLowerCase() !== subscriberIdOrEmail.toLowerCase()
  );
}
