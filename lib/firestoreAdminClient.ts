'use client';

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  listAll,
  ref,
  uploadBytes,
} from 'firebase/storage';
import { db as firestoreDb, firebaseConfig, storage } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestoreErrors';
import { sanitizeEditorialHtml } from '@/lib/sanitize';
import { validateAndProcessAdCode } from '@/lib/adSanitizer';
import {
  CORE_PAGE_SLUGS,
  emailToSubscriberDocId,
  normalizeTagList,
  SCHEMA_LIMITS,
  slugifyText,
  validatePostPayload,
} from '@/lib/validation';
import {
  AdPlacement,
  BannerAdItem,
  BlogDatabase,
  CategoryItem,
  ContactMessage,
  HomepageSectionId,
  LayoutSettings,
  PageItem,
  PostItem,
  PostStatus,
  SiteSettings,
} from '@/types/blog';

export interface SubscriberRecord {
  id: string;
  email: string;
  subscribedAt?: unknown;
}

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
    layout: settings.layout || CLIENT_DEFAULT_LAYOUT,
    banner1: settings.banner1,
    banner2: settings.banner2,
    adCodes: settings.adCodes || {
      header: '',
      inArticle: '',
      sidebar: '',
      footer: '',
      autoAdsHead: '',
    },
    updatedAt: new Date().toISOString().slice(0, 10),
  };

  if (typeof adsTxt === 'string') {
    payload.adsTxt = adsTxt.slice(0, 50000);
  }
  return payload;
}

function cleanPostForFirestore(post: PostItem): Record<string, unknown> {
  return {
    id: post.id,
    slug: post.slug.slice(0, SCHEMA_LIMITS.slugMax),
    title: post.title.slice(0, SCHEMA_LIMITS.titleMax),
    category: post.category.slice(0, SCHEMA_LIMITS.categoryNameMax),
    categorySlug: post.categorySlug.slice(0, 100),
    tags: normalizeTagList(post.tags),
    status: post.status === 'draft' ? 'draft' : 'published',
    excerpt: (post.excerpt || '').slice(0, SCHEMA_LIMITS.excerptMax),
    content: (post.content || '').slice(0, SCHEMA_LIMITS.contentMax),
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
  };
}

