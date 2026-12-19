export interface TableProductItem {
  id: string;
  url: string;
  title: string;
  note?: string;
  price?: string;
  ctaLabel: string;
  imageUrl?: string;
  storeLabel: string;
  isAmazon: boolean;
}

const GENERIC_LINK_LABELS = new Set([
  'view',
  'explore',
  'shop',
  'shop now',
  'link',
  'buy',
  'buy now',
  'view product',
  'view on amazon',
  'check price',
  'check on amazon',
  'see price',
  'click here',
  'here',
  'amazon',
  'get it',
  'get it here',
  'learn more',
  'see more',
  'find it here',
  'affiliate link',
  'product link',
]);

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  trade: '™',
  reg: '®',
  copy: '©',
};

function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&([a-zA-Z]+);/g, (full, name: string) => {
      const replacement = NAMED_ENTITIES[name.toLowerCase()];
      return replacement !== undefined ? replacement : full;
    });
}

function stripTagsToText(html: string): string {
  const withoutScripts = html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, ' ');
  const stripped = withoutScripts.replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(stripped).replace(/\s+/g, ' ').trim();
}

function extractAttr(tagHtml: string, attrName: string): string {
  const regex = new RegExp(
    `\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + '`' + `]+))`,
    'i'
  );
  const match = regex.exec(tagHtml);
  if (!match) return '';
  const raw = match[1] ?? match[2] ?? match[3] ?? '';
  return decodeHtmlEntities(raw).trim();
}

function parseHttpUrl(raw: string): URL | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function parseSafeImageUrl(raw: string): string | undefined {
  const trimmed = (raw || '').trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  const parsed = parseHttpUrl(trimmed);
  return parsed ? parsed.toString() : undefined;
}

function normalizeDedupKey(parsed: URL): string {
  const cleanPath = parsed.pathname.replace(/\/+$/, '') || '';
  return `${parsed.origin.toLowerCase()}${cleanPath}${parsed.search}`;
}

function getStoreInfo(parsed: URL): { storeLabel: string; isAmazon: boolean } {
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const isAmazon =
    host === 'link.amazon' ||
    host === 'amzn.to' ||
    host === 'amzn.com' ||
    host === 'a.co' ||
    /(^|\.)amazon\.[a-z.]+$/i.test(host);

  if (isAmazon) {
    return { storeLabel: 'Amazon', isAmazon: true };
  }
  return { storeLabel: host || 'Link', isAmazon: false };
}

function extractImageFromHtml(html: string): string | undefined {
  const imgRegex = /<img\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = imgRegex.exec(html)) !== null) {
    const imgTag = match[0];
    const originalSrc = parseSafeImageUrl(extractAttr(imgTag, 'data-original-src'));
    if (originalSrc) return originalSrc;
    const src = parseSafeImageUrl(extractAttr(imgTag, 'src'));
    if (src) return src;
  }
  return undefined;
}

function isLikelyGenericLabel(text: string): boolean {
  const cleaned = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return true;
  if (GENERIC_LINK_LABELS.has(cleaned)) return true;
  if (/^https?:\/\//i.test(text.trim())) return true;
  return false;
}

function formatCtaLabel(linkText: string): string {
  const clean = linkText.replace(/\s+/g, ' ').trim();
  if (!clean || /^https?:\/\//i.test(clean) || clean.length > 18) {
    return 'View Product';
  }
  return clean;
}

const PRICE_PREFIX = '(?:from\\s+|approx\\.?\\s+|around\\s+|starting\\s+at\\s+|~\\s*)?';
const PRICE_AMOUNT =
  '(?:(?:US|CA|AU)?\\$|£|€|¥|₹)\\s*\\d{1,3}(?:,\\d{3})*(?:\\.\\d{1,2})?' +
  '|(?:USD|EUR|GBP|CAD|AUD|PKR|INR|AED|SAR|Rs\\.?)\\s*\\d{1,3}(?:,\\d{3})*(?:\\.\\d{1,2})?';
const PURE_PRICE_REGEX = new RegExp(
  `^${PRICE_PREFIX}(?:${PRICE_AMOUNT})(?:\\s*[-–—to]{1,3}\\s*(?:${PRICE_AMOUNT}))?$`,
  'i'
);

function extractPriceFromCells(cells: string[]): { price?: string; remainingCells: string[] } {
  let price: string | undefined;
  const remainingCells: string[] = [];

  for (const rawCell of cells) {
    const cleaned = rawCell.replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;

    if (!price && cleaned.length <= 32 && PURE_PRICE_REGEX.test(cleaned)) {
      price = cleaned;
      continue;
    }
    remainingCells.push(cleaned);
  }

  return { price, remainingCells };
}

interface ParsedCell {
  rawHtml: string;
  text: string;
  hasLink: boolean;
  isHeader: boolean;
}

interface ParsedAnchor {
  href: string;
  text: string;
  rawInner: string;
}

function extractAnchors(cellHtml: string): ParsedAnchor[] {
  const anchors: ParsedAnchor[] = [];
  const anchorRegex = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRegex.exec(cellHtml)) !== null) {
    const attrs = match[1] || '';
    const inner = match[2] || '';
    const href = extractAttr(attrs, 'href');
    if (!href) continue;
    anchors.push({
      href,
      text: stripTagsToText(inner),
      rawInner: inner,
    });
  }
  return anchors;
}

