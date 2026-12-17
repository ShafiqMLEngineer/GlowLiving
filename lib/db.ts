import fs from 'fs';
import path from 'path';
import {
  fetchPublicFirestoreState,
  invalidatePublicFirestoreCache,
} from '@/lib/firestoreRest';
import {
  AdPlacement,
  BannerAdItem,
  BlogDatabase,
  CategoryItem,
  HomepageSectionId,
  LayoutSettings,
  NavLinkItem,
  PageItem,
  PostItem,
  SiteSettings,
} from '@/types/blog';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.resolve(DATA_DIR, 'db.json');
const ADS_TXT_PATH = path.resolve(process.cwd(), 'public', 'ads.txt');

export const DEFAULT_HOMEPAGE_ORDER: HomepageSectionId[] = [
  'homepageBanners',
  'heroSlider',
  'trendingPosts',
  'homepageAd',
  'latestPosts',
];

export const DEFAULT_LAYOUT_SETTINGS: LayoutSettings = {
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

export const DEFAULT_NAV_LINKS: NavLinkItem[] = [
  { id: 'nav-home', label: 'Home', url: '/', openInNewTab: false, enabled: true },
];

export const DEFAULT_FOOTER_LINKS: NavLinkItem[] = [
  { id: 'foot-home-decor', label: 'Home Decor', url: '/category/home-decor', openInNewTab: false, enabled: true },
  { id: 'foot-home-living', label: 'Home Living', url: '/category/home-living', openInNewTab: false, enabled: true },
  { id: 'foot-beauty-care', label: 'Beauty Care', url: '/category/beauty-care', openInNewTab: false, enabled: true },
];

let writeQueue: Promise<void> = Promise.resolve();

export function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || `item-${Date.now()}`
  );
}

function normalizeLayout(rawLayout?: Partial<LayoutSettings>): LayoutSettings {
  const sections = {
    ...DEFAULT_LAYOUT_SETTINGS.sections,
    ...(rawLayout?.sections || {}),
  };

  const validOrderSet = new Set<HomepageSectionId>(DEFAULT_HOMEPAGE_ORDER);
  const incomingOrder = Array.isArray(rawLayout?.homepageOrder)
    ? rawLayout.homepageOrder.filter((id): id is HomepageSectionId => validOrderSet.has(id))
    : [];
  const mergedOrder = [...incomingOrder];
  for (const id of DEFAULT_HOMEPAGE_ORDER) {
    if (!mergedOrder.includes(id)) mergedOrder.push(id);
  }

  return {
    sections,
    homepageOrder: mergedOrder,
    trendingTitle: (rawLayout?.trendingTitle || DEFAULT_LAYOUT_SETTINGS.trendingTitle).trim(),
    latestTitle: (rawLayout?.latestTitle || DEFAULT_LAYOUT_SETTINGS.latestTitle).trim(),
    newsletterTitle: (rawLayout?.newsletterTitle || DEFAULT_LAYOUT_SETTINGS.newsletterTitle).trim(),
    newsletterSubtitle: (
      rawLayout?.newsletterSubtitle || DEFAULT_LAYOUT_SETTINGS.newsletterSubtitle
    ).trim(),
    sidebarPopularTitle: (
      rawLayout?.sidebarPopularTitle || DEFAULT_LAYOUT_SETTINGS.sidebarPopularTitle
    ).trim(),
    sidebarCategoriesTitle: (
      rawLayout?.sidebarCategoriesTitle || DEFAULT_LAYOUT_SETTINGS.sidebarCategoriesTitle
    ).trim(),
    postsPerPage:
      typeof rawLayout?.postsPerPage === 'number' &&
      rawLayout.postsPerPage >= 1 &&
      rawLayout.postsPerPage <= 24
        ? rawLayout.postsPerPage
        : DEFAULT_LAYOUT_SETTINGS.postsPerPage,
    ...(rawLayout?.navManaged ? { navManaged: true } : {}),
  };
}

function migrateLegacyAds(settings: SiteSettings, existing?: BannerAdItem[]): BannerAdItem[] {
  if (Array.isArray(existing)) return existing;
  const migrated: BannerAdItem[] = [];
  const legacyPairs: { key: keyof SiteSettings['adCodes']; placement: AdPlacement; name: string }[] = [
    { key: 'header', placement: 'header', name: 'Header Leaderboard Banner' },
    { key: 'inArticle', placement: 'in-article', name: 'In-Article Ad Unit' },
    { key: 'sidebar', placement: 'sidebar', name: 'Sidebar 300×250 Banner' },
    { key: 'footer', placement: 'footer', name: 'Footer Leaderboard Banner' },
  ];
  const today = new Date().toISOString().slice(0, 10);
  for (const pair of legacyPairs) {
    const code = (settings.adCodes?.[pair.key] || '').trim();
    if (code) {
      migrated.push({
        id: `ad-legacy-${pair.placement}`,
        name: pair.name,
        placement: pair.placement,
        code,
        enabled: true,
        updatedAt: today,
      });
    }
  }
  return migrated;
}

