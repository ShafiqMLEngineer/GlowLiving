'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileText,
  Globe,
  Layers,
  Plus,
  Power,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import AdSlot from '@/components/AdSlot';
import { validateAndProcessAdCode } from '@/lib/adSanitizer';
import { normalizeAdParagraphIndex } from '@/lib/adTargeting';
import { AdPlacement, AdTargetType, BannerAdItem, PageItem, PostItem } from '@/types/blog';

interface BannerAdsPanelProps {
  bannerAds: BannerAdItem[];
  adsTxt: string;
  adsEnabledGlobally: boolean;
  posts?: PostItem[];
  pages?: PageItem[];
  onSaveAd: (ad: Partial<BannerAdItem>) => Promise<{ ok: boolean; error?: string }>;
  onToggleAd: (id: string, enabled: boolean) => Promise<void>;
  onDeleteAd: (id: string) => void;
  onSaveAdsTxt: (content: string) => Promise<void>;
  onToggleGlobalAds: (enabled: boolean) => Promise<void>;
  onTogglePostAds?: (post: PostItem, adsEnabled: boolean) => Promise<void>;
  onTogglePageAds?: (page: PageItem, adsEnabled: boolean) => Promise<void>;
}

const PLACEMENT_OPTIONS: {
  value: AdPlacement;
  label: string;
  hint: string;
  scopes: AdTargetType[];
}[] = [
  {
    value: 'header',
    label: 'Header Leaderboard (728×90)',
    hint: 'Top of Homepage, Category, Post & Static pages',
    scopes: ['global', 'post', 'page'],
  },
  {
    value: 'homepage',
    label: 'Homepage Mid-Feed Banner',
    hint: 'Inside the Homepage main column between sections',
    scopes: ['global'],
  },
  {
    value: 'between-posts',
    label: 'Between Posts Banner',
    hint: 'Inserted cleanly between Latest Stories cards',
    scopes: ['global'],
  },
  {
    value: 'before-content',
    label: 'Before Content (Top of Article / Page)',
    hint: 'Right before the main body text on Posts or Static Pages',
    scopes: ['global', 'post', 'page'],
  },
  {
    value: 'middle-content',
    label: 'Middle of Content',
    hint: 'Automatically centered inside Post or Page body',
    scopes: ['global', 'post', 'page'],
  },
  {
    value: 'in-article',
    label: 'In-Article Mid-Post Slot (Legacy / Post Mid)',
    hint: 'Placed inside Single Post body (before 2nd H2 or midpoint)',
    scopes: ['global', 'post'],
  },
  {
    value: 'between-paragraphs',
    label: 'Between Paragraphs (After Paragraph #N)',
    hint: 'Inserted cleanly after a chosen paragraph number inside Posts or Pages',
    scopes: ['global', 'post', 'page'],
  },
  {
    value: 'after-content',
    label: 'After Content / End of Post or Page',
    hint: 'Immediately after the main body content',
    scopes: ['global', 'post', 'page'],
  },
  {
    value: 'sidebar',
    label: 'Sidebar Ad Unit (300×250)',
    hint: 'Right sidebar (when sidebar is enabled)',
    scopes: ['global', 'post', 'page'],
  },
  {
    value: 'footer',
    label: 'Footer Leaderboard (728×90)',
    hint: 'Just above the global site footer',
    scopes: ['global'],
  },
];

