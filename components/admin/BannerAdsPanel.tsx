'use client';

import React, { useMemo, useState } from 'react';
import { Eye, Plus, Power, Save, Trash2, AlertCircle, CheckCircle2 } from 'lucide-react';
import AdSlot from '@/components/AdSlot';
import { validateAndProcessAdCode } from '@/lib/adSanitizer';
import { AdPlacement, BannerAdItem } from '@/types/blog';

interface BannerAdsPanelProps {
  bannerAds: BannerAdItem[];
  adsTxt: string;
  adsEnabledGlobally: boolean;
  onSaveAd: (ad: Partial<BannerAdItem>) => Promise<{ ok: boolean; error?: string }>;
  onToggleAd: (id: string, enabled: boolean) => Promise<void>;
  onDeleteAd: (id: string) => void;
  onSaveAdsTxt: (content: string) => Promise<void>;
  onToggleGlobalAds: (enabled: boolean) => Promise<void>;
}

const PLACEMENT_OPTIONS: { value: AdPlacement; label: string; hint: string }[] = [
  { value: 'header', label: 'Header Leaderboard (728×90)', hint: 'Top of Homepage, Category, Post & Static pages' },
  { value: 'homepage', label: 'Homepage Mid-Feed Banner', hint: 'Inside the Homepage main column between sections' },
  { value: 'between-posts', label: 'Between Posts Banner', hint: 'Inserted cleanly between Latest Stories cards' },
  { value: 'in-article', label: 'In-Article Mid-Post Slot', hint: 'Automatically placed inside Single Post body' },
  { value: 'sidebar', label: 'Sidebar Ad Unit (300×250)', hint: 'Right sidebar across blog pages' },
  { value: 'footer', label: 'Footer Leaderboard (728×90)', hint: 'Just above the global site footer' },
];

export default function BannerAdsPanel({
  bannerAds,
  adsTxt,
  adsEnabledGlobally,
  onSaveAd,
  onToggleAd,
  onDeleteAd,
  onSaveAdsTxt,
  onToggleGlobalAds,
}: BannerAdsPanelProps) {
  const [editingAd, setEditingAd] = useState<Partial<BannerAdItem> | null>(null);
  const [showLivePreview, setShowLivePreview] = useState(true);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [adsTxtDraft, setAdsTxtDraft] = useState(adsTxt);
  const [savingAdsTxt, setSavingAdsTxt] = useState(false);

  React.useEffect(() => {
    setAdsTxtDraft(adsTxt);
  }, [adsTxt]);

  const liveValidation = useMemo(() => {
    if (!editingAd) return null;
    if (!(editingAd.code || '').trim()) {
      return { valid: false, mode: 'html' as const, sanitizedHtml: '', error: 'Paste banner HTML, iframe, or ad script to validate.' };
    }
    return validateAndProcessAdCode(editingAd.code || '');
  }, [editingAd]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAd || saving) return;
    setFormError(null);

    if (!(editingAd.name || '').trim()) {
      setFormError('Please enter a descriptive advertisement name.');
      return;
    }

    const check = validateAndProcessAdCode(editingAd.code || '');
    if (!check.valid) {
      setFormError(check.error || 'Invalid advertisement code.');
      return;
    }

    setSaving(true);
    try {
      const res = await onSaveAd(editingAd);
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

  return (
    <div className="space-y-6">
      {/* Global Banner Ads Header & Master Status */}
      <div className="bg-white rounded-xl p-5 border border-[#2B2B2B]/10 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold">Banner Ads Manager</h2>
          <p className="text-xs text-[#6B6266]">
            Add, validate, preview, enable/disable, and assign banner ads across 6 frontend placements.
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
              setShowLivePreview(true);
              setEditingAd({
                name: '',
                placement: 'header',
                code: '',
                enabled: true,
              });
            }}
            className="px-4 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#8A9A8B] transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Banner Ad</span>
          </button>
        </div>
      </div>

      {/* Add / Edit Ad Form with Real-Time Validation & Preview */}
      {editingAd && (
        <form
          onSubmit={handleSave}
          className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-semibold">
              {editingAd.id ? 'Edit Banner Advertisement' : 'Create Banner Advertisement'}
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
                placeholder="e.g. Spring Skincare Leaderboard"
                className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm outline-none focus:border-[#8A9A8B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Frontend Placement *</label>
              <select
                value={editingAd.placement || 'header'}
                onChange={(e) =>
                  setEditingAd({ ...editingAd, placement: e.target.value as AdPlacement })
                }
                className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm bg-white outline-none focus:border-[#8A9A8B]"
              >
                {PLACEMENT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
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

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <label className="block text-xs font-medium">
                Advertisement HTML / Script / Iframe Code *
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
              placeholder="Paste HTML banner (<a><img .../></a>), HTTPS <iframe>, or AdSense / Adsterra / Monetag snippet..."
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
              No banner advertisements configured yet. Add your first banner or ad network unit to display it on the site.
            </p>
            <button
              type="button"
              onClick={() =>
                setEditingAd({
                  name: 'Header Leaderboard Banner',
                  placement: 'header',
                  code: '',
                  enabled: true,
                })
              }
              className="px-4 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold cursor-pointer hover:bg-[#8A9A8B]"
            >
              Create First Banner Ad
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#2B2B2B]/10">
            {bannerAds.map((ad) => {
              const placementLabel =
                PLACEMENT_OPTIONS.find((p) => p.value === ad.placement)?.label || ad.placement;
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
                    </div>
                    <div className="text-xs text-[#6B6266]">
                      Placement: <strong className="text-[#2B2B2B]">{placementLabel}</strong> · Updated {ad.updatedAt}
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
                        setShowLivePreview(true);
                        setEditingAd(ad);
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