export async function checkFirestoreSeeded(): Promise<boolean> {
  try {
    const snap = await getDoc(doc(firestoreDb, 'settings', 'site'));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function fetchAdminDatabaseFromFirestore(seedFallback: BlogDatabase): Promise<{
  seeded: boolean;
  db: BlogDatabase;
  adsTxt: string;
  subscribers: SubscriberRecord[];
}> {
  let settingsSnap;
  try {
    settingsSnap = await getDoc(doc(firestoreDb, 'settings', 'site'));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/site');
  }

  if (!settingsSnap.exists()) {
    return {
      seeded: false,
      db: seedFallback,
      adsTxt: 'google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0\n',
      subscribers: (seedFallback.newsletterSubscribers || []).map((email) => ({
        id: emailToSubscriberDocId(email),
        email,
      })),
    };
  }

  const rawSettings = settingsSnap.data() as SiteSettings & { adsTxt?: string };
  const { adsTxt = 'google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0\n', ...settings } =
    rawSettings;

  let categories: CategoryItem[] = [];
  let posts: PostItem[] = [];
  let pages: PageItem[] = [];
  let bannerAds: BannerAdItem[] = [];
  let contactMessages: ContactMessage[] = [];
  let subscribers: SubscriberRecord[] = [];

  try {
    const catSnap = await getDocs(query(collection(firestoreDb, 'categories'), limit(100)));
    categories = catSnap.docs.map((d) => ({ ...(d.data() as CategoryItem), id: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'categories');
  }

  try {
    const postSnap = await getDocs(query(collection(firestoreDb, 'posts'), limit(200)));
    posts = postSnap.docs
      .map((d) => ({ ...(d.data() as PostItem), id: d.id }))
      .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'posts');
  }

  try {
    const pageSnap = await getDocs(query(collection(firestoreDb, 'pages'), limit(50)));
    pages = pageSnap.docs.map((d) => ({ ...(d.data() as PageItem), id: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'pages');
  }

  try {
    const adsSnap = await getDocs(query(collection(firestoreDb, 'bannerAds'), limit(50)));
    bannerAds = adsSnap.docs.map((d) => ({ ...(d.data() as BannerAdItem), id: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'bannerAds');
  }

  try {
    const msgSnap = await getDocs(
      query(
        collection(firestoreDb, 'contactMessages'),
        orderBy('createdAt', 'desc'),
        limit(100)
      )
    );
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
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'contactMessages');
  }

  try {
    const subSnap = await getDocs(
      query(collection(firestoreDb, 'newsletterSubscribers'), limit(200))
    );
    subscribers = subSnap.docs.map((d) => {
      const data = d.data() as { email?: string; subscribedAt?: unknown };
      return {
        id: d.id,
        email: String(data.email || ''),
        subscribedAt: data.subscribedAt,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'newsletterSubscribers');
  }

  return {
    seeded: true,
    db: {
      settings: {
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

export async function migrateJsonToFirestore(
  seedDb: BlogDatabase,
  adsTxt = 'google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0\n'
): Promise<{ counts: Record<string, number> }> {
  const batch = writeBatch(firestoreDb);

  batch.set(
    doc(firestoreDb, 'settings', 'site'),
    cleanSettingsForFirestore(seedDb.settings, adsTxt)
  );

  for (const cat of seedDb.categories || []) {
    batch.set(doc(firestoreDb, 'categories', cat.id), {
      id: cat.id,
      name: cat.name.slice(0, 80),
      slug: slugifyText(cat.slug || cat.name).slice(0, 100),
      group: cat.group.slice(0, 80),
      description: (cat.description || '').slice(0, 400),
    });
  }

  for (const post of seedDb.posts || []) {
    batch.set(doc(firestoreDb, 'posts', post.id), cleanPostForFirestore(post));
    for (const c of post.comments || []) {
      batch.set(doc(firestoreDb, 'posts', post.id, 'comments', c.id), {
        id: c.id,
        postId: post.id,
        author: c.author.slice(0, 60),
        date: c.date.slice(0, 40),
        body: c.body.slice(0, 1000),
        createdAt: serverTimestamp(),
      });
    }
  }

  for (const page of seedDb.pages || []) {
    batch.set(doc(firestoreDb, 'pages', page.id), {
      id: page.id,
      slug: slugifyText(page.slug || page.title).slice(0, 120),
      title: page.title.slice(0, 160),
      subtitle: (page.subtitle || '').slice(0, 400),
      content: page.content.slice(0, SCHEMA_LIMITS.contentMax),
      seoTitle: (page.seoTitle || '').slice(0, 240),
      seoDescription: (page.seoDescription || '').slice(0, 500),
      showInNav: Boolean(page.showInNav),
      showInFooter: Boolean(page.showInFooter),
      updatedAt: page.updatedAt || new Date().toISOString().slice(0, 10),
    });
  }

  for (const ad of seedDb.bannerAds || []) {
    batch.set(doc(firestoreDb, 'bannerAds', ad.id), {
      id: ad.id,
      name: ad.name.slice(0, 120),
      placement: ad.placement,
      code: ad.code.slice(0, 20000),
      enabled: Boolean(ad.enabled),
      updatedAt: ad.updatedAt || new Date().toISOString().slice(0, 10),
    });
  }

  for (const msg of seedDb.contactMessages || []) {
    batch.set(doc(firestoreDb, 'contactMessages', msg.id), {
      id: msg.id,
      name: msg.name.slice(0, 80),
      email: msg.email.slice(0, 120),
      subject: (msg.subject || 'General Inquiry').slice(0, 140),
      message: msg.message.slice(0, 2000),
      createdAt: serverTimestamp(),
    });
  }

  for (const email of seedDb.newsletterSubscribers || []) {
    const cleanEmail = email.trim().toLowerCase().slice(0, 120);
    if (!cleanEmail) continue;
    batch.set(doc(firestoreDb, 'newsletterSubscribers', emailToSubscriberDocId(cleanEmail)), {
      email: cleanEmail,
      subscribedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'migration-batch');
  }

  return {
    counts: {
      settings: 1,
      categories: seedDb.categories.length,
      posts: seedDb.posts.length,
      pages: seedDb.pages.length,
      bannerAds: seedDb.bannerAds?.length || 0,
      contactMessages: seedDb.contactMessages.length,
      newsletterSubscribers: seedDb.newsletterSubscribers.length,
    },
  };
}

// --- FIREBASE STORAGE HELPERS ---
export async function uploadImageToFirebaseStorage(
  file: File,
  folder: 'blogs' | 'uploads' | 'images' = 'blogs'
): Promise<{ ok: true; url: string } | { ok: false; error: string; bucketNotReady?: boolean }> {
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
  const baseName =
    file.name
      .replace(/\.[^.]+$/, '')
      .toLowerCase()
      .replace(/[^a-z0-9-_]/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 48) || 'image';

  const filename = folder === 'images' ? `${baseName}.${ext}` : `${baseName}-${Date.now()}.${ext}`;
  const objectRef = ref(storage, `${folder}/${filename}`);

  try {
    await uploadBytes(objectRef, file, {
      contentType: file.type || 'image/jpeg',
    });
    const url = await getDownloadURL(objectRef);
    return { ok: true, url };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const bucketNotReady =
      msg.includes('404') ||
      msg.includes('bucket-not-found') ||
      msg.includes('storage/unknown') ||
      msg.includes('storage/unauthorized');
    return {
      ok: false,
      bucketNotReady,
      error: bucketNotReady
        ? `Firebase Storage bucket (${firebaseConfig.storageBucket}) is not initialized or rules block uploads. Enable Storage in Firebase Console -> Storage.`
        : msg,
    };
  }
}

export async function listStorageMediaUrls(): Promise<string[]> {
  const urls: string[] = [];
  for (const folder of ['blogs', 'uploads', 'images']) {
    try {
      const res = await listAll(ref(storage, folder));
      const folderUrls = await Promise.all(res.items.map((item) => getDownloadURL(item)));
      urls.push(...folderUrls);
    } catch {
      // Ignore if bucket or folder not initialized yet
    }
  }
  return urls;
}

export async function deleteStorageMediaByUrl(url: string): Promise<boolean> {
  try {
    const storageRef = ref(storage, url);
    await deleteObject(storageRef);
    return true;
  } catch {
    return false;
  }
}

export async function migratePublicImagesToStorage(
  localPaths: string[],
  currentDb: BlogDatabase
): Promise<{
  uploadedMap: Record<string, string>;
  updatedPosts: PostItem[];
  updatedSettings: SiteSettings;
  error?: string;
}> {
  const uploadedMap: Record<string, string> = {};

  for (const localPath of localPaths) {
    if (!localPath.startsWith('/')) continue;
    const response = await fetch(localPath);
    if (!response.ok) continue;
    const blob = await response.blob();
    const filename = localPath.split('/').pop() || 'image.jpg';
    const file = new File([blob], filename, { type: blob.type || 'image/jpeg' });
    const folder = localPath.startsWith('/images/') ? 'images' : 'uploads';
    const result = await uploadImageToFirebaseStorage(file, folder);
    if (!result.ok) {
      return {
        uploadedMap,
        updatedPosts: currentDb.posts,
        updatedSettings: currentDb.settings,
        error: result.error,
      };
    }
    uploadedMap[localPath] = result.url;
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
  batch.set(doc(firestoreDb, 'settings', 'site'), cleanSettingsForFirestore(updatedSettings));

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'storage-url-migration');
  }

  return { uploadedMap, updatedPosts, updatedSettings };
}

// --- FIRESTORE CRUD OPERATIONS ---
export async function saveSettingsToFirestore(
  settings: SiteSettings,
  adsTxt?: string
): Promise<SiteSettings> {
  const payload = cleanSettingsForFirestore(settings, adsTxt);
  try {
    await setDoc(doc(firestoreDb, 'settings', 'site'), payload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/site');
  }
  return {
    ...settings,
    layout: (payload.layout as LayoutSettings) || settings.layout,
  };
}

export async function savePostToFirestore(
  draft: Partial<PostItem>,
  existingPosts: PostItem[],
  categories: CategoryItem[],
  settings: SiteSettings
): Promise<{ post: PostItem; posts: PostItem[] }> {
  const validated = validatePostPayload({
    id: draft.id,
    title: draft.title,
    slug: draft.slug,
    content: draft.content,
    status: draft.status,
  });
  if (!validated.ok) {
    throw new Error(validated.error);
  }

  const categoryName = (draft.category || categories[0]?.name || 'Home Decor').trim();
  const matchedCat = categories.find(
    (c) => c.name.toLowerCase() === categoryName.toLowerCase() || c.slug === draft.categorySlug
  );
  const category = matchedCat?.name || categoryName;
  const categorySlug = matchedCat?.slug || slugifyText(categoryName);
  const safeContent = sanitizeEditorialHtml(draft.content || '');
  const tags = normalizeTagList(draft.tags);
  const nowIso = new Date().toISOString().slice(0, 10);

  let uniqueSlug = validated.slug;
  let suffix = 2;
  while (existingPosts.some((p) => p.id !== validated.id && p.slug === uniqueSlug)) {
    uniqueSlug = `${validated.slug}-${suffix++}`;
  }

  const existing = existingPosts.find((p) => p.id === validated.id);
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
    comments: existing?.comments || [],
  };

  try {
    await setDoc(doc(firestoreDb, 'posts', savedPost.id), cleanPostForFirestore(savedPost));
  } catch (err) {
    handleFirestoreError(err, existing ? OperationType.UPDATE : OperationType.CREATE, `posts/${savedPost.id}`);
  }

  const nextPosts = existing
    ? existingPosts.map((p) => (p.id === savedPost.id ? savedPost : p))
    : [savedPost, ...existingPosts];

  return { post: savedPost, posts: nextPosts };
}

export async function togglePostStatusInFirestore(
  post: PostItem,
  existingPosts: PostItem[]
): Promise<PostItem[]> {
  const nextStatus: PostStatus = post.status === 'draft' ? 'published' : 'draft';
  const updated: PostItem = {
    ...post,
    status: nextStatus,
    updatedAt: new Date().toISOString().slice(0, 10),
  };
  try {
    await setDoc(doc(firestoreDb, 'posts', post.id), cleanPostForFirestore(updated));
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
  }
  return existingPosts.map((p) => (p.id === post.id ? updated : p));
}

export async function deletePostFromFirestore(
  postId: string,
  existingPosts: PostItem[]
): Promise<PostItem[]> {
  try {
    await deleteDoc(doc(firestoreDb, 'posts', postId));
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
  const updatedPost: PostItem = {
    ...post,
    comments: (post.comments || []).filter((c) => c.id !== commentId),
    updatedAt: new Date().toISOString().slice(0, 10),
  };

  try {
    await deleteDoc(doc(firestoreDb, 'posts', post.id, 'comments', commentId));
  } catch {
    // Ignore if comment only existed in embedded array
  }

  try {
    await setDoc(doc(firestoreDb, 'posts', post.id), cleanPostForFirestore(updatedPost));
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

  if (existingCategories.some((c) => c.id !== draft.id && c.slug === slug)) {
    throw new Error('Another category already uses that slug.');
  }

  const id = (draft.id || `cat-${Date.now()}`).trim();
  const savedCat: CategoryItem = { id, name, slug, group, description };
  const oldCat = existingCategories.find((c) => c.id === id);

  const batch = writeBatch(firestoreDb);
  batch.set(doc(firestoreDb, 'categories', id), savedCat);

  let nextPosts = existingPosts;
  if (oldCat && (oldCat.slug !== slug || oldCat.name !== name)) {
    nextPosts = existingPosts.map((p) => {
      if (p.categorySlug !== oldCat.slug) return p;
      const updated = { ...p, category: name, categorySlug: slug };
      batch.set(doc(firestoreDb, 'posts', p.id), cleanPostForFirestore(updated));
      return updated;
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `categories/${id}`);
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
  try {
    await deleteDoc(doc(firestoreDb, 'categories', catId));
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

  const batch = writeBatch(firestoreDb);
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
    batch.set(doc(firestoreDb, 'posts', post.id), cleanPostForFirestore(updated));
    return updated;
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'posts/tags-rename');
  }
  return nextPosts;
}

export async function deleteTagFromFirestore(
  tag: string,
  existingPosts: PostItem[]
): Promise<PostItem[]> {
  const lower = tag.trim().toLowerCase();
  const batch = writeBatch(firestoreDb);
  const nextPosts = existingPosts.map((post) => {
    const tags = post.tags || [];
    if (!tags.some((t) => t.toLowerCase() === lower)) return post;
    const updated = { ...post, tags: tags.filter((t) => t.toLowerCase() !== lower) };
    batch.set(doc(firestoreDb, 'posts', post.id), cleanPostForFirestore(updated));
    return updated;
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'posts/tags-delete');
  }
  return nextPosts;
}

function syncSettingsAdCodes(settings: SiteSettings, ads: BannerAdItem[]): SiteSettings {
  const joinPlacement = (p: AdPlacement) =>
    ads
      .filter((a) => a.enabled && a.placement === p)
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
  const id = (draft.id || `ad-${Date.now()}`).trim();
  const existing = existingAds.find((a) => a.id === id);

  const savedAd: BannerAdItem = {
    id,
    name,
    placement,
    code: validation.sanitizedHtml,
    enabled: draft.enabled ?? existing?.enabled ?? true,
    updatedAt: today,
  };

  const nextAds = existing
    ? existingAds.map((a) => (a.id === id ? savedAd : a))
    : [savedAd, ...existingAds];
  const nextSettings = syncSettingsAdCodes(settings, nextAds);

  const batch = writeBatch(firestoreDb);
  batch.set(doc(firestoreDb, 'bannerAds', id), savedAd);
  batch.set(doc(firestoreDb, 'settings', 'site'), cleanSettingsForFirestore(nextSettings), {
    merge: true,
  });

  try {
    await batch.commit();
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
  const target = existingAds.find((a) => a.id === id);
  if (!target) throw new Error('Advertisement not found.');
  const updated: BannerAdItem = {
    ...target,
    enabled,
    updatedAt: new Date().toISOString().slice(0, 10),
  };
  const nextAds = existingAds.map((a) => (a.id === id ? updated : a));
  const nextSettings = syncSettingsAdCodes(settings, nextAds);

  const batch = writeBatch(firestoreDb);
  batch.set(doc(firestoreDb, 'bannerAds', id), updated);
  batch.set(doc(firestoreDb, 'settings', 'site'), cleanSettingsForFirestore(nextSettings), {
    merge: true,
  });

  try {
    await batch.commit();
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
  const nextAds = existingAds.filter((a) => a.id !== id);
  const nextSettings = syncSettingsAdCodes(settings, nextAds);

  const batch = writeBatch(firestoreDb);
  batch.delete(doc(firestoreDb, 'bannerAds', id));
  batch.set(doc(firestoreDb, 'settings', 'site'), cleanSettingsForFirestore(nextSettings), {
    merge: true,
  });

  try {
    await batch.commit();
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
  const existing = draft.id ? existingPages.find((p) => p.id === draft.id) : undefined;

  let slug = existing && CORE_PAGE_SLUGS.has(existing.slug)
    ? existing.slug
    : slugifyText(draft.slug || title).slice(0, 120);

  if (!existing) {
    let suffix = 2;
    const baseSlug = slug;
    while (existingPages.some((p) => p.slug === slug)) {
      slug = `${baseSlug}-${suffix++}`;
    }
  }

  const savedPage: PageItem = {
    id: (draft.id || `page-${Date.now()}`).trim(),
    slug,
    title,
    subtitle: (draft.subtitle || '').trim().slice(0, 400),
    content: safeContent.slice(0, SCHEMA_LIMITS.contentMax),
    seoTitle: (draft.seoTitle || `${title} | ${settings.siteTitle}`).trim().slice(0, 240),
    seoDescription: (draft.seoDescription || draft.subtitle || '').trim().slice(0, 500),
    showInNav: Boolean(draft.showInNav),
    showInFooter: Boolean(draft.showInFooter ?? true),
    updatedAt: today,
  };

  try {
    await setDoc(doc(firestoreDb, 'pages', savedPage.id), savedPage);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `pages/${savedPage.id}`);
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
  try {
    await deleteDoc(doc(firestoreDb, 'pages', page.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `pages/${page.id}`);
  }
  return existingPages.filter((p) => p.id !== page.id);
}

export async function deleteContactMessageFromFirestore(
  messageId: string,
  existingMessages: ContactMessage[]
): Promise<ContactMessage[]> {
  try {
    await deleteDoc(doc(firestoreDb, 'contactMessages', messageId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `contactMessages/${messageId}`);
  }
  return existingMessages.filter((m) => m.id !== messageId);
}

export async function deleteNewsletterSubscriberFromFirestore(
  emailOrId: string,
  subscribers: SubscriberRecord[]
): Promise<SubscriberRecord[]> {
  const match = subscribers.find(
    (s) => s.id === emailOrId || s.email.toLowerCase() === emailOrId.toLowerCase()
  );
  const docId = match?.id || emailToSubscriberDocId(emailOrId);

  try {
    await deleteDoc(doc(firestoreDb, 'newsletterSubscribers', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `newsletterSubscribers/${docId}`);
  }
  return subscribers.filter(
    (s) => s.id !== docId && s.email.toLowerCase() !== emailOrId.toLowerCase()
  );
}
