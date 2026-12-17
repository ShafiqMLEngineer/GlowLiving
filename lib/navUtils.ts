import { CategoryItem, NavLinkItem, PageItem, SiteSettings } from '@/types/blog';

export const CORE_TOP_LEVEL_PAGE_SLUGS = ['about', 'contact', 'privacy-policy', 'disclaimer'] as const;

export const MAX_NAV_LINKS = 30;
export const MAX_NAV_LABEL_LENGTH = 80;
export const MAX_NAV_URL_LENGTH = 500;
export const NAV_UPDATED_EVENT = 'glow:nav-updated';
export const NAV_BROADCAST_CHANNEL = 'glow-living-nav';

export function getPageHref(slug: string): string {
  const clean = (slug || '').trim().toLowerCase().replace(/^\/+|\/+$/g, '');
  if ((CORE_TOP_LEVEL_PAGE_SLUGS as readonly string[]).includes(clean)) {
    return `/${clean}`;
  }
  return `/p/${clean}`;
}

export function getDefaultPageNavLabel(page: Pick<PageItem, 'slug' | 'title'>): string {
  const slug = (page.slug || '').trim().toLowerCase();
  if (slug === 'about') return 'About';
  if (slug === 'contact') return 'Contact';
  return (page.title || '').trim() || slug;
}

export function toGroupSlug(input: string): string {
  return (input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Validates that a navigation URL uses a safe internal or external destination
 * and rejects protocol-relative URLs, control characters, and executable schemes.
 */
export function isValidNavUrl(raw: string | undefined | null): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_NAV_URL_LENGTH) return false;
  if (/[\u0000-\u001F\u007F\s]/.test(trimmed)) return false;
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//') && !trimmed.startsWith('/\\');
  }
  if (trimmed.startsWith('#')) {
    return trimmed.length > 1;
  }
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:' ||
      parsed.protocol === 'tel:'
    );
  } catch {
    return false;
  }
}

export function isExternalNavUrl(raw: string): boolean {
  const trimmed = (raw || '').trim();
  return /^(https?:|mailto:|tel:)/i.test(trimmed);
}

export function sanitizeNavHref(raw: string | undefined | null): string {
  if (!isValidNavUrl(raw)) return '#';
  return (raw || '').trim();
}

