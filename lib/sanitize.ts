export interface TocHeading {
  id: string;
  text: string;
}

export interface ContentSegment {
  html: string;
  afterParagraph?: number;
  isMiddleMarker?: boolean;
}

const KNOWN_INTERNAL_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  'glowlivingdecor.com',
  'www.glowlivingdecor.com',
]);

function getConfiguredInternalHosts(): Set<string> {
  const hosts = new Set(KNOWN_INTERNAL_HOSTS);
  const candidates = [
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.APP_URL,
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const parsed = new URL(candidate);
      if (parsed.hostname) {
        hosts.add(parsed.hostname.toLowerCase());
      }
    } catch {
      // Ignore invalid env URL
    }
  }
  return hosts;
}

export function isExternalHref(rawHref: string, internalHostOverride?: string): boolean {
  const href = (rawHref || '').trim();
  if (!href) return false;
  if (href.startsWith('#')) return false;
  if (href.startsWith('/') && !href.startsWith('//')) return false;

  const lower = href.toLowerCase();
  if (
    lower.startsWith('mailto:') ||
    lower.startsWith('tel:') ||
    lower.startsWith('sms:') ||
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:')
  ) {
    return false;
  }

  if (!lower.startsWith('http://') && !lower.startsWith('https://') && !lower.startsWith('//')) {
    return false;
  }

  try {
    const normalized = lower.startsWith('//') ? `https:${href}` : href;
    const parsed = new URL(normalized);
    const host = parsed.hostname.toLowerCase();
    const internalHosts = getConfiguredInternalHosts();
    if (internalHostOverride) {
      internalHosts.add(internalHostOverride.toLowerCase());
    }
    return !internalHosts.has(host);
  } catch {
    return false;
  }
}

function mergeRelTokens(existingRel: string): string {
  const tokens = existingRel
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const seen = new Set(tokens.map((t) => t.toLowerCase()));
  if (!seen.has('noopener')) tokens.push('noopener');
  if (!seen.has('noreferrer')) tokens.push('noreferrer');
  return tokens.join(' ');
}

/**
 * Ensures all external links in HTML content open in a new tab with
 * target="_blank" and rel="noopener noreferrer", while preserving internal links.
 */
