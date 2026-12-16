export interface TocHeading {
  id: string;
  text: string;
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
 * from editorial HTML content while keeping clean prose tags intact.
 */
export function sanitizeEditorialHtml(html: string): string {
  if (!html) return '';
  return html
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?>[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[\s\S]*?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(href|src)\s*=\s*(["'])\s*(javascript:|data:|vbscript:)[\s\S]*?\2/gi, ' $1="#"');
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

  // Split after the first paragraph or before the second <h2> so we can cleanly insert the in-article AdSlot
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