/**
 * Extracts unique product/external links defined inside HTML `<table>` elements.
 * Supports 2-column, 3+ column, `<p>`-wrapped cells, heavy nested `<span>` wrappers,
 * optional row `<img>` thumbnails, and preserves affiliate query parameters.
 */
export function extractTableProducts(html: string): TableProductItem[] {
  if (!html || !/<table\b/i.test(html)) {
    return [];
  }

  const products: TableProductItem[] = [];
  const seenKeys = new Set<string>();

  const tableRegex = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let tableMatch: RegExpExecArray | null;

  while ((tableMatch = tableRegex.exec(html)) !== null) {
    const tableInner = tableMatch[1] || '';
    const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let rowMatch: RegExpExecArray | null;

    while ((rowMatch = rowRegex.exec(tableInner)) !== null) {
      const rowInner = rowMatch[1] || '';
      const cellRegex = /<(td|th)\b[^>]*>([\s\S]*?)<\/\1>/gi;
      const cells: ParsedCell[] = [];
      let cellMatch: RegExpExecArray | null;

      while ((cellMatch = cellRegex.exec(rowInner)) !== null) {
        const tag = (cellMatch[1] || '').toLowerCase();
        const rawHtml = cellMatch[2] || '';
        const text = stripTagsToText(rawHtml);
        const hasLink = /<a\b[^>]*\bhref\s*=/i.test(rawHtml);
        cells.push({
          rawHtml,
          text,
          hasLink,
          isHeader: tag === 'th',
        });
      }

      if (cells.length === 0) continue;

      const allHeaders = cells.every((c) => c.isHeader);
      if (allHeaders && !cells.some((c) => c.hasLink)) continue;

      const nonLinkTextCells = cells
        .filter((c) => !c.hasLink && c.text.length > 0 && !c.isHeader)
        .map((c) => c.text);

      const fallbackHeaderTextCells =
        nonLinkTextCells.length === 0
          ? cells.filter((c) => !c.hasLink && c.text.length > 0).map((c) => c.text)
          : nonLinkTextCells;

      const rowImageUrl = extractImageFromHtml(rowInner);

      const { price: rowPrice, remainingCells: textCellsWithoutPrice } = extractPriceFromCells(
        fallbackHeaderTextCells
      );

      for (const cell of cells) {
        if (!cell.hasLink) continue;
        const anchors = extractAnchors(cell.rawHtml);

        for (const anchor of anchors) {
          const parsedUrl = parseHttpUrl(anchor.href);
          if (!parsedUrl) continue;

          const dedupKey = normalizeDedupKey(parsedUrl);
          if (seenKeys.has(dedupKey)) continue;
          seenKeys.add(dedupKey);

          const { storeLabel, isAmazon } = getStoreInfo(parsedUrl);
          const anchorText = anchor.text.trim();
          const hasUsefulAnchorText = anchorText.length > 0 && !isLikelyGenericLabel(anchorText);

          let title = textCellsWithoutPrice[0] || '';
          let note: string | undefined;

          if (textCellsWithoutPrice.length >= 2) {
            const second = textCellsWithoutPrice[1];
            if (second && second !== title) {
              note = second;
            }
          }

          // If multiple links live in the same row, prefer specific anchor text for each link
          if (anchors.length > 1 && hasUsefulAnchorText) {
            title = anchorText;
            note = undefined;
          } else if (!title) {
            title = hasUsefulAnchorText ? anchorText : storeLabel;
          }

          // Also check if the link cell itself carries meaningful label text different from title
          const anchorImageUrl = extractImageFromHtml(anchor.rawInner);
          const imageUrl = anchorImageUrl || rowImageUrl;

          products.push({
            id: `tbl-prod-${products.length + 1}`,
            url: anchor.href,
            title,
            note,
            price: rowPrice,
            ctaLabel: formatCtaLabel(anchorText),
            imageUrl,
            storeLabel,
            isAmazon,
          });
        }
      }
    }
  }

  return products;
}