export function enforceExternalLinks(html: string, internalHostOverride?: string): string {
  if (!html) return '';
  return html.replace(/<a\b([^>]*)>/gi, (fullMatch, attrs: string) => {
    const hrefMatch = attrs.match(
      /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i
    );
    if (!hrefMatch) return fullMatch;

    const href = (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '').trim();
    if (!isExternalHref(href, internalHostOverride)) {
      return fullMatch;
    }

    let nextAttrs = attrs;

    if (/\btarget\s*=/i.test(nextAttrs)) {
      nextAttrs = nextAttrs.replace(
        /\btarget\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i,
        'target="_blank"'
      );
    } else {
      nextAttrs = `${nextAttrs} target="_blank"`;
    }

    const relMatch = nextAttrs.match(/\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    if (relMatch) {
      const mergedRel = mergeRelTokens(relMatch[1] ?? relMatch[2] ?? relMatch[3] ?? '');
      nextAttrs = nextAttrs.replace(
        /\brel\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i,
        `rel="${mergedRel}"`
      );
    } else {
      nextAttrs = `${nextAttrs} rel="noopener noreferrer"`;
    }

    return `<a${nextAttrs}>`;
  });
}

export function isSafeUrl(raw: string): boolean {
  const val = (raw || '').trim();
  if (!val) return false;
  if (val.startsWith('/') && !val.startsWith('//')) return true;
  if (val.startsWith('#')) return true;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Strips executable scripts, event-handler attributes, and unsafe URLs
 * from editorial HTML content while keeping clean prose tags intact and
 * ensuring external links open safely in a new tab.
 */
export function sanitizeEditorialHtml(html: string): string {
  if (!html) return '';
  const cleaned = html
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?>[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[\s\S]*?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(href|src)\s*=\s*(["'])\s*(javascript:|data:|vbscript:)[\s\S]*?\2/gi, ' $1="#"');

  return enforceExternalLinks(cleaned);
}

/**
 * Injects deterministic anchor IDs into <h2> elements and extracts
 * a Table of Contents list, matching Bloom & Blush's Auto TOC behavior.
 */
export function buildArticleToc(rawHtml: string): {
  html: string;
  headings: TocHeading[];
  firstSectionHtml: string;
  remainingHtml: string;
} {
  const safe = sanitizeEditorialHtml(rawHtml);
  const headings: TocHeading[] = [];
  let idx = 0;

  const html = safe.replace(/<h2([^>]*)>([\s\S]*?)<\/h2>/gi, (_match, attrs: string, inner: string) => {
    idx += 1;
    const id = `toc-${idx}`;
    const plainText = inner
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&mdash;/gi, '—')
      .replace(/&ndash;/gi, '–')
      .replace(/\s+/g, ' ')
      .trim();
    if (plainText) {
      headings.push({ id, text: plainText });
    }
    const cleanAttrs = (attrs || '').replace(/\sid\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
    return `<h2 id="${id}"${cleanAttrs}>${inner}</h2>`;
  });

  // Split before the second <h2> when available, or near the midpoint paragraph/block
  const secondH2Index = html.indexOf('<h2 id="toc-2"');
  if (secondH2Index > 0) {
    return {
      html,
      headings,
      firstSectionHtml: html.slice(0, secondH2Index),
      remainingHtml: html.slice(secondH2Index),
    };
  }

  return {
    html,
    headings,
    firstSectionHtml: html,
    remainingHtml: '',
  };
}

interface TopLevelBoundaries {
  paragraphEnds: number[];
  blockEnds: number[];
}

function scanTopLevelBoundaries(html: string): TopLevelBoundaries {
  const paragraphEnds: number[] = [];
  const blockEnds: number[] = [];
  const containerTags = new Set(['blockquote', 'ul', 'ol', 'table', 'figure', 'div']);
  const blockCloseTags = new Set(['p', 'h2', 'h3', 'h4', 'ul', 'ol', 'blockquote', 'figure', 'div']);
  let depth = 0;

  const tagRegex = /<\/?([a-zA-Z0-9]+)\b[^>]*>/g;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(html)) !== null) {
    const rawTag = match[0];
    const tagName = match[1].toLowerCase();
    const isClosing = rawTag.startsWith('</');
    const isSelfClosing = rawTag.endsWith('/>');
    const endIdx = match.index + rawTag.length;

    if (!isClosing && !isSelfClosing && containerTags.has(tagName)) {
      depth += 1;
      continue;
    }

    if (isClosing && containerTags.has(tagName)) {
      depth = Math.max(0, depth - 1);
      if (depth === 0 && blockCloseTags.has(tagName)) {
        blockEnds.push(endIdx);
      }
      continue;
    }

    if (isClosing && depth === 0) {
      if (tagName === 'p') {
        paragraphEnds.push(endIdx);
      }
      if (blockCloseTags.has(tagName)) {
        blockEnds.push(endIdx);
      }
    }
  }

  return { paragraphEnds, blockEnds };
}

/**
 * Splits sanitized HTML into ordered prose chunks with deterministic split markers
 * for middle-of-content ads (`middle-content` / `in-article`) and specific
 * between-paragraph ad slots (`between-paragraphs`).
 */
export function splitEditorialHtmlForAds(
  html: string,
  options: {
    hasMiddleAd: boolean;
    paragraphIndices: number[];
  }
): ContentSegment[] {
  const source = html || '';
  if (!source.trim()) {
    return [{ html: source }];
  }

  const { paragraphEnds, blockEnds } = scanTopLevelBoundaries(source);

  // Determine exact middle split offset
  let middleIndex = -1;
  if (options.hasMiddleAd) {
    const secondH2 = source.indexOf('<h2 id="toc-2"');
    if (secondH2 > 0) {
      middleIndex = secondH2;
    } else if (paragraphEnds.length >= 2) {
      const midParaIdx = Math.max(0, Math.floor(paragraphEnds.length / 2) - 1);
      middleIndex = paragraphEnds[midParaIdx];
    } else if (blockEnds.length >= 2) {
      const midBlockIdx = Math.max(0, Math.floor(blockEnds.length / 2) - 1);
      middleIndex = blockEnds[midBlockIdx];
    } else {
      middleIndex = source.length;
    }
  }

  // Map requested paragraph indices to safe offsets (clamping if article is shorter)
  const splitMarkers = new Map<number, { afterParagraphs: number[]; isMiddle: boolean }>();

  const ensureMarker = (offset: number) => {
    let entry = splitMarkers.get(offset);
    if (!entry) {
      entry = { afterParagraphs: [], isMiddle: false };
      splitMarkers.set(offset, entry);
    }
    return entry;
  };

  if (middleIndex >= 0) {
    ensureMarker(middleIndex).isMiddle = true;
  }

  const uniqueParaIndices = Array.from(
    new Set(
      options.paragraphIndices
        .map((n) => Math.max(1, Math.round(n)))
        .filter((n) => Number.isFinite(n))
    )
  ).sort((a, b) => a - b);

  for (const paraNum of uniqueParaIndices) {
    let offset = source.length;
    if (paragraphEnds.length > 0) {
      const clampedIdx = Math.min(paraNum, paragraphEnds.length) - 1;
      offset = paragraphEnds[clampedIdx];
    } else if (blockEnds.length > 0) {
      const clampedIdx = Math.min(paraNum, blockEnds.length) - 1;
      offset = blockEnds[clampedIdx];
    }
    ensureMarker(offset).afterParagraphs.push(paraNum);
  }

  if (splitMarkers.size === 0) {
    return [{ html: source }];
  }

  const sortedOffsets = Array.from(splitMarkers.keys()).sort((a, b) => a - b);
  const segments: ContentSegment[] = [];
  let cursor = 0;

  for (const offset of sortedOffsets) {
    const marker = splitMarkers.get(offset)!;
    const chunk = source.slice(cursor, offset);

    // Emit one segment per requested paragraph marker when multiple share the same clamped offset,
    // keeping middle marker attached cleanly.
    if (marker.afterParagraphs.length === 0) {
      segments.push({
        html: chunk,
        isMiddleMarker: marker.isMiddle,
      });
    } else {
      marker.afterParagraphs.forEach((pNum, idx) => {
        segments.push({
          html: idx === 0 ? chunk : '',
          afterParagraph: pNum,
          isMiddleMarker: idx === 0 ? marker.isMiddle : false,
        });
      });
    }
    cursor = offset;
  }

  const tail = source.slice(cursor);
  if (tail) {
    segments.push({ html: tail });
  }

  return segments;
}
