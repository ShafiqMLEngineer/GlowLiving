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

const ALLOWED_INLINE_STYLE_PROPS = new Set([
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'color',
  'background-color',
  'background',
  'text-align',
  'text-decoration',
  'line-height',
  'letter-spacing',
  'width',
  'max-width',
  'min-width',
  'height',
  'min-height',
  'aspect-ratio',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'display',
  'border',
  'border-collapse',
  'border-spacing',
  'border-color',
  'border-width',
  'border-style',
  'border-radius',
  'vertical-align',
]);

const ALLOWED_DISPLAY_VALUES = new Set(['block', 'inline', 'inline-block', 'table', 'flex']);

const SAFE_COLOR_VALUE_REGEX =
  /^(transparent|inherit|currentcolor|#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}%?\s*(?:,\s*\d{1,3}%?\s*){2}(?:,\s*(?:0|1|0?\.\d+)\s*)?\)|rgba?\(\s*\d{1,3}%?\s+\d{1,3}%?\s+\d{1,3}%?(?:\s*\/\s*(?:0|1|0?\.\d+|\d{1,3}%))?\s*\)|hsla?\([^()]+\)|[a-z]{3,20})$/i;

function getConfiguredInternalHosts(): Set<string> {
  const hosts = new Set(KNOWN_INTERNAL_HOSTS);
  const candidates = [process.env.NEXT_PUBLIC_SITE_URL, process.env.APP_URL];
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
 * Ensures external links in HTML content open in a new tab with
 * target="_blank" and rel="noopener noreferrer", while preserving internal links
 * and respecting explicit `data-same-tab="true"` links created in the editor.
 */
export function enforceExternalLinks(html: string, internalHostOverride?: string): string {
  if (!html) return '';
  return html.replace(/<a\b([^>]*)>/gi, (fullMatch, attrs: string) => {
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    if (!hrefMatch) return fullMatch;

    const href = (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '').trim();
    if (!isExternalHref(href, internalHostOverride)) {
      return fullMatch;
    }

    if (/\bdata-same-tab\s*=\s*(?:"true"|'true'|true(?=\s|$))/i.test(attrs)) {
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
  const lower = val.toLowerCase();
  if (lower.startsWith('mailto:') || lower.startsWith('tel:')) return true;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Sanitizes an inline CSS `style` attribute against a strict allowlist of
 * editorial formatting properties while blocking CSS injection vectors.
 */
export function sanitizeInlineStyle(rawStyle: string): string {
  if (!rawStyle) return '';
  const decoded = rawStyle
    .replace(/&quot;/gi, "'")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\/\*[\s\S]*?\*\//g, '');

  const declarations = decoded.split(';');
  const safeParts: string[] = [];

  for (const decl of declarations) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx <= 0) continue;

    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!prop || !val) continue;
    if (!ALLOWED_INLINE_STYLE_PROPS.has(prop)) continue;

    // Strip dangerous patterns, CSS escapes, and angle brackets/quotes that break attribute context
    const lowerVal = val.toLowerCase();
    if (
      /url\s*\(/i.test(val) ||
      /expression\s*\(/i.test(val) ||
      /javascript\s*:/i.test(lowerVal) ||
      /vbscript\s*:/i.test(lowerVal) ||
      /data\s*:/i.test(lowerVal) ||
      /@import/i.test(lowerVal) ||
      /behavior\s*:/i.test(lowerVal) ||
      /-moz-binding/i.test(lowerVal) ||
      /[\\<>`"{}]/.test(val)
    ) {
      continue;
    }

    if (prop === 'display' && !ALLOWED_DISPLAY_VALUES.has(lowerVal)) {
      continue;
    }

    if (
      (prop === 'background' || prop === 'background-color' || prop === 'color') &&
      !SAFE_COLOR_VALUE_REGEX.test(val)
    ) {
      continue;
    }

    safeParts.push(`${prop}: ${val}`);
  }

  return safeParts.join('; ');
}

function sanitizeTagAttributes(tagName: string, rawAttrs: string): string {
  if (!rawAttrs) return '';
  let attrs = rawAttrs;

  // Remove inline event handlers (on*)
  attrs = attrs.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Remove editor-only transient attributes
  attrs = attrs.replace(
    /\s(?:contenteditable|data-editor-selected|srcdoc|formaction)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    ''
  );
  attrs = attrs.replace(/\scontenteditable(?=\s|\/|$)/gi, '');

  // Validate URL-bearing attributes (href, src, data-original-src, poster)
  attrs = attrs.replace(
    /\s(href|src|data-original-src|poster)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (_m, attrName: string, dq?: string, sq?: string, uq?: string) => {
      const value = (dq ?? sq ?? uq ?? '').trim();
      const lowerAttr = attrName.toLowerCase();
      // Protocol-relative URLs allowed for external links (normalized by browser)
      if (lowerAttr === 'href' && value.startsWith('//')) {
        return ` ${lowerAttr}="${value.replace(/"/g, '&quot;')}"`;
      }
      if (!isSafeUrl(value)) {
        if (lowerAttr === 'href') return ' href="#"';
        return '';
      }
      // Disallow mailto/tel in image src
      if ((lowerAttr === 'src' || lowerAttr === 'data-original-src') && /^(mailto:|tel:)/i.test(value)) {
        return '';
      }
      return ` ${lowerAttr}="${value.replace(/"/g, '&quot;')}"`;
    }
  );

  // Sanitize inline style attribute
  attrs = attrs.replace(
    /\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
    (_m, dq?: string, sq?: string) => {
      const cleaned = sanitizeInlineStyle(dq ?? sq ?? '');
      return cleaned ? ` style="${cleaned}"` : '';
    }
  );

  // Normalize data-align attribute strictly to left|center|right
  attrs = attrs.replace(
    /\sdata-align\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (_m, dq?: string, sq?: string, uq?: string) => {
      const val = (dq ?? sq ?? uq ?? '').trim().toLowerCase();
      if (val === 'left' || val === 'center' || val === 'right') {
        return ` data-align="${val}"`;
      }
      return '';
    }
  );

  // Drop empty class attributes if present
  if (tagName === 'img') {
    attrs = attrs.replace(/\sclass\s*=\s*(?:""|'')/gi, '');
  }

  return attrs;
}

const STRIP_WITH_CONTENT_TAGS = [
  'script',
  'style',
  'iframe',
  'object',
  'applet',
  'svg',
  'math',
  'noscript',
  'template',
  'textarea',
  'select',
];

const STRIP_SELF_OR_OPEN_TAGS = ['embed', 'link', 'meta', 'base', 'form', 'input', 'button', 'param', 'source'];

/**
 * Strips executable scripts, unsafe tags, event-handler attributes, disallowed CSS,
 * and unsafe URLs from editorial HTML content while keeping safe rich-text formatting,
 * tables, figures/captions, and resized images intact.
 */
export function sanitizeEditorialHtml(html: string): string {
  if (!html) return '';
  let cleaned = html;

  for (const tag of STRIP_WITH_CONTENT_TAGS) {
    const paired = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi');
    const stray = new RegExp(`<\\/?${tag}\\b[^>]*>`, 'gi');
    cleaned = cleaned.replace(paired, '').replace(stray, '');
  }

  for (const tag of STRIP_SELF_OR_OPEN_TAGS) {
    const stray = new RegExp(`<\\/?${tag}\\b[^>]*>`, 'gi');
    cleaned = cleaned.replace(stray, '');
  }

  // Strip HTML comments (prevents conditional comment/obfuscation payloads)
  cleaned = cleaned.replace(/<!--[\s\S]*?-->/g, '');

  // Sanitize attributes on remaining opening tags
  cleaned = cleaned.replace(/<([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g, (_m, tagName: string, rawAttrs: string) => {
    const isSelfClosing = /\/\s*$/.test(rawAttrs);
    const body = isSelfClosing ? rawAttrs.replace(/\/\s*$/, '') : rawAttrs;
    const safeAttrs = sanitizeTagAttributes(tagName.toLowerCase(), body);
    return isSelfClosing ? `<${tagName}${safeAttrs} />` : `<${tagName}${safeAttrs}>`;
  });

  return enforceExternalLinks(cleaned);
}

/**
 * Injects deterministic anchor IDs into <h2> elements and extracts
 * a Table of Contents list, matching Glow Living Decor's Auto TOC behavior.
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

/**
 * Returns TOC headings and anchor-linked HTML only when explicitly enabled.
 * When OFF (default), returns sanitized HTML without generating a TOC or adding toc-* IDs to H2s.
 */
export function resolveArticleToc(
  rawHtml: string,
  tocEnabled?: boolean
): {
  html: string;
  headings: TocHeading[];
} {
  if (tocEnabled === true) {
    const { html, headings } = buildArticleToc(rawHtml);
    return { html, headings };
  }
  return {
    html: sanitizeEditorialHtml(rawHtml),
    headings: [],
  };
}

interface TopLevelBoundaries {
  paragraphEnds: number[];
  blockEnds: number[];
}

function scanTopLevelBoundaries(html: string): TopLevelBoundaries {
  const paragraphEnds: number[] = [];
  const blockEnds: number[] = [];
  const containerTags = new Set(['blockquote', 'ul', 'ol', 'table', 'figure', 'div', 'pre']);
  const blockCloseTags = new Set([
    'p',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'ul',
    'ol',
    'blockquote',
    'figure',
    'div',
    'table',
    'pre',
  ]);
  let depth = 0;

  const tagRegex = /<\/?([a-zA-Z0-9]+)\b[^>]*>/g;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(html)) !== null) {
    const rawTag = match[0];
    const tagName = match[1].toLowerCase();
    const isClosing = rawTag.startsWith('</');
    const isSelfClosing = rawTag.endsWith('/>') || tagName === 'hr' || tagName === 'br' || tagName === 'img';
    const endIdx = match.index + rawTag.length;

    if (depth === 0 && tagName === 'hr') {
      blockEnds.push(endIdx);
      continue;
    }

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