export default function BannerAdsPanel({
  bannerAds,
  adsTxt,
  adsEnabledGlobally,
  posts = [],
  pages = [],
  onSaveAd,
  onToggleAd,
  onDeleteAd,
  onSaveAdsTxt,
  onToggleGlobalAds,
  onTogglePostAds,
  onTogglePageAds,
}: BannerAdsPanelProps) {
  const [editingAd, setEditingAd] = useState<Partial<BannerAdItem> | null>(null);
  const [showLivePreview, setShowLivePreview] = useState(true);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [togglingEntityId, setTogglingEntityId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [adsTxtDraft, setAdsTxtDraft] = useState(adsTxt);
  const [savingAdsTxt, setSavingAdsTxt] = useState(false);

  const [targetPickerSearch, setTargetPickerSearch] = useState('');
  const [entityTab, setEntityTab] = useState<'posts' | 'pages'>('posts');
  const [entitySearch, setEntitySearch] = useState('');

  React.useEffect(() => {
    setAdsTxtDraft(adsTxt);
  }, [adsTxt]);

  const activeTargetType: AdTargetType = editingAd?.targetType || 'global';

  const availablePlacements = useMemo(
    () => PLACEMENT_OPTIONS.filter((opt) => opt.scopes.includes(activeTargetType)),
    [activeTargetType]
  );

  const liveValidation = useMemo(() => {
    if (!editingAd) return null;
    if (!(editingAd.code || '').trim()) {
      return {
        valid: false,
        mode: 'html' as const,
        sanitizedHtml: '',
        error: 'Paste AdSense, Adsterra, HTML banner, or iframe code to validate.',
      };
    }
    return validateAndProcessAdCode(editingAd.code || '');
  }, [editingAd]);

  const filteredTargetPosts = useMemo(() => {
    const q = targetPickerSearch.trim().toLowerCase();
    if (!q) return posts;
    return posts.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [posts, targetPickerSearch]);

  const filteredTargetPages = useMemo(() => {
    const q = targetPickerSearch.trim().toLowerCase();
    if (!q) return pages;
    return pages.filter(
      (p) => p.title.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q)
    );
  }, [pages, targetPickerSearch]);

  const filteredEntityPosts = useMemo(() => {
    const q = entitySearch.trim().toLowerCase();
    if (!q) return posts;
    return posts.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [posts, entitySearch]);

  const filteredEntityPages = useMemo(() => {
    const q = entitySearch.trim().toLowerCase();
    if (!q) return pages;
    return pages.filter(
      (p) => p.title.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q)
    );
  }, [pages, entitySearch]);

  const describeTarget = (ad: BannerAdItem): string => {
    const scope = ad.targetType || 'global';
    if (scope === 'global') return 'Entire Website (Global)';
    const ids = Array.isArray(ad.targetIds) ? ad.targetIds : [];
    if (scope === 'post') {
      if (ids.length === 1) {
        const hit = posts.find((p) => p.id === ids[0]);
        return hit ? `Post: "${hit.title}"` : '1 Specific Blog Post';
      }
      return `${ids.length} Specific Blog Posts`;
    }
    if (ids.length === 1) {
      const hit = pages.find((p) => p.id === ids[0]);
      return hit ? `Page: "${hit.title}"` : '1 Specific Page';
    }
    return `${ids.length} Specific Pages`;
  };

  const handleTargetScopeChange = (nextScope: AdTargetType) => {
    if (!editingAd) return;
    const validForScope = PLACEMENT_OPTIONS.filter((opt) => opt.scopes.includes(nextScope));
    const currentPlacementStillValid = validForScope.some(
      (opt) => opt.value === editingAd.placement
    );
    const fallbackPlacement =
      nextScope === 'global'
        ? 'header'
        : currentPlacementStillValid
          ? (editingAd.placement as AdPlacement)
          : 'before-content';
    setTargetPickerSearch('');
    setFormError(null);
    setEditingAd({
      ...editingAd,
      targetType: nextScope,
      targetIds: nextScope === 'global' ? [] : editingAd.targetType === nextScope ? editingAd.targetIds || [] : [],
      placement: currentPlacementStillValid ? editingAd.placement : fallbackPlacement,
    });
  };

  const toggleTargetId = (targetId: string) => {
    if (!editingAd) return;
    const current = Array.isArray(editingAd.targetIds) ? editingAd.targetIds : [];
    const next = current.includes(targetId)
      ? current.filter((id) => id !== targetId)
      : [...current, targetId];
    setFormError(null);
    setEditingAd({ ...editingAd, targetIds: next });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAd || saving) return;
    setFormError(null);

    if (!(editingAd.name || '').trim()) {
      setFormError('Please enter a descriptive advertisement name.');
      return;
    }

    const scope = editingAd.targetType || 'global';
    if (scope !== 'global' && (!editingAd.targetIds || editingAd.targetIds.length === 0)) {
      setFormError(
        scope === 'post'
          ? 'Please select at least one blog post for this advertisement.'
          : 'Please select at least one static page for this advertisement.'
      );
      return;
    }

    const check = validateAndProcessAdCode(editingAd.code || '');
    if (!check.valid) {
      setFormError(check.error || 'Invalid advertisement code.');
      return;
    }

    setSaving(true);
    try {
      const payload: Partial<BannerAdItem> = {
        ...editingAd,
        targetType: scope,
        targetIds: scope === 'global' ? [] : editingAd.targetIds || [],
        paragraphIndex: normalizeAdParagraphIndex(editingAd.paragraphIndex),
      };
      const res = await onSaveAd(payload);
      if (!res.ok) {
        setFormError(res.error || 'Could not save advertisement.');
        return;
      }
      setEditingAd(null);
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (ad: BannerAdItem) => {
    if (togglingId) return;
    setTogglingId(ad.id);
    try {
      await onToggleAd(ad.id, !ad.enabled);
    } finally {
      setTogglingId(null);
    }
  };

  const handleToggleEntityAds = async (
    kind: 'post' | 'page',
    item: PostItem | PageItem,
    nextEnabled: boolean
  ) => {
    if (togglingEntityId) return;
    setTogglingEntityId(item.id);
    try {
      if (kind === 'post' && onTogglePostAds) {
        await onTogglePostAds(item as PostItem, nextEnabled);
      } else if (kind === 'page' && onTogglePageAds) {
        await onTogglePageAds(item as PageItem, nextEnabled);
      }
    } finally {
      setTogglingEntityId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Global Banner Ads Header & Master Status */}
      <div className="bg-white rounded-xl p-5 border border-[#2B2B2B]/10 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold">Ads &amp; Placements Manager</h2>
          <p className="text-xs text-[#6B6266]">
            Manage global Homepage/Header/Sidebar/Footer ads and target specific blog posts or static pages across multiple content positions.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onToggleGlobalAds(!adsEnabledGlobally)}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer border transition-colors ${
              adsEnabledGlobally
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-neutral-100 border-neutral-200 text-neutral-700'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            <span>Global Ads: {adsEnabledGlobally ? 'Enabled' : 'Paused'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setTargetPickerSearch('');
              setShowLivePreview(true);
              setEditingAd({
                name: '',
                placement: 'header',
                targetType: 'global',
                targetIds: [],
                paragraphIndex: 2,
                code: '',
                enabled: true,
              });
            }}
            className="px-4 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#8A9A8B] transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Advertisement</span>
          </button>
        </div>
      </div>

      {/* Add / Edit Ad Form with Target Scope, Multi-Position, Validation & Preview */}
      {editingAd && (
        <form
          onSubmit={handleSave}
          className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-semibold">
              {editingAd.id ? 'Edit Advertisement Unit' : 'Create Advertisement Unit'}
            </h3>
            <button
              type="button"
              onClick={() => setShowLivePreview((v) => !v)}
              className="px-3 py-1.5 rounded-lg bg-[#FFF0F5] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#FCE4EC]"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{showLivePreview ? 'Hide Preview' : 'Preview Ad'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Advertisement Name *</label>
              <input
                type="text"
                required
                value={editingAd.name || ''}
                onChange={(e) => setEditingAd({ ...editingAd, name: e.target.value })}
                placeholder="e.g. Skincare Guide In-Content Ad"
                className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm outline-none focus:border-[#8A9A8B]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Target Scope *</label>
              <select
                value={activeTargetType}
                onChange={(e) => handleTargetScopeChange(e.target.value as AdTargetType)}
                className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm bg-white outline-none focus:border-[#8A9A8B]"
              >
                <option value="global">Entire Website (Global)</option>
                <option value="post">Specific Blog Post(s)</option>
                <option value="page">Specific Static Page(s)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Ad Position *</label>
              <select
                value={editingAd.placement || 'header'}
                onChange={(e) =>
                  setEditingAd({ ...editingAd, placement: e.target.value as AdPlacement })
                }
                className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm bg-white outline-none focus:border-[#8A9A8B]"
              >
                {availablePlacements.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Paragraph index & active toggle row */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
            {editingAd.placement === 'between-paragraphs' && (
              <div>
                <label className="block text-xs font-medium mb-1">
                  Insert After Paragraph # (1 – 20)
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={normalizeAdParagraphIndex(editingAd.paragraphIndex)}
                  onChange={(e) =>
                    setEditingAd({
                      ...editingAd,
                      paragraphIndex: normalizeAdParagraphIndex(e.target.value),
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm outline-none focus:border-[#8A9A8B]"
                />
              </div>
            )}

            <div className={editingAd.placement === 'between-paragraphs' ? '' : 'md:col-span-2'}>
              <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#FFF0F5] text-xs font-medium cursor-pointer w-full">
                <input
                  type="checkbox"
                  checked={editingAd.enabled ?? true}
                  onChange={(e) => setEditingAd({ ...editingAd, enabled: e.target.checked })}
                />
                <span>Enabled on Public Website</span>
              </label>
            </div>
          </div>

          {/* Specific Blog Posts / Static Pages Selector */}
          {activeTargetType !== 'global' && (
            <div className="rounded-xl border border-[#2B2B2B]/10 bg-[#FFF0F5]/60 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-[#2B2B2B]">
                    {activeTargetType === 'post'
                      ? `Select Blog Post(s) (${(editingAd.targetIds || []).length} selected)`
                      : `Select Static Page(s) (${(editingAd.targetIds || []).length} selected)`}
                  </div>
                  <p className="text-[11px] text-[#6B6266]">
                    This ad will display ONLY on the selected {activeTargetType === 'post' ? 'posts' : 'pages'}.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      const allIds =
                        activeTargetType === 'post'
                          ? posts.map((p) => p.id)
                          : pages.map((p) => p.id);
                      setEditingAd({ ...editingAd, targetIds: allIds });
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white border border-[#2B2B2B]/15 cursor-pointer hover:bg-[#FCE4EC]"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingAd({ ...editingAd, targetIds: [] })}
                    className="px-2.5 py-1 rounded-lg bg-white border border-[#2B2B2B]/15 cursor-pointer hover:bg-neutral-50"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#6B6266] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={targetPickerSearch}
                  onChange={(e) => setTargetPickerSearch(e.target.value)}
                  placeholder={
                    activeTargetType === 'post'
                      ? 'Search posts by title or category...'
                      : 'Search pages by title or slug...'
                  }
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#2B2B2B]/15 bg-white text-xs outline-none focus:border-[#8A9A8B]"
                />
              </div>

              <div className="max-h-48 overflow-y-auto bg-white rounded-lg border border-[#2B2B2B]/10 divide-y divide-[#2B2B2B]/10">
                {activeTargetType === 'post' ? (
                  filteredTargetPosts.length === 0 ? (
                    <div className="p-3 text-xs text-[#6B6266]">No matching blog posts found.</div>
                  ) : (
                    filteredTargetPosts.map((post) => {
                      const checked = (editingAd.targetIds || []).includes(post.id);
                      return (
                        <label
                          key={post.id}
                          className="flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-[#FFF0F5]/50"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleTargetId(post.id)}
                          />
                          <span className="font-medium flex-1 truncate">{post.title}</span>
                          <span className="text-[11px] text-[#6B6266] shrink-0">
                            {post.category}
                            {post.status === 'draft' ? ' · Draft' : ''}
                          </span>
                        </label>
                      );
                    })
                  )
                ) : filteredTargetPages.length === 0 ? (
                  <div className="p-3 text-xs text-[#6B6266]">No matching pages found.</div>
                ) : (
                  filteredTargetPages.map((pg) => {
                    const checked = (editingAd.targetIds || []).includes(pg.id);
                    return (
                      <label
                        key={pg.id}
                        className="flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-[#FFF0F5]/50"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTargetId(pg.id)}
                        />
                        <span className="font-medium flex-1 truncate">{pg.title}</span>
                        <span className="text-[11px] font-mono text-[#6B6266] shrink-0">
                          /{pg.slug}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          )}

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <label className="block text-xs font-medium">
                AdSense / Custom HTML / JavaScript / Iframe Code *
              </label>
              <button
                type="button"
                onClick={() =>
                  setEditingAd({
                    ...editingAd,
                    code: '<a href="https://example.com" target="_blank" rel="noopener noreferrer"><img src="/images/bloom_home_category_1797197931695.jpg" alt="Featured Home & Beauty Offer" style="max-height:90px;width:100%;object-fit:cover;" /></a>',
                  })
                }
                className="text-[11px] text-[#5E6E5F] underline cursor-pointer"
              >
                Insert Sample Responsive Banner HTML
              </button>
            </div>
            <textarea
              rows={5}
              value={editingAd.code || ''}
              onChange={(e) => {
                setFormError(null);
                setEditingAd({ ...editingAd, code: e.target.value });
              }}
              placeholder="Paste Google AdSense snippet, Adsterra script, HTTPS <iframe>, or custom HTML banner..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#2B2B2B]/15 font-mono text-xs outline-none focus:border-[#8A9A8B]"
            />

            {/* Validation feedback */}
            {liveValidation && (editingAd.code || '').trim().length > 0 && (
              <div
                className={`mt-2 px-3 py-2 rounded-lg text-xs flex items-start gap-2 ${
                  liveValidation.valid
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-rose-50 text-rose-800 border border-rose-200'
                }`}
              >
                {liveValidation.valid ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>
                  {liveValidation.valid
                    ? `Valid advertisement code (${
                        liveValidation.mode === 'sandboxed'
                          ? 'Isolated Sandboxed Ad Frame'
                          : 'Sanitized HTML Banner'
                      }).`
                    : liveValidation.error}
                </span>
              </div>
            )}
          </div>

          {formError && (
            <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {formError}
            </div>
          )}

          {/* Live Preview */}
          {showLivePreview && (editingAd.code || '').trim().length > 0 && (
            <div className="rounded-xl bg-[#FFF0F5] p-4 space-y-2 border border-[#2B2B2B]/10">
              <div className="flex items-center justify-between text-xs text-[#6B6266]">
                <span className="font-semibold text-[#2B2B2B]">
                  Live Advertisement Preview ({editingAd.placement || 'header'})
                </span>
                <span>Exact frontend rendering</span>
              </div>
              <div className="bg-white rounded-xl p-3">
                <AdSlot
                  slot={(editingAd.placement as AdPlacement) || 'header'}
                  adCode={editingAd.code || ''}
                  adsEnabled={true}
                  isPreview={true}
                />
              </div>
            </div>
          )}

          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#8A9A8B] disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Advertisement'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingAd(null);
                setFormError(null);
              }}
              disabled={saving}
              className="px-4 py-2 rounded-xl border border-[#2B2B2B]/15 text-xs font-medium cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Existing Banner Ads List */}
      <div className="bg-white rounded-xl border border-[#2B2B2B]/10 overflow-hidden">
        {bannerAds.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm text-[#6B6266] mb-3">
              No advertisements configured yet. Add a global banner or target a specific blog post or static page.
            </p>
            <button
              type="button"
              onClick={() =>
                setEditingAd({
                  name: 'Header Leaderboard Banner',
                  placement: 'header',
                  targetType: 'global',
                  targetIds: [],
                  paragraphIndex: 2,
                  code: '',
                  enabled: true,
                })
              }
              className="px-4 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold cursor-pointer hover:bg-[#8A9A8B]"
            >
              Create First Advertisement
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#2B2B2B]/10">
            {bannerAds.map((ad) => {
              const placementLabel =
                PLACEMENT_OPTIONS.find((p) => p.value === ad.placement)?.label || ad.placement;
              const isTargeted = ad.targetType === 'post' || ad.targetType === 'page';
              return (
                <div
                  key={ad.id}
                  className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-[#FFF0F5]/30 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="text-sm font-semibold">{ad.name}</span>
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-md ${
                          ad.enabled
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-neutral-100 text-neutral-600'
                        }`}
                      >
                        {ad.enabled ? 'Active' : 'Disabled'}
                      </span>
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-md inline-flex items-center gap-1 ${
                          isTargeted
                            ? 'bg-[#FCE4EC] text-[#2B2B2B]'
                            : 'bg-[#FFF0F5] text-[#5E6E5F]'
                        }`}
                      >
                        {isTargeted ? (
                          <Layers className="w-3 h-3" />
                        ) : (
                          <Globe className="w-3 h-3" />
                        )}
                        <span>{describeTarget(ad)}</span>
                      </span>
                    </div>
                    <div className="text-xs text-[#6B6266]">
                      Position: <strong className="text-[#2B2B2B]">{placementLabel}</strong>
                      {ad.placement === 'between-paragraphs'
                        ? ` (After Paragraph #${normalizeAdParagraphIndex(ad.paragraphIndex)})`
                        : ''}{' '}
                      · Updated {ad.updatedAt}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={togglingId === ad.id}
                      onClick={() => handleToggle(ad)}
                      className="px-3 py-1.5 rounded-lg border border-[#2B2B2B]/15 text-xs font-medium hover:bg-[#FFF0F5] cursor-pointer disabled:opacity-50"
                    >
                      {togglingId === ad.id ? 'Updating...' : ad.enabled ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFormError(null);
                        setTargetPickerSearch('');
                        setShowLivePreview(true);
                        setEditingAd({
                          ...ad,
                          targetType: ad.targetType || 'global',
                          targetIds: Array.isArray(ad.targetIds) ? ad.targetIds : [],
                          paragraphIndex: normalizeAdParagraphIndex(ad.paragraphIndex),
                        });
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#FFF0F5] text-xs font-medium hover:bg-[#FCE4EC] cursor-pointer"
                    >
                      Edit &amp; Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteAd(ad.id)}
                      aria-label={`Delete ${ad.name}`}
                      className="p-1.5 rounded-lg text-rose-700 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Per-Post & Per-Page Independent Ad Controls */}
      {(posts.length > 0 || pages.length > 0) && (
        <div className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-semibold inline-flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#8A9A8B]" />
                <span>Per-Post &amp; Per-Page Ad Controls</span>
              </h3>
              <p className="text-xs text-[#6B6266]">
                Turn advertisements on or off individually for any blog post or static page, or assign an ad directly to one specific post/page.
              </p>
            </div>
            <div className="flex items-center gap-1.5 bg-[#FFF0F5] p-1 rounded-xl text-xs font-medium">
              <button
                type="button"
                onClick={() => setEntityTab('posts')}
                className={`px-3 py-1.5 rounded-lg cursor-pointer transition-colors ${
                  entityTab === 'posts' ? 'bg-[#2B2B2B] text-white' : 'text-[#2B2B2B]'
                }`}
              >
                Blog Posts ({posts.length})
              </button>
              <button
                type="button"
                onClick={() => setEntityTab('pages')}
                className={`px-3 py-1.5 rounded-lg cursor-pointer transition-colors ${
                  entityTab === 'pages' ? 'bg-[#2B2B2B] text-white' : 'text-[#2B2B2B]'
                }`}
              >
                Static Pages ({pages.length})
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#6B6266] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={entitySearch}
              onChange={(e) => setEntitySearch(e.target.value)}
              placeholder={
                entityTab === 'posts'
                  ? 'Filter blog posts by title or category...'
                  : 'Filter static pages by title or slug...'
              }
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#2B2B2B]/15 text-xs outline-none focus:border-[#8A9A8B]"
            />
          </div>

          <div className="divide-y divide-[#2B2B2B]/10 border border-[#2B2B2B]/10 rounded-xl max-h-80 overflow-y-auto">
            {entityTab === 'posts' ? (
              filteredEntityPosts.length === 0 ? (
                <div className="p-4 text-xs text-[#6B6266]">No matching blog posts.</div>
              ) : (
                filteredEntityPosts.map((post) => {
                  const adsOn = post.adsEnabled !== false;
                  const targetedCount = bannerAds.filter(
                    (a) =>
                      a.enabled &&
                      a.targetType === 'post' &&
                      (a.targetIds || []).includes(post.id)
                  ).length;

                  return (
                    <div
                      key={post.id}
                      className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-[#2B2B2B] truncate">{post.title}</div>
                        <div className="text-[11px] text-[#6B6266]">
                          /post/{post.slug} · {post.category}
                          {targetedCount > 0
                            ? ` · ${targetedCount} targeted ${targetedCount === 1 ? 'ad' : 'ads'}`
                            : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setFormError(null);
                            setTargetPickerSearch('');
                            setShowLivePreview(true);
                            setEditingAd({
                              name: `${post.title.slice(0, 45)} Ad`,
                              placement: 'before-content',
                              targetType: 'post',
                              targetIds: [post.id],
                              paragraphIndex: 2,
                              code: '',
                              enabled: true,
                            });
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-[#FFF0F5] hover:bg-[#FCE4EC] font-medium cursor-pointer"
                        >
                          + Assign Ad
                        </button>
                        {onTogglePostAds && (
                          <button
                            type="button"
                            disabled={togglingEntityId === post.id}
                            onClick={() => handleToggleEntityAds('post', post, !adsOn)}
                            className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer disabled:opacity-50 ${
                              adsOn
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-neutral-100 border-neutral-200 text-neutral-700'
                            }`}
                          >
                            {togglingEntityId === post.id
                              ? 'Saving...'
                              : adsOn
                                ? 'Ads: ON'
                                : 'Ads: OFF'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )
            ) : filteredEntityPages.length === 0 ? (
              <div className="p-4 text-xs text-[#6B6266]">No matching static pages.</div>
            ) : (
              filteredEntityPages.map((pg) => {
                const adsOn = pg.adsEnabled !== false;
                const targetedCount = bannerAds.filter(
                  (a) =>
                    a.enabled &&
                    a.targetType === 'page' &&
                    (a.targetIds || []).includes(pg.id)
                ).length;

                return (
                  <div
                    key={pg.id}
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-[#2B2B2B] truncate">{pg.title}</div>
                      <div className="text-[11px] text-[#6B6266]">
                        /{pg.slug}
                        {targetedCount > 0
                          ? ` · ${targetedCount} targeted ${targetedCount === 1 ? 'ad' : 'ads'}`
                          : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setFormError(null);
                          setTargetPickerSearch('');
                          setShowLivePreview(true);
                          setEditingAd({
                            name: `${pg.title.slice(0, 45)} Ad`,
                            placement: 'before-content',
                            targetType: 'page',
                            targetIds: [pg.id],
                            paragraphIndex: 2,
                            code: '',
                            enabled: true,
                          });
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#FFF0F5] hover:bg-[#FCE4EC] font-medium cursor-pointer"
                      >
                        + Assign Ad
                      </button>
                      {onTogglePageAds && (
                        <button
                          type="button"
                          disabled={togglingEntityId === pg.id}
                          onClick={() => handleToggleEntityAds('page', pg, !adsOn)}
                          className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer disabled:opacity-50 ${
                            adsOn
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-neutral-100 border-neutral-200 text-neutral-700'
                          }`}
                        >
                          {togglingEntityId === pg.id
                            ? 'Saving...'
                            : adsOn
                              ? 'Ads: ON'
                              : 'Ads: OFF'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* public/ads.txt Direct Editor */}
      <div className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-lg font-semibold">Edit public/ads.txt Directly</h3>
            <p className="text-xs text-[#6B6266]">
              Served live at{' '}
              <a href="/ads.txt" target="_blank" rel="noopener noreferrer" className="underline">
                /ads.txt
              </a>{' '}
              · Verification file{' '}
              <a href="/sw.js" target="_blank" rel="noopener noreferrer" className="underline">
                /sw.js
              </a>
            </p>
          </div>
        </div>
        <textarea
          rows={4}
          value={adsTxtDraft}
          onChange={(e) => setAdsTxtDraft(e.target.value)}
          className="w-full px-3.5 py-2.5 rounded-xl border border-[#2B2B2B]/15 font-mono text-xs outline-none focus:border-[#8A9A8B]"
        />
        <button
          type="button"
          disabled={savingAdsTxt}
          onClick={async () => {
            setSavingAdsTxt(true);
            try {
              await onSaveAdsTxt(adsTxtDraft);
            } finally {
              setSavingAdsTxt(false);
            }
          }}
          className="px-5 py-2 rounded-xl bg-[#8A9A8B] text-white text-xs font-semibold cursor-pointer hover:opacity-90 disabled:opacity-50"
        >
          {savingAdsTxt ? 'Saving ads.txt...' : 'Save ads.txt File'}
        </button>
      </div>
    </div>
  );
}