export function normalizeNavUrl(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed === '/') return '/';
  if (trimmed.startsWith('/')) {
    const [pathAndQuery, hash] = trimmed.split('#');
    const [pathname, query] = pathAndQuery.split('?');
    const collapsed = pathname.replace(/\/+/g, '/').replace(/\/$/, '') || '/';
    return `${collapsed.toLowerCase()}${query ? `?${query}` : ''}${hash ? `#${hash}` : ''}`;
  }
  if (trimmed.startsWith('#')) {
    return trimmed.toLowerCase();
  }
  try {
    const parsed = new URL(trimmed);
    const pathname = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/$/, '');
    return `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return trimmed.toLowerCase();
  }
}

export function isNavManaged(settings?: SiteSettings | null): boolean {
  if (!settings) return false;
  return Boolean(settings.navManaged || settings.layout?.navManaged);
}

/**
 * Builds one deterministic, flat, single-level navigation list from the site's
 * existing configured navLinks, categories, and pages flagged with `showInNav`.
 * Zero nested submenus or hardcoded empty groups are added.
 */
export function buildDefaultFlatNavLinks(
  settings: Pick<SiteSettings, 'navLinks'> | undefined,
  categories: CategoryItem[],
  pages: PageItem[]
): NavLinkItem[] {
  const result: NavLinkItem[] = [];
  const seenUrls = new Set<string>();

  const pushUnique = (item: NavLinkItem) => {
    if (result.length >= MAX_NAV_LINKS) return;
    const label = (item.label || '').trim().slice(0, MAX_NAV_LABEL_LENGTH);
    const url = (item.url || '').trim();
    if (!label || !isValidNavUrl(url)) return;
    const key = normalizeNavUrl(url);
    if (seenUrls.has(key)) return;
    seenUrls.add(key);
    result.push({
      id: item.id || `nav-${result.length + 1}`,
      label,
      url,
      openInNewTab: Boolean(item.openInNewTab),
      enabled: item.enabled !== false,
    });
  };

  const baseLinks = Array.isArray(settings?.navLinks) && settings!.navLinks.length > 0
    ? settings!.navLinks
    : [{ id: 'nav-home', label: 'Home', url: '/', openInNewTab: false, enabled: true }];

  for (const lnk of baseLinks) {
    pushUnique(lnk);
  }

  const sortedCategories = [...(categories || [])].sort((a, b) =>
    (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' })
  );
  for (const cat of sortedCategories) {
    if (!cat?.slug || !cat?.name) continue;
    pushUnique({
      id: `nav-cat-${cat.slug}`,
      label: cat.name.trim(),
      url: `/category/${cat.slug}`,
      openInNewTab: false,
      enabled: true,
    });
  }

  const coreOrder = new Map<string, number>(
    CORE_TOP_LEVEL_PAGE_SLUGS.map((slug, idx) => [slug, idx])
  );
  const navPages = [...(pages || [])]
    .filter((pg) => pg?.showInNav && pg.slug)
    .sort((a, b) => {
      const aRank = coreOrder.has(a.slug) ? coreOrder.get(a.slug)! : 999;
      const bRank = coreOrder.has(b.slug) ? coreOrder.get(b.slug)! : 999;
      if (aRank !== bRank) return aRank - bRank;
      return getDefaultPageNavLabel(a).localeCompare(getDefaultPageNavLabel(b), undefined, {
        sensitivity: 'base',
      });
    });

  for (const pg of navPages) {
    pushUnique({
      id: `nav-page-${pg.slug}`,
      label: getDefaultPageNavLabel(pg),
      url: getPageHref(pg.slug),
      openInNewTab: false,
      enabled: true,
    });
  }

  return result;
}

/**
 * Returns the unified flat navigation list (including disabled items so admins
 * can toggle them back on). Once an admin saves via MenusManagerPanel,
 * `navManaged` is true and only `settings.navLinks` is returned verbatim so
 * deletions and ordering are strictly honored.
 */
export function resolveEffectiveNavLinks(
  settings: SiteSettings | undefined,
  categories: CategoryItem[],
  pages: PageItem[]
): NavLinkItem[] {
  if (isNavManaged(settings)) {
    const raw = Array.isArray(settings?.navLinks) ? settings!.navLinks : [];
    return raw
      .filter((item): item is NavLinkItem => Boolean(item && typeof item === 'object'))
      .slice(0, MAX_NAV_LINKS)
      .map((item, idx) => ({
        id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `nav-${idx + 1}`,
        label: typeof item.label === 'string' ? item.label.trim().slice(0, MAX_NAV_LABEL_LENGTH) : '',
        url: typeof item.url === 'string' ? item.url.trim() : '',
        openInNewTab: Boolean(item.openInNewTab),
        enabled: item.enabled !== false,
      }))
      .filter((item) => item.label.length > 0 && isValidNavUrl(item.url));
  }
  return buildDefaultFlatNavLinks(settings, categories, pages);
}

export interface NavValidationResult {
  valid: boolean;
  errorsById: Record<string, string>;
  summary: string[];
}

export function validateNavLinks(links: NavLinkItem[]): NavValidationResult {
  const errorsById: Record<string, string> = {};
  const summary: string[] = [];

  if (links.length > MAX_NAV_LINKS) {
    summary.push(`A maximum of ${MAX_NAV_LINKS} navigation items is supported.`);
  }

  const seenUrls = new Map<string, string>();
  const seenLabels = new Map<string, string>();

  for (const item of links) {
    const label = (item.label || '').trim();
    const url = (item.url || '').trim();

    if (!label) {
      errorsById[item.id] = 'Label is required.';
      continue;
    }
    if (label.length > MAX_NAV_LABEL_LENGTH) {
      errorsById[item.id] = `Label must be ${MAX_NAV_LABEL_LENGTH} characters or fewer.`;
      continue;
    }
    if (!url) {
      errorsById[item.id] = 'URL or route is required.';
      continue;
    }
    if (!isValidNavUrl(url)) {
      errorsById[item.id] = 'Enter a valid route starting with / or a full https:// URL.';
      continue;
    }

    const normUrl = normalizeNavUrl(url);
    const prevUrlLabel = seenUrls.get(normUrl);
    if (prevUrlLabel !== undefined) {
      errorsById[item.id] = `Duplicate URL (already used by "${prevUrlLabel}").`;
      continue;
    }
    seenUrls.set(normUrl, label);

    const normLabel = label.toLowerCase();
    if (seenLabels.has(normLabel)) {
      errorsById[item.id] = `Duplicate label "${label}".`;
      continue;
    }
    seenLabels.set(normLabel, item.id);
  }

  for (const msg of Object.values(errorsById)) {
    if (!summary.includes(msg)) summary.push(msg);
  }

  return {
    valid: summary.length === 0 && Object.keys(errorsById).length === 0,
    errorsById,
    summary,
  };
}

export function cleanNavLinksForSave(links: NavLinkItem[]): NavLinkItem[] {
  return links.slice(0, MAX_NAV_LINKS).map((item, idx) => ({
    id: (item.id || `nav-${idx + 1}`).trim(),
    label: item.label.trim().slice(0, MAX_NAV_LABEL_LENGTH),
    url: item.url.trim().slice(0, MAX_NAV_URL_LENGTH),
    openInNewTab: Boolean(item.openInNewTab),
    enabled: item.enabled !== false,
  }));
}

export function classifyNavLinkSource(
  url: string,
  categories: CategoryItem[],
  pages: PageItem[]
): 'Home' | 'Category' | 'Page' | 'External' | 'Custom' {
  const norm = normalizeNavUrl(url);
  if (norm === '/') return 'Home';
  if (isExternalNavUrl(url)) return 'External';
  if (categories.some((c) => `/category/${c.slug}`.toLowerCase() === norm)) return 'Category';
  if (norm.startsWith('/category/')) return 'Category';
  if (pages.some((p) => getPageHref(p.slug).toLowerCase() === norm)) return 'Page';
  return 'Custom';
}

export function isNavItemActive(pathname: string | null | undefined, url: string): boolean {
  if (!pathname || !url || isExternalNavUrl(url) || url.startsWith('#')) return false;
  const cleanPath = pathname.split('?')[0].split('#')[0].replace(/\/$/, '') || '/';
  const cleanUrl = url.split('?')[0].split('#')[0].replace(/\/$/, '') || '/';
  if (cleanUrl === '/') return cleanPath === '/';
  return cleanPath === cleanUrl || cleanPath.startsWith(`${cleanUrl}/`);
}

export function parseIncomingNavLinks(raw: unknown): NavLinkItem[] | null {
  if (!Array.isArray(raw)) return null;
  const out: NavLinkItem[] = [];
  for (let i = 0; i < Math.min(raw.length, MAX_NAV_LINKS); i++) {
    const item = raw[i] as Partial<NavLinkItem> | null;
    if (!item || typeof item !== 'object') return null;
    if (typeof item.label !== 'string' || typeof item.url !== 'string') return null;
    const label = item.label.trim().slice(0, MAX_NAV_LABEL_LENGTH);
    const url = item.url.trim();
    if (!label || !isValidNavUrl(url)) continue;
    out.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `nav-${i + 1}`,
      label,
      url,
      openInNewTab: Boolean(item.openInNewTab),
      enabled: item.enabled !== false,
    });
  }
  return out;
}
