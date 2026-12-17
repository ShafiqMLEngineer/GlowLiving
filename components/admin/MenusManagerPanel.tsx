'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  GripVertical,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import {
  buildDefaultFlatNavLinks,
  classifyNavLinkSource,
  cleanNavLinksForSave,
  getDefaultPageNavLabel,
  getPageHref,
  isNavManaged,
  isValidNavUrl,
  MAX_NAV_LINKS,
  normalizeNavUrl,
  resolveEffectiveNavLinks,
  toGroupSlug,
  validateNavLinks,
} from '@/lib/navUtils';
import { CategoryItem, NavLinkItem, PageItem, SiteSettings } from '@/types/blog';

const DELETED_HISTORY_KEY = 'glow_deleted_nav_links_v1';
const MAX_DELETED_HISTORY = 20;

interface DeletedNavEntry {
  item: NavLinkItem;
  deletedAt: number;
}

export interface MenusManagerPanelProps {
  settings: SiteSettings;
  categories?: CategoryItem[];
  pages?: PageItem[];
  onSaveMenus: (
    updates: Partial<SiteSettings>,
    options?: { successMessage?: string }
  ) => Promise<boolean>;
  onNotice?: (message: string, type?: 'success' | 'error') => void;
}

interface PendingDelete {
  scope: 'nav' | 'footer';
  item: NavLinkItem;
}

function loadDeletedHistory(): DeletedNavEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DELETED_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is DeletedNavEntry =>
          Boolean(
            entry &&
              typeof entry === 'object' &&
              (entry as DeletedNavEntry).item &&
              typeof (entry as DeletedNavEntry).item.label === 'string' &&
              typeof (entry as DeletedNavEntry).item.url === 'string'
          )
      )
      .slice(0, MAX_DELETED_HISTORY);
  } catch {
    return [];
  }
}

function saveDeletedHistory(entries: DeletedNavEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      DELETED_HISTORY_KEY,
      JSON.stringify(entries.slice(0, MAX_DELETED_HISTORY))
    );
  } catch {
    // Ignore storage quota errors
  }
}

function serializeMenuState(
  navLinks: NavLinkItem[],
  managed: boolean,
  footerLinks: NavLinkItem[],
  footerCopyright: string
): string {
  return JSON.stringify({
    navLinks: cleanNavLinksForSave(navLinks),
    managed,
    footerLinks: cleanNavLinksForSave(footerLinks),
    footerCopyright: footerCopyright.trim(),
  });
}