export function normalizeDb(raw: BlogDatabase): BlogDatabase {
  const rawLogoSize = Number(raw.settings.logoSize);
  const logoSize =
    Number.isFinite(rawLogoSize) && rawLogoSize >= 24 && rawLogoSize <= 140
      ? Math.round(rawLogoSize)
      : 56;

  const settings: SiteSettings = {
    ...raw.settings,
    logoSize,
    showTitleWithLogo: raw.settings.showTitleWithLogo ?? true,
    footerCopyright:
      raw.settings.footerCopyright ?? `© 2026 ${raw.settings.siteTitle}. All rights reserved.`,
    navLinks: Array.isArray(raw.settings.navLinks)
      ? raw.settings.navLinks
      : DEFAULT_NAV_LINKS,
    footerLinks: Array.isArray(raw.settings.footerLinks)
      ? raw.settings.footerLinks
      : DEFAULT_FOOTER_LINKS,
    layout: normalizeLayout(raw.settings.layout),
    adCodes: {
      header: raw.settings.adCodes?.header || '',
      inArticle: raw.settings.adCodes?.inArticle || '',
      sidebar: raw.settings.adCodes?.sidebar || '',
      footer: raw.settings.adCodes?.footer || '',
      autoAdsHead: raw.settings.adCodes?.autoAdsHead || '',
    },
  };

  const posts: PostItem[] = (raw.posts || []).map((p) => ({
    ...p,
    status: p.status === 'draft' ? 'draft' : 'published',
    tags: Array.isArray(p.tags) ? p.tags : [p.category].filter(Boolean),
    comments: Array.isArray(p.comments) ? p.comments : [],
  }));

  const bannerAds = migrateLegacyAds(settings, raw.bannerAds);

  return {
    ...raw,
    settings,
    posts,
    bannerAds,
    contactMessages: Array.isArray(raw.contactMessages) ? raw.contactMessages : [],
    newsletterSubscribers: Array.isArray(raw.newsletterSubscribers)
      ? raw.newsletterSubscribers
      : [],
  };
}

let cachedLocalSeed: { mtimeMs: number; db: BlogDatabase } | null = null;
let cachedNormalizedRemote: {
  source: NonNullable<Awaited<ReturnType<typeof fetchPublicFirestoreState>>>;
  db: BlogDatabase;
} | null = null;

export function invalidateLocalDbCache(): void {
  cachedLocalSeed = null;
  cachedNormalizedRemote = null;
}

export async function readLocalSeedDb(): Promise<BlogDatabase> {
  const stat = await fs.promises.stat(DB_PATH);
  if (cachedLocalSeed && cachedLocalSeed.mtimeMs === stat.mtimeMs) {
    return cachedLocalSeed.db;
  }
  const raw = await fs.promises.readFile(DB_PATH, 'utf8');
  const parsed = normalizeDb(JSON.parse(raw) as BlogDatabase);
  cachedLocalSeed = { mtimeMs: stat.mtimeMs, db: parsed };
  return parsed;
}

export async function readDb(): Promise<BlogDatabase> {
  const remote = await fetchPublicFirestoreState();
  if (remote && cachedNormalizedRemote && cachedNormalizedRemote.source === remote) {
    return cachedNormalizedRemote.db;
  }
  if (remote?.seeded && remote.settings) {
    const { adsTxt: _omitAdsTxt, ...cleanSettings } = remote.settings;
    const normalized = normalizeDb({
      settings: cleanSettings,
      categories: remote.categories,
      posts: remote.posts,
      pages: remote.pages,
      bannerAds: remote.bannerAds,
      contactMessages: [],
      newsletterSubscribers: [],
    });
    cachedNormalizedRemote = { source: remote, db: normalized };
    return normalized;
  }
  if (remote?.hasRemoteData) {
    const localSeed = await readLocalSeedDb();
    const cleanRemoteSettings = remote.settings
      ? (() => {
          const { adsTxt: _omitAdsTxt, ...rest } = remote.settings;
          return rest;
        })()
      : undefined;
    const normalized = normalizeDb({
      settings: cleanRemoteSettings
        ? { ...localSeed.settings, ...cleanRemoteSettings }
        : localSeed.settings,
      categories: remote.categories.length > 0 ? remote.categories : localSeed.categories,
      posts: remote.posts.length > 0 ? remote.posts : localSeed.posts,
      pages: remote.pages.length > 0 ? remote.pages : localSeed.pages,
      bannerAds: remote.bannerAds.length > 0 ? remote.bannerAds : localSeed.bannerAds,
      contactMessages: [],
      newsletterSubscribers: [],
    });
    cachedNormalizedRemote = { source: remote, db: normalized };
    return normalized;
  }
  return readLocalSeedDb();
}

