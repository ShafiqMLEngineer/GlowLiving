'use client';

import React, { useCallback, useState } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ImageOff,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { auth } from '@/lib/firebase';
import {
  getDisplayTitleForAffiliateProduct,
  MAX_AFFILIATE_PRODUCTS,
  mergeAffiliateUrlsIntoList,
  parseAffiliateLinkLines,
  parseSafeProductImageUrl,
  reorderAffiliateProducts,
} from '@/lib/affiliateProducts';
import type { AmazonProductLookupResult } from '@/lib/amazonPaapi';
import type { AffiliateProductItem } from '@/types/blog';

interface AffiliateLinksEditorProps {
  products: AffiliateProductItem[];
  onChange: (next: AffiliateProductItem[]) => void;
}

interface LookupNoticeState {
  tone: 'info' | 'warning' | 'success';
  message: string;
}

function PreviewCardMedia({
  imageUrl,
  alt,
}: {
  imageUrl?: string;
  alt: string;
}) {
  const [broken, setBroken] = useState(false);

  React.useEffect(() => {
    setBroken(false);
  }, [imageUrl]);

  if (imageUrl && !broken) {
    return (
      <img
        src={imageUrl}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className="w-full h-full object-contain p-1.5"
      />
    );
  }

  return (
    <div className="flex flex-col items-center justify-center gap-0.5 px-1.5 pt-2.5 text-center text-[#6B6266]">
      <ImageOff className="w-4 h-4 opacity-55" strokeWidth={1.6} aria-hidden="true" />
      <span className="text-[9px] leading-tight">
        {broken ? 'Load failed' : 'No image'}
      </span>
    </div>
  );
}

