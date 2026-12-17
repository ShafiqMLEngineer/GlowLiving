'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ExternalLink, Menu, Search, X } from 'lucide-react';
import { getOptimizedCloudinaryUrl } from '@/lib/cloudinaryUrl';
import {
  isExternalNavUrl,
  isNavItemActive,
  NAV_BROADCAST_CHANNEL,
  NAV_UPDATED_EVENT,
  parseIncomingNavLinks,
  resolveEffectiveNavLinks,
  sanitizeNavHref,
} from '@/lib/navUtils';
import { CategoryItem, NavLinkItem, PageItem, PostItem, SiteSettings } from '@/types/blog';

interface SiteHeaderProps {
  settings: SiteSettings;
  categories: CategoryItem[];
  posts: PostItem[];
  pages: PageItem[];
}

export default function SiteHeader({ settings, categories, posts, pages }: SiteHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [liveNavOverride, setLiveNavOverride] = useState<NavLinkItem[] | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const sections = settings.layout?.sections;
  const showTopBar = sections?.topBar ?? true;
  const showHeader = sections?.header ?? true;
  const showNavigation = sections?.navigation ?? true;

  // Reset optimistic override when fresh server props arrive.
  useEffect(() => {
    setLiveNavOverride(null);
  }, [settings.navLinks, settings.layout?.navManaged, settings.navManaged]);

  // Reflect admin navigation saves immediately in the same tab or other tabs without reload.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleCustomEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ navLinks?: unknown }>).detail;
      const parsed = parseIncomingNavLinks(detail?.navLinks);
      if (parsed) setLiveNavOverride(parsed);
    };
    window.addEventListener(NAV_UPDATED_EVENT, handleCustomEvent);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(NAV_BROADCAST_CHANNEL);
        channel.onmessage = (msg: MessageEvent) => {
          const parsed = parseIncomingNavLinks((msg.data as { navLinks?: unknown } | null)?.navLinks);
          if (parsed) setLiveNavOverride(parsed);
        };
      } catch {
        channel = null;
      }
    }

    return () => {
      window.removeEventListener(NAV_UPDATED_EVENT, handleCustomEvent);
      channel?.close();
    };
  }, []);

  // Close overlays cleanly on route navigation.
  useEffect(() => {
    setMobileMenuOpen(false);
    setSearchOpen(false);
  }, [pathname]);

  // Close drawer or search overlay on Escape.
  useEffect(() => {
    if (!mobileMenuOpen && !searchOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen, searchOpen]);

  // Lock page scroll while mobile drawer is open without leaving a scrollbar-gutter stripe.
  useEffect(() => {
    if (!mobileMenuOpen || typeof document === 'undefined') return;
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevHtmlGutter = html.style.scrollbarGutter;
    const prevBodyOverflow = body.style.overflow;

    html.style.overflow = 'hidden';
    html.style.scrollbarGutter = 'auto';
    body.style.overflow = 'hidden';

    return () => {
      html.style.overflow = prevHtmlOverflow;
      html.style.scrollbarGutter = prevHtmlGutter;
      body.style.overflow = prevBodyOverflow;
    };
  }, [mobileMenuOpen]);

  // Focus search input when opening search drawer.
  useEffect(() => {
    if (searchOpen) {
      const id = window.requestAnimationFrame(() => searchInputRef.current?.focus());
      return () => window.cancelAnimationFrame(id);
    }
  }, [searchOpen]);

  const effectiveNavLinks = useMemo(() => {
    const source = liveNavOverride ?? resolveEffectiveNavLinks(settings, categories, pages);
    return source.filter((item) => item.enabled);
  }, [liveNavOverride, settings, categories, pages]);

  const publishedPosts = useMemo(
    () => posts.filter((p) => p.status !== 'draft'),
    [posts]
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return publishedPosts.slice(0, 4);
    return publishedPosts
      .filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.excerpt.toLowerCase().includes(q) ||
          (p.tags || []).some((t) => t.toLowerCase().includes(q))
      )
      .slice(0, 6);
  }, [publishedPosts, searchQuery]);

  const igSlug = (settings.instagramHandle || '').replace(/^@/, '') || 'glowlivingdecor';
  const desktopLogoHeight = Math.max(32, Math.min(settings.logoSize ?? 56, 72));
  const optimizedLogoSrc = settings.logoUrl
    ? getOptimizedCloudinaryUrl(settings.logoUrl, { width: 280 })
    : '';
  const showTitle = settings.showTitleWithLogo !== false || !settings.logoUrl;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    setSearchOpen(false);
    router.push(q ? `/search?q=${encodeURIComponent(q)}` : '/search');
  };

  return (
    <>
      {/* Top Utility Bar */}
      {showTopBar && (
        <div
          style={{ backgroundColor: settings.charcoalInk }}
          className="text-white text-[11px] sm:text-xs py-1.5 sm:py-2 px-3 sm:px-5"
        >
          <div className="max-w-[1200px] mx-auto flex items-center justify-center sm:justify-between gap-3">
            <div className="hidden sm:flex items-center gap-4 min-w-0">
              <Link href="/about" className="hover:opacity-80 transition-opacity whitespace-nowrap">
                About
              </Link>
              <Link href="/contact" className="hover:opacity-80 transition-opacity whitespace-nowrap">
                Contact
              </Link>
              {settings.contactEmail && (
                <>
                  <span className="hidden md:inline text-white/45" aria-hidden="true">
                    ·
                  </span>
                  <span className="hidden md:inline text-white/80 truncate">
                    {settings.contactEmail}
                  </span>
                </>
              )}
            </div>
            <div className="flex items-center gap-4 text-white/90 shrink-0">
              {settings.pinterestUrl && (
                <a
                  href={sanitizeNavHref(settings.pinterestUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#FCE4EC] transition-colors whitespace-nowrap"
                >
                  Pinterest
                </a>
              )}
              {igSlug && (
                <a
                  href={`https://instagram.com/${encodeURIComponent(igSlug)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#FCE4EC] transition-colors whitespace-nowrap"
                >
                  Instagram
                </a>
              )}
              {settings.facebookUrl && (
                <a
                  href={sanitizeNavHref(settings.facebookUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#FCE4EC] transition-colors whitespace-nowrap"
                >
                  Facebook
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sticky Editorial Header */}
      {showHeader && (
        <header
          style={
            {
              backgroundColor: settings.surfaceWhite,
              '--bb-logo-h': `${desktopLogoHeight}px`,
            } as React.CSSProperties
          }
          className="sticky top-0 z-40 border-b border-[#2B2B2B]/10 px-3 sm:px-5 transform-gpu"
        >
          <div className="max-w-[1200px] mx-auto min-h-[60px] sm:min-h-[68px] lg:min-h-[72px] py-1.5 sm:py-2 flex items-center justify-between gap-2 sm:gap-4">
            {/* Brand Logo Left */}
            <Link
              href="/"
              aria-label={settings.siteTitle}
              className="flex items-center gap-2 sm:gap-2.5 font-display text-[15px] min-[375px]:text-[17px] sm:text-xl font-bold tracking-tight min-w-0 shrink-0 max-w-[calc(100%-104px)] lg:max-w-none"
              style={{ color: settings.charcoalInk }}
            >
              {optimizedLogoSrc ? (
                <img
                  src={optimizedLogoSrc}
                  alt={settings.siteTitle}
                  referrerPolicy="no-referrer"
                  decoding="async"
                  fetchPriority="high"
                  className="h-9 sm:h-11 lg:h-[var(--bb-logo-h)] w-auto max-w-[110px] sm:max-w-[150px] object-contain shrink-0 drop-shadow-[0_1px_4px_rgba(43,43,43,0.08)]"
                />
              ) : null}
              {showTitle && <span className="truncate">{settings.siteTitle}</span>}
            </Link>

            {/* Desktop Flat Single-Level Navigation (Zero Nested Submenus) */}
            {showNavigation && (
              <div className="hidden lg:flex flex-1 min-w-0 items-center justify-center px-2">
                <nav
                  aria-label="Primary Navigation"
                  className="flex items-center gap-4 xl:gap-6 w-fit max-w-full overflow-x-auto no-scrollbar text-[13px] xl:text-[13.5px] font-medium"
                >
                  {effectiveNavLinks.map((lnk) => {
                    const href = sanitizeNavHref(lnk.url);
                    const external = lnk.openInNewTab || isExternalNavUrl(href);
                    const active = isNavItemActive(pathname, href);
                    const linkClass = `inline-flex items-center gap-1 whitespace-nowrap shrink-0 py-1.5 border-b-2 transition-colors ${
                      active
                        ? 'border-[#8A9A8B] text-[#2B2B2B] font-semibold'
                        : 'border-transparent text-[#2B2B2B]/85 hover:text-[#5E6E5F] hover:border-[#8A9A8B]/40'
                    }`;

                    if (external) {
                      return (
                        <a
                          key={lnk.id}
                          href={href}
                          target={lnk.openInNewTab ? '_blank' : undefined}
                          rel={lnk.openInNewTab ? 'noopener noreferrer' : undefined}
                          className={linkClass}
                        >
                          <span>{lnk.label}</span>
                          {lnk.openInNewTab && (
                            <ExternalLink className="w-3 h-3 opacity-60 shrink-0" aria-hidden="true" />
                          )}
                        </a>
                      );
                    }

                    return (
                      <Link
                        key={lnk.id}
                        href={href}
                        aria-current={active ? 'page' : undefined}
                        className={linkClass}
                      >
                        {lnk.label}
                      </Link>
                    );
                  })}
                </nav>
              </div>
            )}

            {/* Right Controls: Search & Mobile/Tablet Menu Trigger */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                aria-label={searchOpen ? 'Close Search' : 'Open Search'}
                aria-expanded={searchOpen}
                onClick={() => {
                  setMobileMenuOpen(false);
                  setSearchOpen((v) => !v);
                }}
                className="w-11 h-11 rounded-full border border-[#2B2B2B]/10 flex items-center justify-center cursor-pointer hover:bg-[#FCE4EC] transition-colors shrink-0"
                style={{ backgroundColor: settings.blushBg }}
              >
                {searchOpen ? <X className="w-4 h-4" /> : <Search className="w-4 h-4" />}
              </button>
              {showNavigation && (
                <button
                  type="button"
                  aria-label={mobileMenuOpen ? 'Close Menu' : 'Open Menu'}
                  aria-expanded={mobileMenuOpen}
                  aria-controls="mobile-nav-drawer"
                  onClick={() => {
                    setSearchOpen(false);
                    setMobileMenuOpen((v) => !v);
                  }}
                  className="lg:hidden w-11 h-11 rounded-full border border-[#2B2B2B]/10 flex items-center justify-center cursor-pointer hover:bg-[#FCE4EC] transition-colors shrink-0"
                  style={{ backgroundColor: settings.blushBg }}
                >
                  {mobileMenuOpen ? <X className="w-[18px] h-[18px]" /> : <Menu className="w-[18px] h-[18px]" />}
                </button>
              )}
            </div>
          </div>

          {/* Instant Search Drawer */}
          {searchOpen && (
            <div
              style={{ backgroundColor: settings.surfaceWhite }}
              className="border-t border-[#2B2B2B]/10 -mx-3 sm:-mx-5 px-3 sm:px-5 py-4 shadow-[0_12px_28px_rgba(43,43,43,0.08)] max-h-[75vh] overflow-y-auto"
            >
              <div className="max-w-[1200px] mx-auto">
                <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 sm:gap-3 mb-4">
                  <Search className="w-4 h-4 text-[#6B6266] shrink-0" aria-hidden="true" />
                  <input
                    ref={searchInputRef}
                    type="search"
                    name="q"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search articles, rooms, decor..."
                    aria-label="Search articles"
                    className="flex-1 min-w-0 text-sm bg-transparent outline-none py-1.5"
                  />
                  <button
                    type="submit"
                    style={{ backgroundColor: settings.charcoalInk }}
                    className="px-4 py-2 rounded-xl text-xs font-medium text-white cursor-pointer hover:bg-[#8A9A8B] transition-colors shrink-0"
                  >
                    Search
                  </button>
                  <button
                    type="button"
                    onClick={() => setSearchOpen(false)}
                    aria-label="Close Search Panel"
                    className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-[#FFF0F5] cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </form>

                {searchResults.length === 0 ? (
                  <p className="text-xs text-[#6B6266] py-2">
                    No matching articles found for &ldquo;{searchQuery.trim()}&rdquo;.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {searchResults.map((item) => (
                      <Link
                        key={item.id}
                        href={`/post/${item.slug}`}
                        onClick={() => setSearchOpen(false)}
                        className="flex items-center gap-3 p-2 rounded-xl hover:bg-[#FFF0F5] transition-colors min-w-0"
                      >
                        <img
                          src={getOptimizedCloudinaryUrl(item.imageUrl, { width: 120 })}
                          alt={item.title}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-12 h-12 rounded-lg object-cover shrink-0 bg-[#FFF0F5]"
                        />
                        <div className="min-w-0">
                          <div className="text-[11px] text-[#6B6266] truncate">{item.category}</div>
                          <div className="text-xs font-medium truncate">{item.title}</div>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </header>
      )}

      {/* Mobile & Tablet Slide-Over Navigation Drawer (Flat Single-Level List) */}
      {showNavigation && (
        <div
          id="mobile-nav-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation Menu"
          aria-hidden={!mobileMenuOpen}
          className={`lg:hidden fixed inset-0 z-[70] transition-[visibility] duration-200 ${
            mobileMenuOpen ? 'visible' : 'invisible pointer-events-none'
          }`}
        >
          {/* Backdrop */}
          <div
            onClick={() => setMobileMenuOpen(false)}
            className={`absolute inset-0 bg-black/45 transition-opacity duration-200 ${
              mobileMenuOpen ? 'opacity-100' : 'opacity-0'
            }`}
          />

          {/* Slide-Over Panel */}
          <aside
            style={{ backgroundColor: settings.surfaceWhite, color: settings.charcoalInk }}
            className={`absolute top-0 right-0 bottom-0 w-[min(320px,86vw)] max-w-full shadow-[0_20px_50px_rgba(43,43,43,0.22)] flex flex-col transition-transform duration-200 ease-out transform-gpu ${
              mobileMenuOpen ? 'translate-x-0' : 'translate-x-full'
            }`}
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-[#2B2B2B]/10 shrink-0">
              <span className="font-display text-lg font-semibold truncate">Menu</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close Navigation Menu"
                className="w-11 h-11 rounded-full border border-[#2B2B2B]/10 flex items-center justify-center hover:bg-[#FFF0F5] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <nav
              aria-label="Mobile Navigation"
              className="flex-1 overflow-y-auto px-3 py-3"
            >
              {effectiveNavLinks.length === 0 ? (
                <p className="px-3 py-4 text-xs text-[#6B6266]">No navigation links configured.</p>
              ) : (
                <ul className="divide-y divide-[#2B2B2B]/8">
                  {effectiveNavLinks.map((lnk) => {
                    const href = sanitizeNavHref(lnk.url);
                    const external = lnk.openInNewTab || isExternalNavUrl(href);
                    const active = isNavItemActive(pathname, href);
                    const rowClass = `min-h-[46px] px-3 py-2.5 flex items-center justify-between gap-2 text-[15px] rounded-lg transition-colors ${
                      active
                        ? 'bg-[#FFF0F5] text-[#2B2B2B] font-semibold'
                        : 'text-[#2B2B2B]/90 font-medium hover:bg-[#FFF0F5]/70'
                    }`;

                    return (
                      <li key={lnk.id} className="py-0.5">
                        {external ? (
                          <a
                            href={href}
                            target={lnk.openInNewTab ? '_blank' : undefined}
                            rel={lnk.openInNewTab ? 'noopener noreferrer' : undefined}
                            onClick={() => setMobileMenuOpen(false)}
                            className={rowClass}
                          >
                            <span className="truncate">{lnk.label}</span>
                            {lnk.openInNewTab && (
                              <ExternalLink className="w-3.5 h-3.5 opacity-60 shrink-0" aria-hidden="true" />
                            )}
                          </a>
                        ) : (
                          <Link
                            href={href}
                            aria-current={active ? 'page' : undefined}
                            onClick={() => setMobileMenuOpen(false)}
                            className={rowClass}
                          >
                            <span className="truncate">{lnk.label}</span>
                            {active && (
                              <span
                                className="w-1.5 h-1.5 rounded-full bg-[#8A9A8B] shrink-0"
                                aria-hidden="true"
                              />
                            )}
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </nav>

            <div className="px-5 py-4 border-t border-[#2B2B2B]/10 space-y-2 text-xs text-[#6B6266] shrink-0">
              {settings.contactEmail && (
                <p className="truncate">{settings.contactEmail}</p>
              )}
              <div className="flex flex-wrap items-center gap-4 text-[#2B2B2B]/80">
                {settings.pinterestUrl && (
                  <a
                    href={sanitizeNavHref(settings.pinterestUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-1 hover:text-[#5E6E5F] transition-colors"
                  >
                    Pinterest
                  </a>
                )}
                {igSlug && (
                  <a
                    href={`https://instagram.com/${encodeURIComponent(igSlug)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-1 hover:text-[#5E6E5F] transition-colors"
                  >
                    Instagram
                  </a>
                )}
                {settings.facebookUrl && (
                  <a
                    href={sanitizeNavHref(settings.facebookUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-1 hover:text-[#5E6E5F] transition-colors"
                  >
                    Facebook
                  </a>
                )}
              </div>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