export async function writeDb(db: BlogDatabase): Promise<void> {
  const task = writeQueue.then(async () => {
    if (!fs.existsSync(DATA_DIR)) {
      await fs.promises.mkdir(DATA_DIR, { recursive: true });
    }
    const normalized = normalizeDb(db);
    const tmpPath = path.resolve(
      DATA_DIR,
      `db.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp.json`
    );
    await fs.promises.writeFile(tmpPath, JSON.stringify(normalized, null, 2), 'utf8');
    await fs.promises.rename(tmpPath, DB_PATH);
    invalidateLocalDbCache();
    invalidatePublicFirestoreCache();
  });
  writeQueue = task.catch(() => {});
  return task;
}

export async function readAdsTxt(): Promise<string> {
  const remote = await fetchPublicFirestoreState();
  if (remote?.seeded && typeof remote.settings?.adsTxt === 'string') {
    return remote.settings.adsTxt;
  }
  try {
    return await fs.promises.readFile(ADS_TXT_PATH, 'utf8');
  } catch {
    return 'google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0\n';
  }
}

export async function writeAdsTxt(content: string): Promise<void> {
  const publicDir = path.resolve(process.cwd(), 'public');
  if (!fs.existsSync(publicDir)) {
    await fs.promises.mkdir(publicDir, { recursive: true });
  }
  await fs.promises.writeFile(ADS_TXT_PATH, content, 'utf8');
}

/**
 * Strips heavy article body HTML and comments before passing post lists into
 * Client Components (header search, home feed, sidebars) so large articles are
 * not serialized repeatedly in the RSC payload of every route.
 */
export function slimPostsForClient(posts: PostItem[]): PostItem[] {
  return posts.map((post) => ({
    ...post,
    content: '',
    comments: [],
  }));
}

/**
 * Strips full page body HTML before passing pages into navigation/footer chrome.
 */
export function slimPagesForNav(pages: PageItem[]): PageItem[] {
  return pages.map((page) => ({
    ...page,
    content: '',
  }));
}

export function getPublishedPosts(posts: PostItem[]): PostItem[] {
  return posts.filter((p) => p.status !== 'draft');
}

export function getActiveBannerAds(bannerAds?: BannerAdItem[]): BannerAdItem[] {
  return (bannerAds || []).filter((ad) => ad.enabled && ad.code.trim().length > 0);
}

export async function getCategoryCounts(
  db?: BlogDatabase
): Promise<(CategoryItem & { count: number })[]> {
  const data = db || (await readDb());
  const published = getPublishedPosts(data.posts);
  return data.categories.map((cat) => ({
    ...cat,
    count: published.filter(
      (p) => p.categorySlug === cat.slug || p.category.toLowerCase() === cat.name.toLowerCase()
    ).length,
  }));
}

export function getTagCounts(posts: PostItem[]): { tag: string; count: number }[] {
  const map = new Map<string, { label: string; count: number }>();
  for (const post of posts) {
    for (const rawTag of post.tags || []) {
      const clean = rawTag.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { label: clean, count: 1 });
      }
    }
  }
  return Array.from(map.values())
    .map((entry) => ({ tag: entry.label, count: entry.count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function getPostsByGroup(
  posts: PostItem[],
  categories: CategoryItem[],
  groupOrSlug: string
): PostItem[] {
  const published = getPublishedPosts(posts);
  const lower = groupOrSlug.toLowerCase();
  const groupMatches = categories.filter(
    (c) => slugify(c.group) === lower || c.group.toLowerCase() === lower
  );
  if (groupMatches.length > 0) {
    const allowedSlugs = new Set(groupMatches.map((c) => c.slug));
    return published.filter((p) => allowedSlugs.has(p.categorySlug));
  }
  return published.filter((p) => p.categorySlug === lower || slugify(p.category) === lower);
}

export function getSettingsSafe(settings: SiteSettings): SiteSettings {
  return settings;
}

export function findPageBySlug(pages: PageItem[], slug: string): PageItem | undefined {
  return pages.find((p) => p.slug === slug);
}

export function getPlacementAdCode(
  db: BlogDatabase,
  placement: AdPlacement
): { code: string; activeAds: BannerAdItem[] } {
  const enabled = (db.bannerAds || []).filter(
    (ad) => ad.enabled && ad.placement === placement && ad.code.trim().length > 0
  );
  if (enabled.length > 0) {
    return {
      code: enabled.map((a) => a.code.trim()).join('\n'),
      activeAds: enabled,
    };
  }
  const legacyMap: Record<AdPlacement, string> = {
    header: db.settings.adCodes?.header || '',
    homepage: '',
    'between-posts': '',
    'in-article': db.settings.adCodes?.inArticle || '',
    'before-content': '',
    'middle-content': '',
    'between-paragraphs': '',
    'after-content': '',
    sidebar: db.settings.adCodes?.sidebar || '',
    footer: db.settings.adCodes?.footer || '',
  };
  const fallback = legacyMap[placement]?.trim() || '';
  return { code: fallback, activeAds: [] };
}
