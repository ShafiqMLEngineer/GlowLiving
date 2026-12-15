'use client';

import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from 'lucide-react';
import { NavLinkItem, SiteSettings } from '@/types/blog';

interface MenusManagerPanelProps {
  settings: SiteSettings;
  onSaveMenus: (updates: Partial<SiteSettings>) => Promise<void>;
}

export default function MenusManagerPanel({
  settings,
  onSaveMenus,
}: MenusManagerPanelProps) {
  const [navLinks, setNavLinks] = useState<NavLinkItem[]>(settings.navLinks || []);
  const [footerLinks, setFooterLinks] = useState<NavLinkItem[]>(settings.footerLinks || []);
  const [footerCopyright, setFooterCopyright] = useState(
    settings.footerCopyright || `© 2026 ${settings.siteTitle}. All rights reserved.`
  );
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    setNavLinks(settings.navLinks || []);
    setFooterLinks(settings.footerLinks || []);
    setFooterCopyright(
      settings.footerCopyright || `© 2026 ${settings.siteTitle}. All rights reserved.`
    );
  }, [settings]);

  const moveItem = (
    list: NavLinkItem[],
    setter: React.Dispatch<React.SetStateAction<NavLinkItem[]>>,
    idx: number,
    dir: -1 | 1
  ) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= list.length) return;
    const copy = [...list];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    setter(copy);
  };

  const addLink = (
    setter: React.Dispatch<React.SetStateAction<NavLinkItem[]>>,
    prefix: string
  ) => {
    setter((prev) => [
      ...prev,
      {
        id: `${prefix}-${Date.now()}`,
        label: 'New Link',
        url: '/',
        openInNewTab: false,
        enabled: true,
      },
    ]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await onSaveMenus({
        navLinks: navLinks.filter((l) => l.label.trim() && l.url.trim()),
        footerLinks: footerLinks.filter((l) => l.label.trim() && l.url.trim()),
        footerCopyright: footerCopyright.trim(),
      });
    } finally {
      setSaving(false);
    }
  };

  const renderLinkEditor = (
    title: string,
    subtitle: string,
    items: NavLinkItem[],
    setter: React.Dispatch<React.SetStateAction<NavLinkItem[]>>,
    prefix: string
  ) => (
    <div className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-semibold">{title}</h3>
          <p className="text-xs text-[#6B6266]">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => addLink(setter, prefix)}
          className="px-3.5 py-2 rounded-xl bg-[#FFF0F5] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#FCE4EC] cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Link</span>
        </button>
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-[#6B6266]">No custom links configured yet.</p>
      ) : (
        <div className="space-y-3">
          {items.map((item, idx) => (
            <div
              key={item.id}
              className="p-3 rounded-xl bg-[#FFF0F5]/60 border border-[#2B2B2B]/10 grid grid-cols-1 md:grid-cols-[1fr_1.2fr_auto] gap-3 items-center"
            >
              <input
                type="text"
                value={item.label}
                onChange={(e) => {
                  const next = [...items];
                  next[idx] = { ...next[idx], label: e.target.value };
                  setter(next);
                }}
                placeholder="Link Label"
                className="px-3 py-2 rounded-lg border border-[#2B2B2B]/15 text-xs bg-white"
              />
              <input
                type="text"
                value={item.url}
                onChange={(e) => {
                  const next = [...items];
                  next[idx] = { ...next[idx], url: e.target.value };
                  setter(next);
                }}
                placeholder="/category/home-decor or https://..."
                className="px-3 py-2 rounded-lg border border-[#2B2B2B]/15 text-xs bg-white font-mono"
              />
              <div className="flex items-center gap-1.5 flex-wrap">
                <label className="inline-flex items-center gap-1 text-[11px] px-2 py-1 bg-white rounded-lg border border-[#2B2B2B]/10 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...next[idx], enabled: e.target.checked };
                      setter(next);
                    }}
                  />
                  <span>Visible</span>
                </label>
                <label className="inline-flex items-center gap-1 text-[11px] px-2 py-1 bg-white rounded-lg border border-[#2B2B2B]/10 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={item.openInNewTab}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...next[idx], openInNewTab: e.target.checked };
                      setter(next);
                    }}
                  />
                  <span>New Tab</span>
                </label>
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveItem(items, setter, idx, -1)}
                  aria-label="Move link up"
                  className="p-1.5 rounded-lg bg-white border border-[#2B2B2B]/10 cursor-pointer disabled:opacity-35"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === items.length - 1}
                  onClick={() => moveItem(items, setter, idx, 1)}
                  aria-label="Move link down"
                  className="p-1.5 rounded-lg bg-white border border-[#2B2B2B]/10 cursor-pointer disabled:opacity-35"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setter(items.filter((x) => x.id !== item.id))}
                  aria-label="Remove link"
                  className="p-1.5 rounded-lg text-rose-700 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="bg-white rounded-xl p-5 border border-[#2B2B2B]/10 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold">
            Navigation &amp; Footer Menu Management
          </h2>
          <p className="text-xs text-[#6B6266]">
            Manage header links, footer quick links, and footer copyright text. Category dropdowns and pages tagged for Nav/Footer appear automatically alongside these links.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#8A9A8B] cursor-pointer disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{saving ? 'Saving Menus...' : 'Save Navigation & Footer'}</span>
        </button>
      </div>

      {renderLinkEditor(
        'Header Navigation Links',
        'Top-level links shown in the sticky header navigation bar.',
        navLinks,
        setNavLinks,
        'nav'
      )}

      {renderLinkEditor(
        'Footer Quick Links',
        'Curated category or external links shown in the Footer Quick Links column.',
        footerLinks,
        setFooterLinks,
        'foot'
      )}

      <div className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-2">
        <label className="block text-xs font-semibold">Footer Copyright Notice</label>
        <input
          type="text"
          value={footerCopyright}
          onChange={(e) => setFooterCopyright(e.target.value)}
          className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
        />
      </div>
    </form>
  );
}