export default function MenusManagerPanel({
  settings,
  categories = [],
  pages = [],
  onSaveMenus,
  onNotice,
}: MenusManagerPanelProps) {
  const defaultCopyright =
    settings.footerCopyright || `© 2026 ${settings.siteTitle}. All rights reserved.`;

  const initialNavLinks = useMemo(
    () => resolveEffectiveNavLinks(settings, categories, pages),
    [settings, categories, pages]
  );

  const [navLinks, setNavLinks] = useState<NavLinkItem[]>(initialNavLinks);
  const [footerLinks, setFooterLinks] = useState<NavLinkItem[]>(settings.footerLinks || []);
  const [footerCopyright, setFooterCopyright] = useState(defaultCopyright);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [validationVisible, setValidationVisible] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [inlineInfo, setInlineInfo] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [deletedHistory, setDeletedHistory] = useState<DeletedNavEntry[]>([]);
  const [quickAddValue, setQuickAddValue] = useState('');
  const [dragState, setDragState] = useState<{
    scope: 'nav' | 'footer';
    fromIndex: number;
    overIndex: number | null;
  } | null>(null);

  const saveLockRef = useRef(false);
  const baselineRef = useRef(
    serializeMenuState(
      initialNavLinks,
      isNavManaged(settings),
      settings.footerLinks || [],
      defaultCopyright
    )
  );

  useEffect(() => {
    setDeletedHistory(loadDeletedHistory());
  }, []);

  // Sync from incoming settings only when admin has no unsaved edits.
  useEffect(() => {
    if (dirty) return;
    const resolved = resolveEffectiveNavLinks(settings, categories, pages);
    const nextFooter = settings.footerLinks || [];
    const nextCopy =
      settings.footerCopyright || `© 2026 ${settings.siteTitle}. All rights reserved.`;
    setNavLinks(resolved);
    setFooterLinks(nextFooter);
    setFooterCopyright(nextCopy);
    baselineRef.current = serializeMenuState(resolved, isNavManaged(settings), nextFooter, nextCopy);
  }, [settings, categories, pages, dirty]);

  const navValidation = useMemo(() => validateNavLinks(navLinks), [navLinks]);
  const footerValidation = useMemo(() => validateNavLinks(footerLinks), [footerLinks]);

  const quickAddOptions = useMemo(() => {
    const existingUrls = new Set(navLinks.map((l) => normalizeNavUrl(l.url)));
    const options: { key: string; label: string; url: string; group: string }[] = [];
    const added = new Set<string>();

    const offer = (label: string, url: string, group: string) => {
      const norm = normalizeNavUrl(url);
      if (!label.trim() || !norm || existingUrls.has(norm) || added.has(norm)) return;
      added.add(norm);
      options.push({ key: `${group}:${norm}`, label: label.trim(), url, group });
    };

    offer('Home', '/', 'Core');

    for (const cat of [...categories].sort((a, b) => a.name.localeCompare(b.name))) {
      offer(cat.name, `/category/${cat.slug}`, 'Categories');
    }

    for (const cat of categories) {
      const grp = (cat.group || '').trim();
      const slug = toGroupSlug(grp);
      if (grp && slug) {
        offer(grp, `/category/${slug}`, 'Category Groups');
      }
    }

    for (const pg of [...pages].sort((a, b) =>
      getDefaultPageNavLabel(a).localeCompare(getDefaultPageNavLabel(b))
    )) {
      offer(getDefaultPageNavLabel(pg), getPageHref(pg.slug), 'Pages');
    }

    return options;
  }, [navLinks, categories, pages]);

  const markDirty = () => {
    setDirty(true);
    setInlineError(null);
    setInlineInfo(null);
  };

  const reorderList = (
    list: NavLinkItem[],
    setter: React.Dispatch<React.SetStateAction<NavLinkItem[]>>,
    fromIndex: number,
    toIndex: number
  ) => {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= list.length ||
      toIndex >= list.length
    ) {
      return;
    }
    const copy = [...list];
    const [moved] = copy.splice(fromIndex, 1);
    copy.splice(toIndex, 0, moved);
    setter(copy);
    markDirty();
  };

  const addBlankLink = (
    items: NavLinkItem[],
    setter: React.Dispatch<React.SetStateAction<NavLinkItem[]>>,
    prefix: string
  ) => {
    if (items.length >= MAX_NAV_LINKS) {
      setInlineError(`Maximum of ${MAX_NAV_LINKS} links reached.`);
      return;
    }
    setter((prev) => [
      ...prev,
      {
        id: `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: '',
        url: '',
        openInNewTab: false,
        enabled: true,
      },
    ]);
    markDirty();
  };

  const handleQuickAdd = (value: string) => {
    setQuickAddValue('');
    if (!value) return;
    if (navLinks.length >= MAX_NAV_LINKS) {
      setInlineError(`Maximum of ${MAX_NAV_LINKS} navigation links reached.`);
      return;
    }
    const picked = quickAddOptions.find((o) => o.key === value);
    if (!picked) return;
    setNavLinks((prev) => [
      ...prev,
      {
        id: `nav-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: picked.label,
        url: picked.url,
        openInNewTab: false,
        enabled: true,
      },
    ]);
    markDirty();
  };

  const pushDeletedHistory = (item: NavLinkItem) => {
    if (!item.label.trim() || !isValidNavUrl(item.url)) return;
    setDeletedHistory((prev) => {
      const norm = normalizeNavUrl(item.url);
      const filtered = prev.filter((e) => normalizeNavUrl(e.item.url) !== norm);
      const next = [{ item: { ...item }, deletedAt: Date.now() }, ...filtered].slice(
        0,
        MAX_DELETED_HISTORY
      );
      saveDeletedHistory(next);
      return next;
    });
  };

  const persistMenus = async (
    nextNav: NavLinkItem[],
    nextFooter: NavLinkItem[],
    nextCopyright: string,
    successMessage?: string
  ): Promise<boolean> => {
    if (saveLockRef.current) return false;
    saveLockRef.current = true;
    setSaving(true);
    setInlineError(null);
    setInlineInfo(null);

    try {
      const cleanedNav = cleanNavLinksForSave(nextNav);
      const cleanedFooter = cleanNavLinksForSave(nextFooter);
      const cleanedCopy = nextCopyright.trim();
      const ok = await onSaveMenus(
        {
          navLinks: cleanedNav,
          navManaged: true,
          footerLinks: cleanedFooter,
          footerCopyright: cleanedCopy,
        },
        successMessage ? { successMessage } : undefined
      );
      if (ok) {
        setNavLinks(cleanedNav);
        setFooterLinks(cleanedFooter);
        setFooterCopyright(cleanedCopy);
        setDirty(false);
        setValidationVisible(false);
        baselineRef.current = serializeMenuState(cleanedNav, true, cleanedFooter, cleanedCopy);
      }
      return ok;
    } finally {
      saveLockRef.current = false;
      setSaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || saveLockRef.current) return;

    setValidationVisible(true);
    setInlineError(null);
    setInlineInfo(null);

    if (!navValidation.valid || !footerValidation.valid) {
      const combined = [...navValidation.summary, ...footerValidation.summary];
      const msg = combined[0] || 'Please fix the highlighted navigation links before saving.';
      setInlineError(msg);
      onNotice?.(msg, 'error');
      return;
    }

    const currentSignature = serializeMenuState(navLinks, true, footerLinks, footerCopyright);
    if (currentSignature === baselineRef.current) {
      const msg = 'No navigation or footer changes to save.';
      setInlineInfo(msg);
      onNotice?.(msg, 'success');
      return;
    }

    await persistMenus(navLinks, footerLinks, footerCopyright, 'Navigation & footer menus saved!');
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || deleteBusy) return;
    const { scope, item } = pendingDelete;

    if (scope === 'footer') {
      const prevFooter = footerLinks;
      const nextFooter = footerLinks.filter((x) => x.id !== item.id);
      setFooterLinks(nextFooter);
      setPendingDelete(null);

      // Persist immediately when all menus are currently valid.
      if (validateNavLinks(navLinks).valid && validateNavLinks(nextFooter).valid) {
        setDeleteBusy(true);
        const ok = await persistMenus(
          navLinks,
          nextFooter,
          footerCopyright,
          `Removed "${item.label || 'link'}" from footer.`
        );
        setDeleteBusy(false);
        if (!ok) {
          setFooterLinks(prevFooter);
        }
      } else {
        markDirty();
        setInlineInfo('Link removed from draft. Fix highlighted fields and click Save.');
      }
      return;
    }

    // Header navigation item deletion
    const prevNav = navLinks;
    const nextNav = navLinks.filter((x) => x.id !== item.id);
    const remainingValid = validateNavLinks(nextNav).valid && validateNavLinks(footerLinks).valid;

    if (!remainingValid) {
      setNavLinks(nextNav);
      pushDeletedHistory(item);
      setPendingDelete(null);
      markDirty();
      setValidationVisible(true);
      setInlineInfo(
        `Removed "${item.label || 'link'}" from the draft list. Fix highlighted fields and click Save to publish.`
      );
      return;
    }

    setDeleteBusy(true);
    try {
      const ok = await persistMenus(
        nextNav,
        footerLinks,
        footerCopyright,
        `Removed "${item.label || 'link'}" from the website navigation bar.`
      );
      if (ok) {
        pushDeletedHistory(item);
        setPendingDelete(null);
      } else {
        setNavLinks(prevNav);
      }
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleRestoreDeleted = (entry: DeletedNavEntry) => {
    setInlineError(null);
    setInlineInfo(null);
    if (navLinks.length >= MAX_NAV_LINKS) {
      setInlineError(`Maximum of ${MAX_NAV_LINKS} navigation links reached.`);
      return;
    }
    const normUrl = normalizeNavUrl(entry.item.url);
    const normLabel = entry.item.label.trim().toLowerCase();
    if (navLinks.some((l) => normalizeNavUrl(l.url) === normUrl)) {
      setInlineError(`A link for "${entry.item.url}" is already in the navigation bar.`);
      return;
    }
    if (navLinks.some((l) => l.label.trim().toLowerCase() === normLabel)) {
      setInlineError(`A link named "${entry.item.label}" is already in the navigation bar.`);
      return;
    }

    const restored: NavLinkItem = {
      ...entry.item,
      id: `nav-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      enabled: true,
    };
    setNavLinks((prev) => [...prev, restored]);
    setDeletedHistory((prev) => {
      const next = prev.filter((e) => e.deletedAt !== entry.deletedAt);
      saveDeletedHistory(next);
      return next;
    });
    markDirty();
    setInlineInfo(`Restored "${restored.label}". Click Save Navigation & Footer to publish.`);
  };

  const handleResetToDefaultFlat = () => {
    const defaults = buildDefaultFlatNavLinks(
      { navLinks: [{ id: 'nav-home', label: 'Home', url: '/', openInNewTab: false, enabled: true }] },
      categories,
      pages
    );
    setNavLinks(defaults);
    setResetConfirmOpen(false);
    markDirty();
    setInlineInfo(
      'Loaded default flat navigation from your current categories and pages. Click Save to apply.'
    );
  };

  const renderLinkEditor = (
    scope: 'nav' | 'footer',
    title: string,
    subtitle: string,
    items: NavLinkItem[],
    setter: React.Dispatch<React.SetStateAction<NavLinkItem[]>>,
    prefix: string,
    errorsById: Record<string, string>
  ) => (
    <div className="bg-white rounded-xl p-5 sm:p-6 border border-[#2B2B2B]/10 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-lg font-semibold">
            {title}{' '}
            <span className="font-sans text-xs font-normal text-[#6B6266] tabular-nums">
              ({items.length}/{MAX_NAV_LINKS})
            </span>
          </h3>
          <p className="text-xs text-[#6B6266] mt-0.5">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {scope === 'nav' && quickAddOptions.length > 0 && (
            <select
              aria-label="Quick add existing category or page"
              value={quickAddValue}
              onChange={(e) => handleQuickAdd(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[#2B2B2B]/15 bg-white text-xs text-[#2B2B2B] cursor-pointer max-w-[230px]"
            >
              <option value="">+ Add Category or Page...</option>
              {quickAddOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.group}: {opt.label}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            aria-label={scope === 'nav' ? 'Add custom header link' : 'Add custom footer link'}
            onClick={() => addBlankLink(items, setter, prefix)}
            disabled={items.length >= MAX_NAV_LINKS || saving}
            className="px-3.5 py-2 rounded-xl bg-[#FFF0F5] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#FCE4EC] cursor-pointer disabled:opacity-45"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Custom Link</span>
          </button>
        </div>
      </div>

      {scope === 'nav' && !isNavManaged(settings) && (
        <div className="rounded-lg border border-[#8A9A8B]/30 bg-[#FFF0F5]/55 px-3.5 py-2.5 text-xs text-[#2B2B2B]/85">
          Showing all navigation items currently live on your website (including categories and
          pages set to appear in the menu). Edit, reorder, hide, or delete any item below — changes
          will only affect the navigation bar and will never delete your actual pages, categories,
          or posts.
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#2B2B2B]/15 p-5 text-center space-y-2">
          <p className="text-xs text-[#6B6266]">
            {scope === 'nav'
              ? 'No header navigation items configured. Use "Add Category or Page" or "Add Custom Link" above.'
              : 'No custom footer links configured yet.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item, idx) => {
            const rowError = validationVisible ? errorsById[item.id] : undefined;
            const isDragging = dragState?.scope === scope && dragState.fromIndex === idx;
            const isDragOver =
              dragState?.scope === scope &&
              dragState.overIndex === idx &&
              dragState.fromIndex !== idx;
            const sourceLabel =
              scope === 'nav' ? classifyNavLinkSource(item.url, categories, pages) : null;

            return (
              <div
                key={item.id}
                draggable={!saving}
                onDragStart={() => setDragState({ scope, fromIndex: idx, overIndex: idx })}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragState && dragState.scope === scope && dragState.overIndex !== idx) {
                    setDragState({ ...dragState, overIndex: idx });
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragState && dragState.scope === scope) {
                    reorderList(items, setter, dragState.fromIndex, idx);
                  }
                  setDragState(null);
                }}
                onDragEnd={() => setDragState(null)}
                className={`p-3 rounded-xl border transition-colors ${
                  rowError
                    ? 'bg-rose-50/70 border-rose-300'
                    : isDragOver
                      ? 'bg-[#FCE4EC]/50 border-[#8A9A8B]'
                      : 'bg-[#FFF0F5]/60 border-[#2B2B2B]/10'
                } ${isDragging ? 'opacity-60' : ''}`}
              >
                <div className="grid grid-cols-1 lg:grid-cols-[auto_1fr_1.25fr_auto] gap-2.5 items-center">
                  <div className="hidden lg:flex items-center text-[#6B6266] cursor-grab active:cursor-grabbing" title="Drag to reorder">
                    <GripVertical className="w-4 h-4" aria-hidden="true" />
                  </div>

                  <div className="space-y-1 min-w-0">
                    <input
                      type="text"
                      value={item.label}
                      aria-label={`${scope === 'nav' ? 'Header' : 'Footer'} link ${idx + 1} label`}
                      onChange={(e) => {
                        const next = [...items];
                        next[idx] = { ...next[idx], label: e.target.value };
                        setter(next);
                        markDirty();
                      }}
                      placeholder="Link Label (e.g. Home Decor)"
                      className="w-full px-3 py-2 rounded-lg border border-[#2B2B2B]/15 text-xs bg-white"
                    />
                    {sourceLabel && (
                      <div className="text-[11px] text-[#6B6266] pl-0.5">
                        {sourceLabel}
                        {!item.enabled ? ' · Hidden from navbar' : ''}
                      </div>
                    )}
                  </div>

                  <input
                    type="text"
                    value={item.url}
                    aria-label={`${scope === 'nav' ? 'Header' : 'Footer'} link ${idx + 1} URL`}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...next[idx], url: e.target.value };
                      setter(next);
                      markDirty();
                    }}
                    placeholder="/category/home-decor or https://..."
                    className="w-full px-3 py-2 rounded-lg border border-[#2B2B2B]/15 text-xs bg-white font-mono"
                  />

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <label className="inline-flex items-center gap-1 text-[11px] px-2 py-1.5 bg-white rounded-lg border border-[#2B2B2B]/10 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.enabled}
                        onChange={(e) => {
                          const next = [...items];
                          next[idx] = { ...next[idx], enabled: e.target.checked };
                          setter(next);
                          markDirty();
                        }}
                      />
                      <span>Visible</span>
                    </label>
                    <label className="inline-flex items-center gap-1 text-[11px] px-2 py-1.5 bg-white rounded-lg border border-[#2B2B2B]/10 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.openInNewTab}
                        onChange={(e) => {
                          const next = [...items];
                          next[idx] = { ...next[idx], openInNewTab: e.target.checked };
                          setter(next);
                          markDirty();
                        }}
                      />
                      <span>New Tab</span>
                    </label>
                    <button
                      type="button"
                      disabled={idx === 0 || saving}
                      onClick={() => reorderList(items, setter, idx, idx - 1)}
                      aria-label={`Move ${item.label || `link ${idx + 1}`} up`}
                      className="p-1.5 rounded-lg bg-white border border-[#2B2B2B]/10 cursor-pointer disabled:opacity-35 hover:bg-[#FFF0F5]"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === items.length - 1 || saving}
                      onClick={() => reorderList(items, setter, idx, idx + 1)}
                      aria-label={`Move ${item.label || `link ${idx + 1}`} down`}
                      className="p-1.5 rounded-lg bg-white border border-[#2B2B2B]/10 cursor-pointer disabled:opacity-35 hover:bg-[#FFF0F5]"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setPendingDelete({ scope, item })}
                      aria-label={`Delete ${item.label || `link ${idx + 1}`}`}
                      className="p-1.5 rounded-lg text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 cursor-pointer disabled:opacity-35"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {rowError && (
                  <p className="mt-2 text-[11px] font-medium text-rose-700 flex items-center gap-1 lg:pl-7">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{rowError}</span>
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {scope === 'nav' && deletedHistory.length > 0 && (
        <div className="pt-3 border-t border-[#2B2B2B]/10 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-[#2B2B2B]">
              Recently Deleted Navigation Items
            </h4>
            <button
              type="button"
              onClick={() => {
                setDeletedHistory([]);
                saveDeletedHistory([]);
              }}
              className="text-[11px] text-[#6B6266] hover:text-[#2B2B2B] underline cursor-pointer"
            >
              Clear history
            </button>
          </div>
          <div className="divide-y divide-[#2B2B2B]/8 rounded-lg border border-[#2B2B2B]/10 bg-[#FAF6F8]/60">
            {deletedHistory.map((entry) => (
              <div
                key={`${entry.deletedAt}-${entry.item.id}`}
                className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-medium text-[#2B2B2B]">{entry.item.label}</span>
                  <span className="text-[#6B6266] font-mono text-[11px] ml-2">
                    {entry.item.url}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleRestoreDeleted(entry)}
                  aria-label={`Restore ${entry.item.label}`}
                  className="px-2.5 py-1 rounded-lg bg-white border border-[#2B2B2B]/15 text-[11px] font-medium hover:bg-[#FFF0F5] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Restore</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      <form onSubmit={handleSave} noValidate className="space-y-6">
        <div className="bg-white rounded-xl p-5 border border-[#2B2B2B]/10 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-semibold">
              Navigation &amp; Footer Menu Management
            </h2>
            <p className="text-xs text-[#6B6266] mt-0.5">
              Add, rename, reorder (drag or use arrows), hide, or remove any navigation item. All
              header links display in one clean flat list without nested dropdowns.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => setResetConfirmOpen(true)}
              className="px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-xs font-medium hover:bg-[#FFF0F5] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Sync Defaults</span>
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#8A9A8B] cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving Menus...' : 'Save Navigation & Footer'}</span>
            </button>
          </div>
        </div>

        {inlineError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{inlineError}</span>
          </div>
        )}

        {inlineInfo && !inlineError && (
          <div
            role="status"
            className="rounded-xl border border-[#8A9A8B]/35 bg-white px-4 py-3 text-xs text-[#2B2B2B]"
          >
            {inlineInfo}
          </div>
        )}

        {dirty && !inlineError && (
          <p className="text-xs text-[#6B6266] px-1">
            You have unsaved menu changes. Click <strong>Save Navigation &amp; Footer</strong> to
            update the live website.
          </p>
        )}

        {renderLinkEditor(
          'nav',
          'Header Navigation Links',
          'Flat single-level links shown in the sticky header and mobile menu drawer. Drag rows or use arrows to reorder.',
          navLinks,
          setNavLinks,
          'nav',
          navValidation.errorsById
        )}

        {renderLinkEditor(
          'footer',
          'Footer Quick Links',
          'Curated category or external links shown in the Footer Quick Links column.',
          footerLinks,
          setFooterLinks,
          'foot',
          footerValidation.errorsById
        )}

        <div className="bg-white rounded-xl p-5 sm:p-6 border border-[#2B2B2B]/10 space-y-2">
          <label htmlFor="footer-copyright-input" className="block text-xs font-semibold">
            Footer Copyright Notice
          </label>
          <input
            id="footer-copyright-input"
            type="text"
            value={footerCopyright}
            onChange={(e) => {
              setFooterCopyright(e.target.value);
              markDirty();
            }}
            className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
          />
        </div>
      </form>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={
          pendingDelete?.scope === 'footer'
            ? 'Delete Footer Link?'
            : 'Delete Navigation Item?'
        }
        description={
          pendingDelete
            ? `Remove "${pendingDelete.item.label || 'Untitled link'}" (${
                pendingDelete.item.url || 'no URL'
              }) from the ${
                pendingDelete.scope === 'footer'
                  ? 'footer quick links'
                  : 'website navigation bar'
              }? Only this navigation entry will be removed — the underlying page, category, and blog posts will NOT be deleted.`
            : ''
        }
        confirmLabel="Delete"
        destructive
        busy={deleteBusy}
        onCancel={() => {
          if (!deleteBusy) setPendingDelete(null);
        }}
        onConfirm={handleConfirmDelete}
      />

      <ConfirmDialog
        open={resetConfirmOpen}
        title="Sync Default Flat Navigation?"
        description="Replace the current header link list with Home plus all your current categories and pages marked to show in navigation? Nothing is saved until you click Save Navigation & Footer."
        confirmLabel="Load Defaults"
        destructive={false}
        onCancel={() => setResetConfirmOpen(false)}
        onConfirm={handleResetToDefaultFlat}
      />
    </>
  );
}