export default function AffiliateLinksEditor({
  products,
  onChange,
}: AffiliateLinksEditorProps) {
  const [linksInput, setLinksInput] = useState('');
  const [fetching, setFetching] = useState(false);
  const [notice, setNotice] = useState<LookupNoticeState | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [errorById, setErrorById] = useState<Record<string, string>>({});

  const fetchMetadataForUrls = useCallback(
    async (urls: string[], baseProducts: AffiliateProductItem[]) => {
      if (urls.length === 0) return;
      setFetching(true);
      setNotice(null);

      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        };
        const currentUser = auth.currentUser;
        if (currentUser) {
          try {
            const idToken = await currentUser.getIdToken();
            if (idToken) headers.Authorization = `Bearer ${idToken}`;
          } catch {
            // Fall back to HttpOnly session cookie when available
          }
        }

        const res = await fetch('/api/admin/amazon-product', {
          method: 'POST',
          headers,
          body: JSON.stringify({ urls: urls.slice(0, 20) }),
        });

        if (!res.ok) {
          const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
          setNotice({
            tone: 'warning',
            message:
              errBody?.error ||
              'Could not retrieve Amazon product details automatically. Enter the product title and original Amazon image URL below.',
          });
          const nextExpanded: Record<string, boolean> = {};
          for (const p of baseProducts) {
            if (urls.includes(p.url)) nextExpanded[p.id] = true;
          }
          setExpandedIds((prev) => ({ ...prev, ...nextExpanded }));
          return;
        }

        const data = (await res.json()) as {
          apiConfigured?: boolean;
          results?: AmazonProductLookupResult[];
        };

        const resultByUrl = new Map<string, AmazonProductLookupResult>();
        for (const row of data.results || []) {
          resultByUrl.set(row.url, row);
        }

        let fetchedCount = 0;
        let manualCount = 0;
        const nextErrors: Record<string, string> = {};
        const nextExpanded: Record<string, boolean> = {};

        const updatedProducts = baseProducts.map((item) => {
          const match = resultByUrl.get(item.url);
          if (!match) return item;

          const next: AffiliateProductItem = { ...item };
          if (match.asin) next.asin = match.asin;
          if (match.marketplace) next.marketplace = match.marketplace;

          if (match.status === 'fetched') {
            if (match.title) next.title = match.title;
            if (match.imageUrl) next.imageUrl = match.imageUrl;
            fetchedCount += 1;
          } else {
            manualCount += 1;
            if (match.message) {
              nextErrors[item.id] = match.message;
            }
            if (!next.title || !next.imageUrl) {
              nextExpanded[item.id] = true;
            }
          }
          return next;
        });

        onChange(updatedProducts);
        setErrorById((prev) => {
          const merged = { ...prev };
          for (const url of urls) {
            const target = updatedProducts.find((p) => p.url === url);
            if (target && !nextErrors[target.id]) {
              delete merged[target.id];
            }
          }
          return { ...merged, ...nextErrors };
        });
        if (Object.keys(nextExpanded).length > 0) {
          setExpandedIds((prev) => ({ ...prev, ...nextExpanded }));
        }

        if (manualCount > 0 && !data.apiConfigured) {
          setNotice({
            tone: 'warning',
            message:
              'Amazon Product Advertising API credentials are not configured on the server yet. Links were added below — enter each product title and original Amazon image URL manually, or configure PA-API on the server.',
          });
        } else if (manualCount > 0 && fetchedCount > 0) {
          setNotice({
            tone: 'warning',
            message: `Retrieved ${fetchedCount} product(s). ${manualCount} item(s) need a manual title or original Amazon image URL.`,
          });
        } else if (manualCount > 0) {
          setNotice({
            tone: 'warning',
            message:
              'Product details could not be retrieved automatically for these link(s). Enter the product title and original Amazon image URL manually below.',
          });
        } else if (fetchedCount > 0) {
          setNotice({
            tone: 'success',
            message: `Retrieved official product info for ${fetchedCount} item(s).`,
          });
        }
      } catch {
        setNotice({
          tone: 'warning',
          message:
            'Network issue while contacting the Amazon product lookup API. Your links are saved — enter the title and original Amazon image URL manually below.',
        });
      } finally {
        setFetching(false);
      }
    },
    [onChange]
  );

  const commitLinksText = useCallback(
    async (rawText: string) => {
      const parsedUrls = parseAffiliateLinkLines(rawText);
      if (parsedUrls.length === 0) {
        setNotice({
          tone: 'warning',
          message: 'Paste at least one valid http:// or https:// Amazon affiliate URL (one per line).',
        });
        return;
      }

      const { items: merged, addedUrls } = mergeAffiliateUrlsIntoList(products, parsedUrls);
      if (addedUrls.length === 0) {
        setNotice({
          tone: 'info',
          message:
            products.length >= MAX_AFFILIATE_PRODUCTS
              ? `Maximum of ${MAX_AFFILIATE_PRODUCTS} affiliate links per blog post reached.`
              : 'All pasted links are already in your product list below.',
        });
        setLinksInput('');
        return;
      }

      onChange(merged);
      setLinksInput('');
      await fetchMetadataForUrls(addedUrls, merged);
    },
    [products, onChange, fetchMetadataForUrls]
  );

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (!pasted || !/https?:\/\//i.test(pasted)) return;

    const current = e.currentTarget.value;
    const combined = current.trim() ? `${current}\n${pasted}` : pasted;
    const urls = parseAffiliateLinkLines(combined);
    if (urls.length > 0) {
      e.preventDefault();
      void commitLinksText(combined);
    }
  };

  const handleUpdateField = (
    id: string,
    field: 'title' | 'imageUrl',
    value: string
  ) => {
    const next = products.map((item) => {
      if (item.id !== id) return item;
      if (field === 'title') {
        const clean = value.slice(0, 240);
        if (!clean.trim()) {
          const { title: _omit, ...rest } = item;
          return rest;
        }
        return { ...item, title: clean };
      }
      const trimmed = value.trim();
      if (!trimmed) {
        const { imageUrl: _omit, ...rest } = item;
        return rest;
      }
      return { ...item, imageUrl: trimmed.slice(0, 2000) };
    });
    onChange(next);
  };

  const handleRemove = (id: string) => {
    onChange(products.filter((item) => item.id !== id));
    setExpandedIds((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setErrorById((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    onChange(reorderAffiliateProducts(products, index, index + delta));
  };

  const handleRefreshAll = () => {
    if (products.length === 0 || fetching) return;
    void fetchMetadataForUrls(
      products.map((p) => p.url),
      products
    );
  };

  return (
    <section
      data-testid="affiliate-links-editor"
      className="rounded-xl border border-[#2B2B2B]/12 bg-[#FFF0F5]/45 p-4 space-y-3 min-w-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-sans text-sm font-semibold text-[#2B2B2B]">
            Amazon Affiliate Product Links
          </h3>
          <p className="text-[11px] text-[#6B6266] mt-0.5">
            Paste one Amazon affiliate URL per line. Product links save directly with this blog post
            — no separate product database is created.
          </p>
        </div>
        <span className="text-[11px] font-medium text-[#5E6E5F] bg-white border border-[#2B2B2B]/10 rounded-md px-2 py-0.5 shrink-0">
          {products.length} / {MAX_AFFILIATE_PRODUCTS} links
        </span>
      </div>

      <textarea
        rows={4}
        value={linksInput}
        onChange={(e) => setLinksInput(e.target.value)}
        onPaste={handlePaste}
        placeholder={
          'https://www.amazon.com/dp/B0EXAMPLE1?tag=yourtag-20\nhttps://www.amazon.com/dp/B0EXAMPLE2?tag=yourtag-20\nhttps://amzn.to/3example'
        }
        aria-label="Amazon Affiliate Product Links"
        data-testid="affiliate-links-textarea"
        className="w-full px-3.5 py-2.5 rounded-xl border border-[#2B2B2B]/15 bg-white text-xs sm:text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#8A9A8B]/50 resize-y"
      />

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void commitLinksText(linksInput)}
          disabled={fetching || !linksInput.trim()}
          data-testid="affiliate-add-links-btn"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2B2B2B] hover:bg-[#5E6E5F] disabled:opacity-45 text-white text-xs font-medium cursor-pointer disabled:cursor-not-allowed transition-colors"
        >
          {fetching ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Plus className="w-3.5 h-3.5" />
          )}
          <span>{fetching ? 'Fetching info...' : 'Add & Fetch Links'}</span>
        </button>

        {products.length > 0 && (
          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={fetching}
            data-testid="affiliate-refresh-btn"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2B2B2B]/15 bg-white hover:bg-[#FFF0F5] disabled:opacity-45 text-[#2B2B2B] text-xs font-medium cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${fetching ? 'animate-spin' : ''}`} />
            <span>Retry Amazon API</span>
          </button>
        )}
      </div>

      {notice && (
        <div
          role="status"
          data-testid="affiliate-lookup-notice"
          className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] leading-relaxed ${
            notice.tone === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : notice.tone === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-white border-[#2B2B2B]/10 text-[#4A4346]'
          }`}
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{notice.message}</span>
        </div>
      )}

      {products.length > 0 && (
        <div className="pt-2 space-y-2">
          <div className="text-xs font-medium text-[#2B2B2B]">
            Live Product Preview ({products.length})
          </div>

          <div
            data-testid="affiliate-editor-preview-grid"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5"
          >
            {products.map((product, index) => {
              const displayTitle = getDisplayTitleForAffiliateProduct(product);
              const isExpanded = Boolean(expandedIds[product.id]);
              const imageInvalid =
                Boolean(product.imageUrl) && !parseSafeProductImageUrl(product.imageUrl);
              const itemError = errorById[product.id];

              return (
                <div
                  key={product.id}
                  data-testid="affiliate-editor-card"
                  className="rounded-xl border border-[#2B2B2B]/12 bg-white p-2.5 flex flex-col gap-2 min-w-0 shadow-[0_2px_6px_rgba(43,43,43,0.03)]"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="relative w-16 h-16 rounded-lg border border-[#2B2B2B]/10 bg-white overflow-hidden shrink-0 flex items-center justify-center">
                      <PreviewCardMedia
                        imageUrl={imageInvalid ? undefined : product.imageUrl}
                        alt={displayTitle}
                      />
                      <span className="absolute top-0.5 left-0.5 rounded bg-[#2B2B2B]/80 text-white text-[9px] font-semibold px-1 leading-tight">
                        {index + 1}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div
                        className="text-xs font-medium text-[#2B2B2B] line-clamp-2 leading-snug"
                        title={displayTitle}
                      >
                        {displayTitle}
                      </div>
                      <a
                        href={product.url}
                        target="_blank"
                        rel="noopener noreferrer nofollow sponsored"
                        className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-[#5E6E5F] hover:underline max-w-full"
                      >
                        <span className="truncate">
                          {product.asin ? `ASIN: ${product.asin}` : product.url}
                        </span>
                        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                      </a>

                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleMove(index, -1)}
                          disabled={index === 0}
                          title="Move earlier"
                          aria-label={`Move product ${index + 1} earlier`}
                          data-testid="affiliate-move-prev"
                          className="p-1 rounded border border-[#2B2B2B]/15 hover:bg-[#FFF0F5] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <ChevronLeft className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMove(index, 1)}
                          disabled={index === products.length - 1}
                          title="Move later"
                          aria-label={`Move product ${index + 1} later`}
                          data-testid="affiliate-move-next"
                          className="p-1 rounded border border-[#2B2B2B]/15 hover:bg-[#FFF0F5] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <ChevronRight className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedIds((prev) => ({
                              ...prev,
                              [product.id]: !prev[product.id],
                            }))
                          }
                          title="Edit title and original Amazon image URL"
                          aria-label={`Edit product ${index + 1}`}
                          data-testid="affiliate-edit-toggle"
                          className={`p-1 rounded border cursor-pointer ${
                            isExpanded
                              ? 'border-[#5E6E5F] bg-[#5E6E5F] text-white'
                              : 'border-[#2B2B2B]/15 hover:bg-[#FFF0F5] text-[#2B2B2B]'
                          }`}
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemove(product.id)}
                          title="Remove link"
                          aria-label={`Remove product ${index + 1}`}
                          data-testid="affiliate-remove-btn"
                          className="p-1 rounded border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer ml-auto"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="pt-2 border-t border-[#2B2B2B]/10 space-y-1.5">
                      {itemError && (
                        <p className="text-[10px] text-amber-800 leading-snug">{itemError}</p>
                      )}
                      <div>
                        <label className="block text-[10px] font-medium text-[#4A4346] mb-0.5">
                          Product Title
                        </label>
                        <input
                          type="text"
                          value={product.title || ''}
                          onChange={(e) => handleUpdateField(product.id, 'title', e.target.value)}
                          placeholder="Paste exact Amazon product title"
                          data-testid="affiliate-manual-title"
                          className="w-full px-2 py-1 rounded-md border border-[#2B2B2B]/15 text-[11px] focus:outline-none focus:ring-1 focus:ring-[#8A9A8B]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-[#4A4346] mb-0.5">
                          Original Amazon Image URL
                        </label>
                        <input
                          type="url"
                          value={product.imageUrl || ''}
                          onChange={(e) =>
                            handleUpdateField(product.id, 'imageUrl', e.target.value)
                          }
                          placeholder="https://m.media-amazon.com/images/I/..."
                          data-testid="affiliate-manual-image"
                          className={`w-full px-2 py-1 rounded-md border text-[11px] focus:outline-none focus:ring-1 focus:ring-[#8A9A8B] ${
                            imageInvalid ? 'border-rose-400 bg-rose-50/40' : 'border-[#2B2B2B]/15'
                          }`}
                        />
                        {imageInvalid && (
                          <p className="text-[10px] text-rose-700 mt-0.5">
                            Enter a valid https:// image URL.
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
