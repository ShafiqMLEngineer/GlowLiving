'use client';

import React, { useState } from 'react';
import { ArrowDown, ArrowUp, RotateCcw, Save, Eye } from 'lucide-react';
import {
  HomepageSectionId,
  LayoutSectionConfig,
  LayoutSettings,
  SiteSettings,
} from '@/types/blog';

interface LayoutManagerPanelProps {
  settings: SiteSettings;
  onSaveLayoutAndColors: (
    layout: LayoutSettings,
    colors: Pick<
      SiteSettings,
      'blushBg' | 'surfaceWhite' | 'charcoalInk' | 'sageAccent' | 'blushBadgeBg'
    >
  ) => Promise<void>;
  onRequestReset: () => void;
}

const SECTION_TOGGLES: {
  key: keyof LayoutSectionConfig;
  label: string;
  group: 'Global Chrome' | 'Homepage' | 'Sidebar Widgets' | 'Monetization';
  description: string;
}[] = [
  { key: 'topBar', label: 'Top Utility Bar', group: 'Global Chrome', description: 'Dark bar with About/Contact/Social links' },
  { key: 'header', label: 'Site Header & Logo', group: 'Global Chrome', description: 'Brand title, logo, and search bar trigger' },
  { key: 'navigation', label: 'Primary Navigation Bar', group: 'Global Chrome', description: 'Dropdown menus and custom nav links' },
  { key: 'footer', label: 'Site Footer', group: 'Global Chrome', description: '3-column footer with links & Instagram strip' },
  { key: 'homepageBanners', label: 'Featured Category Banners', group: 'Homepage', description: '2-column editorial category cards' },
  { key: 'heroSlider', label: 'Hero Featured Slider', group: 'Homepage', description: 'Main carousel showcasing featured articles' },
  { key: 'trendingPosts', label: 'Trending Now Grid', group: 'Homepage', description: '3-column curated trending stories' },
  { key: 'latestPosts', label: 'Latest Stories Feed', group: 'Homepage', description: 'Chronological feed with Load More button' },
  { key: 'sidebar', label: 'Right Sidebar Container', group: 'Sidebar Widgets', description: '30% right column across pages' },
  { key: 'sidebarAuthor', label: 'Sidebar Author Bio', group: 'Sidebar Widgets', description: 'Avatar, role, and editorial bio' },
  { key: 'sidebarCategories', label: 'Sidebar Categories List', group: 'Sidebar Widgets', description: 'Category links with live post counts' },
  { key: 'sidebarPopular', label: 'Sidebar Popular Posts', group: 'Sidebar Widgets', description: 'Thumbnails and links to top articles' },
  { key: 'sidebarInstagram', label: 'Sidebar Instagram Grid', group: 'Sidebar Widgets', description: '6-photo visual gallery' },
  { key: 'sidebarNewsletter', label: 'Sidebar Newsletter Box', group: 'Sidebar Widgets', description: 'Email subscription card saving to Firestore' },
  { key: 'adsEnabled', label: 'Advertisement Slots', group: 'Monetization', description: 'Master switch for all banner ad placements' },
];

const HOMEPAGE_SECTION_LABELS: Record<HomepageSectionId, string> = {
  homepageBanners: 'Featured Category Banners (2-Up)',
  heroSlider: 'Hero Featured Slider',
  trendingPosts: 'Trending Now Grid',
  homepageAd: 'Homepage Mid-Feed Banner Ad',
  latestPosts: 'Latest Stories Feed (+ Between-Posts Ad)',
  homepageNewsletter: 'Homepage Newsletter Box',
};

