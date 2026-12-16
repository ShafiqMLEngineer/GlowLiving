'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, Menu, Search, X } from 'lucide-react';
import { CategoryItem, PageItem, PostItem, SiteSettings } from '@/types/blog';

interface SiteHeaderProps {
  settings: SiteSettings;
  categories: CategoryItem[];
  posts: PostItem[];
  pages: PageItem[];
}

function toGroupSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export default function SiteHeader({ settings, categories, posts, pages }: SiteHeaderProps) {
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const sections = settings.layout?.sections;
  const showTopBar = sections?.topBar ?? true;
  const showHeader = sections?.header ?? true;
  const showNavigation = sections?.navigation ?? true;

  const publishedPosts = useMemo(
    () => posts.filter((p) => p.status !== 'draft'),
    [posts]
  );

  const beautyCategories = useMemo(
    () => categories.filter((c) => c.group === 'Beauty Care'),
    [categories]
  );
  const homeCategories = useMemo(
    () => categories.filter((c) => c.group === 'Home Living'),
    [categories]
  );
  const customCategoryGroups = useMemo(() => {
    const map = new Map<string, { name: string; slug: string; items: CategoryItem[] }>();
    for (const cat of categories) {
      const grp = (cat.group || '').trim();
      if (!grp) continue;
      const lower = grp.toLowerCase();
      if (lower === 'home living' || lower === 'beauty care') continue;
      const existing = map.get(lower);
      if (existing) {
        existing.items.push(cat);
      } else {
        const slug = toGroupSlug(grp);
        if (slug) {
          map.set(lower, { name: grp, slug, items: [cat] });
        }
      }
    }
    return Array.from(map.values());
  }, [categories]);

  const navPages = useMemo(
    () => pages.filter((p) => p.showInNav),
    [pages]
  );

  const customNavLinks = useMemo(
    () => (settings.navLinks || []).filter((l) => l.enabled),
    [settings.navLinks]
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

  const igSlug = settings.instagramHandle.replace(/^@/, '') || 'glowlivingdecor';

  return (
    <>
      {/* Top Utility Bar */}
      {showTopBar && (
        <div
          style={{ backgroundColor: settings.charcoalInk }}
          className="text-white text-xs py-2 px-5"
        >
          <div className="max-w-[1200px] mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              <Link href="/about" className="hover:opacity-80 transition-opacity">
                About
              </Link>
              <Link href="/contact" className="hover:opacity-80 transition-opacity">
                Contact
              </Link>
              <span className="hidden sm:inline text-white/50">·</span>
              <span className="hidden sm:inline text-white/80">{settings.contactEmail}</span>
            </div>
            <div className="flex items-center gap-4 text-white/90">
              {settings.pinterestUrl && (
                <a
                  href={settings.pinterestUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#FCE4EC] transition-colors"
                >
                  Pinterest
                </a>
              )}
              {igSlug && (
                <a
                  href={`https://instagram.com/${igSlug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#FCE4EC] transition-colors"
                >
                  Instagram
                </a>
              )}
              {settings.facebookUrl && (
                <a
                  href={settings.facebookUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#FCE4EC] transition-colors"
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
          style={{ backgroundColor: settings.surfaceWhite }}
          className="sticky top-0 z-40 border-b border-[#2B2B2B]/10 px-5 transform-gpu"
        >
          <div className="max-w-[1200px] mx-auto min-h-[74px] py-2 flex items-center justify-between gap-4">
            {/* Brand Logo Left */}
            <Link
              href="/"
              aria-label={settings.siteTitle}
              className="flex items-center gap-3 font-display text-xl sm:text-2xl font-bold tracking-tight whitespace-nowrap shrink-0"
              style={{ color: settings.charcoalInk }}
            >
              {settings.logoUrl ? (
                <img
                  src={settings.logoUrl}
                  alt={settings.siteTitle}
                  referrerPolicy="no-referrer"
                  style={{ height: `${settings.logoSize ?? 56}px`, width: 'auto' }}
                  className="max-w-[180px] object-contain shrink-0 drop-shadow-[0_2px_6px_rgba(43,43,43,0.08)]"
                />
              ) : null}
              {(settings.showTitleWithLogo !== false || !settings.logoUrl) && (
                <span>{settings.siteTitle}</span>
              )}
            </Link>

            {/* Desktop Navigation */}
            {showNavigation && (
              <nav
                aria-label="Primary Navigation"
                className="hidden lg:flex items-center gap-6 text-[13.5px] font-medium"
              >
                {customNavLinks.map((lnk) =>
                  lnk.openInNewTab ? (
                    <a
                      key={lnk.id}
                      href={lnk.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="whitespace-nowrap hover:text-[#8A9A8B] transition-colors"
                    >
                      {lnk.label}
                    </a>
                  ) : (
                    <Link
                      key={lnk.id}
                      href={lnk.url}
                      className="whitespace-nowrap hover:text-[#8A9A8B] transition-colors"
                    >
                      {lnk.label}
                    </Link>
                  )
                )}

                {/* Home Living Dropdown */}
                <div
                  className="relative"
                  onMouseEnter={() => setOpenDropdown('home')}
                  onMouseLeave={() => setOpenDropdown(null)}
                >
                  <Link
                    href="/category/home-living"
                    className="inline-flex items-center gap-1 py-2 whitespace-nowrap hover:text-[#8A9A8B] transition-colors"
                  >
                    <span>Home Living</span>
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                  {openDropdown === 'home' && homeCategories.length > 0 && (
                    <div
                      style={{ backgroundColor: settings.surfaceWhite }}
                      className="absolute left-0 top-full w-48 rounded-xl border border-[#2B2B2B]/10 shadow-[0_10px_30px_rgba(43,43,43,0.08)] p-1.5 z-50"
                    >
                      {homeCategories.map((sub) => (
                        <Link
                          key={sub.id}
                          href={`/category/${sub.slug}`}
                          onClick={() => setOpenDropdown(null)}
                          className="block px-3 py-2 text-xs rounded-lg hover:bg-[#FFF0F5] transition-colors"
                        >
                          {sub.name}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>

                {/* Beauty Care Dropdown */}
                <div
                  className="relative"
                  onMouseEnter={() => setOpenDropdown('beauty')}
                  onMouseLeave={() => setOpenDropdown(null)}
                >
                  <Link
                    href="/category/beauty-care"
                    className="inline-flex items-center gap-1 py-2 whitespace-nowrap hover:text-[#8A9A8B] transition-colors"
                  >
                    <span>Beauty Care</span>
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                  {openDropdown === 'beauty' && beautyCategories.length > 0 && (
                    <div
                      style={{ backgroundColor: settings.surfaceWhite }}
                      className="absolute left-0 top-full w-48 rounded-xl border border-[#2B2B2B]/10 shadow-[0_10px_30px_rgba(43,43,43,0.08)] p-1.5 z-50"
                    >
                      {beautyCategories.map((sub) => (
                        <Link
                          key={sub.id}
                          href={`/category/${sub.slug}`}
                          onClick={() => setOpenDropdown(null)}
                          className="block px-3 py-2 text-xs rounded-lg hover:bg-[#FFF0F5] transition-colors"
                        >
                          {sub.name}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>

                {/* Custom Category Groups */}
                {customCategoryGroups.map((grp) => (
                  <div
                    key={grp.slug}
                    className="relative"
                    onMouseEnter={() => setOpenDropdown(grp.slug)}
                    onMouseLeave={() => setOpenDropdown(null)}
                  >
                    <Link
                      href={`/category/${grp.slug}`}
                      className="inline-flex items-center gap-1 py-2 whitespace-nowrap hover:text-[#8A9A8B] transition-colors"
                    >
                      <span>{grp.name}</span>
                      <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                    </Link>
                    {openDropdown === grp.slug && grp.items.length > 0 && (
                      <div
                        style={{ backgroundColor: settings.surfaceWhite }}
                        className="absolute left-0 top-full w-48 rounded-xl border border-[#2B2B2B]/10 shadow-[0_10px_30px_rgba(43,43,43,0.08)] p-1.5 z-50"
                      >
                        {grp.items.map((sub) => (
                          <Link
                            key={sub.id}
                            href={`/category/${sub.slug}`}
                            onClick={() => setOpenDropdown(null)}
                            className="block px-3 py-2 text-xs rounded-lg hover:bg-[#FFF0F5] transition-colors"
                          >
                            {sub.name}
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                ))}

                {navPages.map((pg) => (
                  <Link
                    key={pg.id}
                    href={`/${
                      pg.slug === 'about' ||
                      pg.slug === 'contact' ||
                      pg.slug === 'privacy-policy' ||
                      pg.slug === 'disclaimer'
                        ? pg.slug
                        : `p/${pg.slug}`
                    }`}
                    className="whitespace-nowrap hover:text-[#8A9A8B] transition-colors"
                  >
                    {pg.slug === 'about'
                      ? 'About'
                      : pg.slug === 'contact'
                        ? 'Contact'
                        : pg.title}
                  </Link>
                ))}
              </nav>
            )}

            {/* Search & Mobile Menu Buttons */}
            <div className="flex items-center gap-2 shrink-0">
              {showNavigation && (
                <button
                  type="button"
                  aria-label="Toggle Menu"
                  onClick={() => setMobileMenuOpen((v) => !v)}
                  className="lg:hidden w-10 h-10 rounded-full border border-[#2B2B2B]/10 flex items-center justify-center cursor-pointer"
                  style={{ backgroundColor: settings.blushBg }}
                >
                  {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
                </button>
              )}
              <button
                type="button"
                aria-label="Open Search"
                onClick={() => setSearchOpen((v) => !v)}
                className="w-10 h-10 rounded-full border border-[#2B2B2B]/10 flex items-center justify-center cursor-pointer hover:bg-[#FCE4EC] transition-colors"
                style={{ backgroundColor: settings.blushBg }}
              >
                <Search className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Mobile Drawer */}
          {mobileMenuOpen && showNavigation && (
            <div className="lg:hidden max-w-[1200px] mx-auto pb-4 pt-2 border-t border-[#2B2B2B]/10 flex flex-col gap-2 text-sm">
              {customNavLinks.map((lnk) => (
                <Link
                  key={lnk.id}
                  href={lnk.url}
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-1.5 font-medium"
                >
                  {lnk.label}
                </Link>
              ))}
              <Link
                href="/category/home-living"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1.5 font-medium"
              >
                Home Living ({homeCategories.map((c) => c.name).join(', ')})
              </Link>
              <Link
                href="/category/beauty-care"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1.5 font-medium"
              >
                Beauty Care ({beautyCategories.map((c) => c.name).join(', ')})
              </Link>
              {customCategoryGroups.map((grp) => (
                <Link
                  key={grp.slug}
                  href={`/category/${grp.slug}`}
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-1.5 font-medium"
                >
                  {grp.name} ({grp.items.map((c) => c.name).join(', ')})
                </Link>
              ))}
              <div className="flex flex-wrap gap-3 pt-1 text-xs text-[#6B6266]">
                {navPages.map((pg) => (
                  <Link
                    key={pg.id}
                    href={`/${
                      pg.slug === 'about' ||
                      pg.slug === 'contact' ||
                      pg.slug === 'privacy-policy' ||
                      pg.slug === 'disclaimer'
                        ? pg.slug
                        : `p/${pg.slug}`
                    }`}
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    {pg.title}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </header>
      )}

      {/* Instant Search Drawer */}
      {searchOpen && (
        <div className="bg-white border-b border-[#2B2B2B]/10 px-5 py-5 shadow-sm">
          <div className="max-w-[1200px] mx-auto">
            <form action="/search" method="GET" className="flex items-center gap-3 mb-4">
              <Search className="w-4 h-4 text-[#6B6266] shrink-0" />
              <input
                type="search"
                name="q"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search home decor, garden, skincare..."
                className="flex-1 text-sm bg-transparent outline-none"
                autoFocus
              />
              <button
                type="submit"
                style={{ backgroundColor: settings.charcoalInk }}
                className="px-4 py-1.5 rounded-xl text-xs font-medium text-white cursor-pointer"
              >
                Search
              </button>
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Close Search"
                className="p-1.5 rounded-lg hover:bg-[#FFF0F5] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </form>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {searchResults.map((item) => (
                <Link
                  key={item.id}
                  href={`/post/${item.slug}`}
                  onClick={() => setSearchOpen(false)}
                  className="flex items-center gap-3 p-2 rounded-xl hover:bg-[#FFF0F5] transition-colors"
                >
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-lg object-cover shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-[11px] text-[#6B6266]">{item.category}</div>
                    <div className="text-xs font-medium truncate">{item.title}</div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