export default function LayoutManagerPanel({
  settings,
  onSaveLayoutAndColors,
  onRequestReset,
}: LayoutManagerPanelProps) {
  const rawInitial = settings.layout;
  const initialLayout: LayoutSettings = rawInitial
    ? {
        ...rawInitial,
        homepageOrder: (rawInitial.homepageOrder || []).filter(
          (id) => id !== 'homepageNewsletter'
        ),
      }
    : {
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
          sidebarNewsletter: false,
          adsEnabled: true,
          homepageNewsletter: false,
          footer: true,
        },
        homepageOrder: [
          'homepageBanners',
          'heroSlider',
          'trendingPosts',
          'homepageAd',
          'latestPosts',
        ],
        trendingTitle: 'Trending Now',
        latestTitle: 'Latest Stories',
        newsletterTitle: '',
        newsletterSubtitle: '',
        sidebarPopularTitle: 'Popular Posts',
        sidebarCategoriesTitle: 'Categories',
        postsPerPage: 4,
      };

  const [layoutDraft, setLayoutDraft] = useState<LayoutSettings>(initialLayout);
  const [colors, setColors] = useState({
    blushBg: settings.blushBg,
    surfaceWhite: settings.surfaceWhite,
    charcoalInk: settings.charcoalInk,
    sageAccent: settings.sageAccent,
    blushBadgeBg: settings.blushBadgeBg,
  });
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (settings.layout) {
      setLayoutDraft({
        ...settings.layout,
        homepageOrder: (settings.layout.homepageOrder || []).filter(
          (id) => id !== 'homepageNewsletter'
        ),
      });
    }
    setColors({
      blushBg: settings.blushBg,
      surfaceWhite: settings.surfaceWhite,
      charcoalInk: settings.charcoalInk,
      sageAccent: settings.sageAccent,
      blushBadgeBg: settings.blushBadgeBg,
    });
  }, [settings]);

  const toggleSection = (key: keyof LayoutSectionConfig) => {
    setLayoutDraft((prev) => ({
      ...prev,
      sections: {
        ...prev.sections,
        [key]: !prev.sections[key],
      },
    }));
  };

  const moveOrder = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= layoutDraft.homepageOrder.length) return;
    const nextOrder = [...layoutDraft.homepageOrder];
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(nextIndex, 0, moved);
    setLayoutDraft((prev) => ({ ...prev, homepageOrder: nextOrder }));
  };

  const isSectionVisibleInOrder = (id: HomepageSectionId): boolean => {
    if (id === 'homepageAd') return layoutDraft.sections.adsEnabled;
    return layoutDraft.sections[id];
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await onSaveLayoutAndColors(layoutDraft, colors);
    } finally {
      setSaving(false);
    }
  };

  const groups: ('Global Chrome' | 'Homepage' | 'Sidebar Widgets' | 'Monetization')[] = [
    'Global Chrome',
    'Homepage',
    'Sidebar Widgets',
    'Monetization',
  ];

  return (
    <form onSubmit={handleSave} className="space-y-6">
      {/* Header Actions */}
      <div className="bg-white rounded-xl p-5 border border-[#2B2B2B]/10 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold">
            Website Layout &amp; Design Management
          </h2>
          <p className="text-xs text-[#6B6266]">
            Toggle section visibility, reorder homepage frames, customize headings, and adjust theme colors live.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onRequestReset}
            disabled={saving}
            className="px-4 py-2 rounded-xl border border-[#2B2B2B]/15 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#FFF0F5] cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#8A9A8B] transition-colors cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving Layout...' : 'Save Layout Changes'}</span>
          </button>
        </div>
      </div>

      {/* Main Split: Controls (Left) + Live Wireframe Preview (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-6 items-start">
        <div className="space-y-6">
          {/* Visibility Switches */}
          <div className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-5">
            <h3 className="font-display text-lg font-semibold">Section Visibility Controls</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {groups.map((grp) => (
                <div key={grp} className="space-y-2.5">
                  <div className="text-xs font-semibold text-[#5E6E5F] pb-1 border-b border-[#2B2B2B]/10">
                    {grp}
                  </div>
                  {SECTION_TOGGLES.filter((s) => s.group === grp).map((sec) => {
                    const active = layoutDraft.sections[sec.key];
                    return (
                      <div
                        key={sec.key}
                        className="flex items-center justify-between gap-3 py-1.5"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#2B2B2B]">{sec.label}</div>
                          <div className="text-[11px] text-[#6B6266] truncate">
                            {sec.description}
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={active}
                          aria-label={`Toggle ${sec.label}`}
                          onClick={() => toggleSection(sec.key)}
                          className={`px-3 py-1 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#2B2B2B] text-white'
                              : 'bg-neutral-100 text-neutral-600 border border-neutral-200'
                          }`}
                        >
                          {active ? 'ON' : 'OFF'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* Reorder Homepage Sections */}
          <div className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-4">
            <div>
              <h3 className="font-display text-lg font-semibold">Homepage Section Order</h3>
              <p className="text-xs text-[#6B6266]">
                Arrange the vertical order of sections on your public homepage.
              </p>
            </div>
            <div className="divide-y divide-[#2B2B2B]/10 border border-[#2B2B2B]/10 rounded-xl overflow-hidden">
              {layoutDraft.homepageOrder.map((secId, idx) => {
                const visible = isSectionVisibleInOrder(secId);
                return (
                  <div
                    key={secId}
                    className={`px-4 py-2.5 flex items-center justify-between gap-3 ${
                      visible ? 'bg-white' : 'bg-neutral-50 opacity-65'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono text-xs text-[#6B6266] tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="text-xs font-medium truncate">
                        {HOMEPAGE_SECTION_LABELS[secId]}
                      </span>
                      {!visible && (
                        <span className="text-[11px] text-[#6B6266]">(Hidden)</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveOrder(idx, -1)}
                        aria-label={`Move ${HOMEPAGE_SECTION_LABELS[secId]} up`}
                        className="p-1.5 rounded-lg border border-[#2B2B2B]/10 hover:bg-[#FFF0F5] cursor-pointer disabled:opacity-35"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === layoutDraft.homepageOrder.length - 1}
                        onClick={() => moveOrder(idx, 1)}
                        aria-label={`Move ${HOMEPAGE_SECTION_LABELS[secId]} down`}
                        className="p-1.5 rounded-lg border border-[#2B2B2B]/10 hover:bg-[#FFF0F5] cursor-pointer disabled:opacity-35"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section Headings & Display Settings */}
          <div className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-4">
            <h3 className="font-display text-lg font-semibold">
              Section Headings &amp; Theme Palette
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">Trending Section Title</label>
                <input
                  type="text"
                  value={layoutDraft.trendingTitle}
                  onChange={(e) =>
                    setLayoutDraft({ ...layoutDraft, trendingTitle: e.target.value })
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Latest Feed Title</label>
                <input
                  type="text"
                  value={layoutDraft.latestTitle}
                  onChange={(e) =>
                    setLayoutDraft({ ...layoutDraft, latestTitle: e.target.value })
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Sidebar Categories Title</label>
                <input
                  type="text"
                  value={layoutDraft.sidebarCategoriesTitle}
                  onChange={(e) =>
                    setLayoutDraft({
                      ...layoutDraft,
                      sidebarCategoriesTitle: e.target.value,
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Sidebar Popular Title</label>
                <input
                  type="text"
                  value={layoutDraft.sidebarPopularTitle}
                  onChange={(e) =>
                    setLayoutDraft({ ...layoutDraft, sidebarPopularTitle: e.target.value })
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Initial Latest Posts Count
                </label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={layoutDraft.postsPerPage}
                  onChange={(e) =>
                    setLayoutDraft({
                      ...layoutDraft,
                      postsPerPage: Math.max(1, Math.min(24, Number(e.target.value) || 4)),
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-[#2B2B2B]/10">
              <div className="text-xs font-semibold mb-3">Theme Color Palette</div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {[
                  { key: 'blushBg' as const, label: 'Canvas Bg' },
                  { key: 'surfaceWhite' as const, label: 'Card Surface' },
                  { key: 'charcoalInk' as const, label: 'Primary Ink' },
                  { key: 'sageAccent' as const, label: 'Sage Accent' },
                  { key: 'blushBadgeBg' as const, label: 'Badge Blush' },
                ].map(({ key, label }) => (
                  <label key={key} className="block text-[11px] font-medium space-y-1">
                    <span className="block text-[#6B6266]">{label}</span>
                    <div className="flex items-center gap-2 border border-[#2B2B2B]/15 rounded-lg p-1.5 bg-white">
                      <input
                        type="color"
                        value={colors[key]}
                        onChange={(e) => setColors({ ...colors, [key]: e.target.value })}
                        className="w-6 h-6 rounded border-0 cursor-pointer bg-transparent"
                      />
                      <span className="font-mono text-[10px] uppercase">{colors[key]}</span>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Live Layout Wireframe Preview */}
        <div className="bg-white rounded-xl p-5 border border-[#2B2B2B]/10 space-y-4 sticky top-6">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold inline-flex items-center gap-1.5">
              <Eye className="w-4 h-4 text-[#8A9A8B]" />
              <span>Live Layout Preview</span>
            </h3>
            <span className="text-[11px] text-[#6B6266]">Updates as you toggle</span>
          </div>

          <div
            style={{ backgroundColor: colors.blushBg, color: colors.charcoalInk }}
            className="rounded-xl p-3 border border-[#2B2B2B]/10 space-y-2.5 text-[11px]"
          >
            {layoutDraft.sections.topBar && (
              <div
                style={{ backgroundColor: colors.charcoalInk }}
                className="text-white px-3 py-1.5 rounded-lg flex justify-between"
              >
                <span>Top Utility Bar</span>
                <span>Social Links</span>
              </div>
            )}

            {layoutDraft.sections.header && (
              <div
                style={{ backgroundColor: colors.surfaceWhite }}
                className="px-3 py-2.5 rounded-lg border border-[#2B2B2B]/10 flex items-center justify-between"
              >
                <span className="font-display font-bold text-sm">{settings.siteTitle}</span>
                {layoutDraft.sections.navigation && (
                  <span className="text-[10px] text-[#6B6266]">Nav Menu · Search</span>
                )}
              </div>
            )}

            {layoutDraft.sections.adsEnabled && (
              <div className="border border-dashed border-[#8A9A8B] bg-white/80 rounded-lg py-1.5 text-center text-[10px] text-[#6B6266]">
                Header Ad Slot
              </div>
            )}

            <div
              className={`grid gap-2.5 ${
                layoutDraft.sections.sidebar ? 'grid-cols-[1.8fr_1fr]' : 'grid-cols-1'
              }`}
            >
              {/* Main column in live order */}
              <div className="space-y-2">
                {layoutDraft.homepageOrder.map((secId) => {
                  if (!isSectionVisibleInOrder(secId)) return null;
                  if (secId === 'homepageBanners') {
                    return (
                      <div key={secId} className="grid grid-cols-2 gap-1.5">
                        <div className="rounded-lg bg-[#2B2B2B]/80 text-white p-2 text-[10px]">
                          Banner 1
                        </div>
                        <div className="rounded-lg bg-[#2B2B2B]/80 text-white p-2 text-[10px]">
                          Banner 2
                        </div>
                      </div>
                    );
                  }
                  if (secId === 'heroSlider') {
                    return (
                      <div
                        key={secId}
                        className="rounded-lg bg-[#2B2B2B] text-white p-3 text-center text-[10px]"
                      >
                        Hero Featured Slider
                      </div>
                    );
                  }
                  if (secId === 'trendingPosts') {
                    return (
                      <div
                        key={secId}
                        style={{ backgroundColor: colors.surfaceWhite }}
                        className="rounded-lg p-2 border border-[#2B2B2B]/10"
                      >
                        <div className="font-semibold mb-1">{layoutDraft.trendingTitle}</div>
                        <div className="grid grid-cols-3 gap-1">
                          <div className="h-6 rounded bg-[#FFF0F5]" />
                          <div className="h-6 rounded bg-[#FFF0F5]" />
                          <div className="h-6 rounded bg-[#FFF0F5]" />
                        </div>
                      </div>
                    );
                  }
                  if (secId === 'homepageAd') {
                    return (
                      <div
                        key={secId}
                        className="border border-dashed border-[#8A9A8B] bg-white/80 rounded-lg py-1.5 text-center text-[10px] text-[#6B6266]"
                      >
                        Homepage Ad Slot
                      </div>
                    );
                  }
                  if (secId === 'latestPosts') {
                    return (
                      <div
                        key={secId}
                        style={{ backgroundColor: colors.surfaceWhite }}
                        className="rounded-lg p-2 border border-[#2B2B2B]/10 space-y-1"
                      >
                        <div className="font-semibold">
                          {layoutDraft.latestTitle} ({layoutDraft.postsPerPage})
                        </div>
                        <div className="h-5 rounded bg-[#FFF0F5]" />
                        <div className="h-5 rounded bg-[#FFF0F5]" />
                      </div>
                    );
                  }
                  return null;
                })}
              </div>

              {/* Sidebar column */}
              {layoutDraft.sections.sidebar && (
                <div className="space-y-1.5">
                  {layoutDraft.sections.sidebarAuthor && (
                    <div
                      style={{ backgroundColor: colors.surfaceWhite }}
                      className="rounded-lg p-2 text-center border border-[#2B2B2B]/10"
                    >
                      Author Bio
                    </div>
                  )}
                  {layoutDraft.sections.sidebarCategories && (
                    <div
                      style={{ backgroundColor: colors.surfaceWhite }}
                      className="rounded-lg p-2 border border-[#2B2B2B]/10"
                    >
                      {layoutDraft.sidebarCategoriesTitle}
                    </div>
                  )}
                  {layoutDraft.sections.sidebarPopular && (
                    <div
                      style={{ backgroundColor: colors.surfaceWhite }}
                      className="rounded-lg p-2 border border-[#2B2B2B]/10"
                    >
                      {layoutDraft.sidebarPopularTitle}
                    </div>
                  )}
                  {layoutDraft.sections.sidebarInstagram && (
                    <div
                      style={{ backgroundColor: colors.surfaceWhite }}
                      className="rounded-lg p-2 border border-[#2B2B2B]/10"
                    >
                      Instagram Grid
                    </div>
                  )}
                  {layoutDraft.sections.adsEnabled && (
                    <div className="border border-dashed border-[#8A9A8B] bg-white/80 rounded-lg py-3 text-center text-[10px] text-[#6B6266]">
                      Sidebar Ad
                    </div>
                  )}
                </div>
              )}
            </div>

            {layoutDraft.sections.footer && (
              <div
                style={{ backgroundColor: colors.surfaceWhite }}
                className="rounded-lg p-2.5 text-center border border-[#2B2B2B]/10"
              >
                Site Footer
              </div>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
