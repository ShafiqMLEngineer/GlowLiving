export interface FontFamilyOption {
  label: string;
  value: string;
}

export const FONT_FAMILY_OPTIONS: FontFamilyOption[] = [
  { label: 'Default', value: '' },
  { label: 'Poppins', value: "'Poppins', system-ui, sans-serif" },
  { label: 'Playfair Display', value: "'Playfair Display', Georgia, serif" },
  { label: 'Arial', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Georgia', value: 'Georgia, Cambria, serif' },
  { label: 'Times New Roman', value: "'Times New Roman', Times, serif" },
  { label: 'Verdana', value: 'Verdana, Geneva, sans-serif' },
  { label: 'Tahoma', value: 'Tahoma, Geneva, sans-serif' },
  { label: 'Trebuchet MS', value: "'Trebuchet MS', Helvetica, sans-serif" },
  { label: 'Courier New', value: "'Courier New', Courier, monospace" },
  { label: 'System UI', value: 'system-ui, -apple-system, sans-serif' },
];

export const FONT_SIZE_PRESETS: number[] = [12, 14, 16, 18, 20, 24, 28, 32, 36, 48];

export const TEXT_COLOR_PRESETS: string[] = [
  '#2B2B2B',
  '#000000',
  '#5A5255',
  '#6B6266',
  '#8A9A8B',
  '#5E6E5F',
  '#C26D8A',
  '#9E3A5E',
  '#B45309',
  '#1D4ED8',
  '#047857',
  '#7C3AED',
  '#DC2626',
  '#FFFFFF',
];

export const HIGHLIGHT_COLOR_PRESETS: string[] = [
  '#FFF3B0',
  '#FCE4EC',
  '#E6F4EA',
  '#E0F2FE',
  '#FEF3C7',
  '#F3E8FF',
  '#FFE4E6',
  '#F3F4F6',
  '#D1FAE5',
  '#FFEDD5',
];

export const SPECIAL_CHARACTERS: { char: string; label: string }[] = [
  { char: '—', label: 'Em dash' },
  { char: '–', label: 'En dash' },
  { char: '…', label: 'Ellipsis' },
  { char: '©', label: 'Copyright' },
  { char: '®', label: 'Registered' },
  { char: '™', label: 'Trademark' },
  { char: '°', label: 'Degree' },
  { char: '•', label: 'Bullet' },
  { char: '·', label: 'Middle dot' },
  { char: '✓', label: 'Check mark' },
  { char: '★', label: 'Star' },
  { char: '♥', label: 'Heart' },
  { char: '→', label: 'Right arrow' },
  { char: '←', label: 'Left arrow' },
  { char: '×', label: 'Multiply' },
  { char: '÷', label: 'Divide' },
  { char: '±', label: 'Plus-minus' },
  { char: '€', label: 'Euro' },
  { char: '£', label: 'Pound' },
  { char: '¥', label: 'Yen' },
  { char: '“', label: 'Left double quote' },
  { char: '”', label: 'Right double quote' },
  { char: '‘', label: 'Left single quote' },
  { char: '’', label: 'Right single quote' },
  { char: '§', label: 'Section' },
  { char: '¶', label: 'Pilcrow' },
  { char: '½', label: 'One half' },
  { char: '¼', label: 'One quarter' },
];

export type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';
export type ImageAlignment = 'left' | 'center' | 'right';
export type BlockStyleTag = 'p' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'blockquote' | 'pre';

export const MIN_FONT_SIZE_PX = 8;
export const MAX_FONT_SIZE_PX = 96;
export const MIN_IMAGE_DIM_PX = 60;
export const MAX_IMAGE_DIM_PX = 1600;

export function isValidHexColor(raw: string): boolean {
  const trimmed = (raw || '').trim();
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed);
}

export function normalizeHexColor(raw: string): string | null {
  let trimmed = (raw || '').trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith('#')) {
    trimmed = `#${trimmed}`;
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed.match(/^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/)!;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  return null;
}

export function clampFontSizePx(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(num)) return 16;
  return Math.max(MIN_FONT_SIZE_PX, Math.min(MAX_FONT_SIZE_PX, Math.round(num)));
}

export function clampImageDimension(raw: unknown, fallback = 400): number {
  const num = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.max(MIN_IMAGE_DIM_PX, Math.min(MAX_IMAGE_DIM_PX, Math.round(num)));
}

export function computeResizedDimensions(params: {
  startW: number;
  startH: number;
  dx: number;
  dy: number;
  corner: ResizeCorner;
  lockAspect: boolean;
  maxW?: number;
  minW?: number;
  minH?: number;
}): { width: number; height: number } {
  const safeStartW = Math.max(1, params.startW);
  const safeStartH = Math.max(1, params.startH);
  const minW = Math.max(MIN_IMAGE_DIM_PX, params.minW ?? MIN_IMAGE_DIM_PX);
  const minH = Math.max(MIN_IMAGE_DIM_PX, params.minH ?? MIN_IMAGE_DIM_PX);
  const maxW = Math.max(minW, Math.min(MAX_IMAGE_DIM_PX, params.maxW ?? MAX_IMAGE_DIM_PX));
  const aspect = safeStartW / safeStartH;

  const signX = params.corner === 'ne' || params.corner === 'se' ? 1 : -1;
  const signY = params.corner === 'sw' || params.corner === 'se' ? 1 : -1;

  const rawW = safeStartW + params.dx * signX;
  const rawH = safeStartH + params.dy * signY;

  if (!params.lockAspect) {
    return {
      width: Math.max(minW, Math.min(maxW, Math.round(rawW))),
      height: Math.max(minH, Math.min(MAX_IMAGE_DIM_PX, Math.round(rawH))),
    };
  }

  // Pick the axis with the larger relative pointer movement so dragging either direction feels natural
  const relDx = Math.abs(params.dx) / safeStartW;
  const relDy = Math.abs(params.dy) / safeStartH;
  let targetW = relDx >= relDy ? rawW : rawH * aspect;

  // Enforce width & height bounds while preserving exact aspect ratio
  const minWForMinH = minH * aspect;
  const maxWForMaxH = MAX_IMAGE_DIM_PX * aspect;
  const effectiveMinW = Math.min(maxW, Math.max(minW, minWForMinH));
  const effectiveMaxW = Math.max(effectiveMinW, Math.min(maxW, maxWForMaxH));

  targetW = Math.max(effectiveMinW, Math.min(effectiveMaxW, targetW));
  const width = Math.round(targetW);
  const height = Math.max(minH, Math.round(width / aspect));

  return { width, height };
}

export function decodeBasicHtmlEntities(text: string): string {
  return (text || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&hellip;/gi, '…');
}

export function countWordsAndChars(html: string): { words: number; chars: number } {
  if (!html) return { words: 0, chars: 0 };
  const stripped = html
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(?:br|hr)\s*\/?>/gi, ' ')
    .replace(/<\/(?:p|div|li|h[1-6]|blockquote|pre|tr|td|th|figcaption|figure)>/gi, ' ')
    .replace(/<[^>]+>/g, '');

  const decoded = decodeBasicHtmlEntities(stripped)
    .replace(/\u200B/g, '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!decoded) return { words: 0, chars: 0 };
  const words = decoded.split(' ').filter(Boolean).length;
  return { words, chars: decoded.length };
}

export function escapeHtmlText(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function escapeHtmlAttr(text: string): string {
  return escapeHtmlText(text).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function buildResponsiveImageStyle(params: {
  width: number;
  height: number;
  align?: ImageAlignment;
  insideFigure?: boolean;
}): string {
  const w = clampImageDimension(params.width);
  const h = clampImageDimension(params.height);
  if (params.insideFigure) {
    return `width: 100%; max-width: 100%; height: auto; aspect-ratio: ${w} / ${h}; display: block;`;
  }
  const align = params.align || 'center';
  const margin =
    align === 'left'
      ? 'margin-left: 0; margin-right: auto;'
      : align === 'right'
        ? 'margin-left: auto; margin-right: 0;'
        : 'margin-left: auto; margin-right: auto;';
  return `width: ${w}px; max-width: 100%; height: auto; aspect-ratio: ${w} / ${h}; display: block; ${margin}`;
}

export function buildFigureStyle(width: number, align: ImageAlignment): string {
  const w = clampImageDimension(width);
  const margin =
    align === 'left'
      ? 'margin-left: 0; margin-right: auto; text-align: left;'
      : align === 'right'
        ? 'margin-left: auto; margin-right: 0; text-align: right;'
        : 'margin-left: auto; margin-right: auto; text-align: center;';
  return `width: ${w}px; max-width: 100%; ${margin}`;
}

export type TextAlignmentValue = 'left' | 'center' | 'right' | 'justify';
export type AlignmentPreviewMode = 'desktop' | 'mobile';

export const TEXT_ALIGNMENT_OPTIONS: readonly TextAlignmentValue[] = [
  'left',
  'center',
  'right',
  'justify',
] as const;

export interface ResponsiveTextAlignment {
  desktop?: TextAlignmentValue;
  mobile?: TextAlignmentValue;
  includeHeadings?: boolean;
  overrideInline?: boolean;
}

export function normalizeTextAlignment(raw: unknown): TextAlignmentValue | undefined {
  if (typeof raw !== 'string') return undefined;
  const normalized = raw.trim().toLowerCase();
  if (
    normalized === 'left' ||
    normalized === 'center' ||
    normalized === 'right' ||
    normalized === 'justify'
  ) {
    return normalized;
  }
  return undefined;
}

export function hasCustomResponsiveAlignment(config?: ResponsiveTextAlignment | null): boolean {
  if (!config) return false;
  return Boolean(
    normalizeTextAlignment(config.desktop) ||
      normalizeTextAlignment(config.mobile) ||
      config.includeHeadings === false ||
      config.overrideInline === true
  );
}

export function getResponsiveAlignmentAttrs(
  config?: ResponsiveTextAlignment | null,
  previewMode?: AlignmentPreviewMode
): Record<string, string> {
  const desktop = normalizeTextAlignment(config?.desktop);
  const mobile = normalizeTextAlignment(config?.mobile);
  const attrs: Record<string, string> = {};

  if (desktop) {
    attrs['data-align-desktop'] = desktop;
  }
  if (mobile) {
    attrs['data-align-mobile'] = mobile;
  }
  if ((desktop || mobile) && config?.includeHeadings === false) {
    attrs['data-align-headings'] = 'false';
  }
  if ((desktop || mobile) && config?.overrideInline === true) {
    attrs['data-align-override'] = 'true';
  }
  if (previewMode === 'desktop' || previewMode === 'mobile') {
    attrs['data-align-preview'] = previewMode;
  }

  return attrs;
}

export function countInlineTextAlignments(html: string): number {
  if (!html) return 0;
  const matches = html.match(
    /<(?:p|h[1-6]|div|blockquote|ul|ol|li|dt|dd)\b[^>]*\bstyle\s*=\s*(?:"[^"]*text-align\s*:[^"]*"|'[^']*text-align\s*:[^']*')/gi
  );
  return matches ? matches.length : 0;
}

export function reconcileEditorHtmlSync(params: {
  value: string;
  lastEmitted: string;
  pendingEmits: readonly string[];
  domHtml: string;
  exitedSourceMode: boolean;
}): { shouldWriteDom: boolean; nextPendingEmits: string[] } {
  const { value, lastEmitted, pendingEmits, domHtml, exitedSourceMode } = params;
  if (exitedSourceMode) {
    return { shouldWriteDom: true, nextPendingEmits: [] };
  }
  if (value === lastEmitted) {
    return { shouldWriteDom: false, nextPendingEmits: [] };
  }
  const pendingIdx = pendingEmits.lastIndexOf(value);
  if (pendingIdx !== -1) {
    return {
      shouldWriteDom: false,
      nextPendingEmits: pendingEmits.slice(pendingIdx + 1),
    };
  }
  if (domHtml === value) {
    return { shouldWriteDom: false, nextPendingEmits: [] };
  }
  return { shouldWriteDom: true, nextPendingEmits: [] };
}

export function shouldIgnoreBlurSelection(params: {
  prevValid: boolean;
  prevCollapsed: boolean;
  prevAtRootStart: boolean;
  nextCollapsed: boolean;
  nextAtRootStart: boolean;
}): boolean {
  if (!params.prevValid) return false;
  if (!params.prevCollapsed && params.nextCollapsed) return true;
  if (params.nextAtRootStart && !params.prevAtRootStart) return true;
  return false;
}

export function areEditorFormatsEqual<T extends object>(a: T, b: T): boolean {
  if (a === b) return true;
  const keysA = Object.keys(a) as (keyof T)[];
  const keysB = Object.keys(b) as (keyof T)[];
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

export type AllLinksColorValue = 'reset' | 'inherit' | string;

export interface LinkColorQuickOption {
  label: string;
  value: AllLinksColorValue;
  swatch?: string;
  description: string;
}

export const LINK_COLOR_QUICK_OPTIONS: readonly LinkColorQuickOption[] = [
  { label: 'Blue', value: '#1D4ED8', swatch: '#1D4ED8', description: 'Apply blue to all links' },
  { label: 'Green', value: '#15803D', swatch: '#15803D', description: 'Apply green to all links' },
  { label: 'Black', value: '#000000', swatch: '#000000', description: 'Apply black to all links' },
  {
    label: 'Same',
    value: 'inherit',
    description: 'Match surrounding text color on all links',
  },
] as const;

export const LINK_COLOR_PRESETS: string[] = [
  '#1D4ED8',
  '#2563EB',
  '#0284C7',
  '#0F766E',
  '#15803D',
  '#5E6E5F',
  '#000000',
  '#2B2B2B',
  '#475569',
  '#9E3A5E',
  '#C26D8A',
  '#7C3AED',
  '#B45309',
  '#DC2626',
];

export function countLinksInHtml(html: string): number {
  if (!html) return 0;
  const matches = html.match(/<a\b[^>]*>/gi);
  return matches ? matches.length : 0;
}

export function normalizeAllLinksColor(raw: AllLinksColorValue): {
  mode: 'reset' | 'inherit' | 'hex';
  cssColor: string | null;
} {
  if (raw === 'reset' || raw === 'default') {
    return { mode: 'reset', cssColor: null };
  }
  if (raw === 'inherit' || raw === 'same') {
    return { mode: 'inherit', cssColor: 'inherit' };
  }
  const hex = normalizeHexColor(raw);
  if (!hex) {
    return { mode: 'reset', cssColor: null };
  }
  return { mode: 'hex', cssColor: hex };
}

function updateStyleColorDeclaration(rawStyle: string, cssColor: string | null): string {
  const parts: string[] = [];
  for (const decl of (rawStyle || '').split(';')) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!prop || !val || prop === 'color') continue;
    parts.push(`${decl.slice(0, colonIdx).trim()}: ${val}`);
  }
  if (cssColor) {
    parts.push(`color: ${cssColor}`);
  }
  return parts.join('; ');
}

function applyColorToTagAttrs(rawAttrs: string, cssColor: string | null): string {
  const styleRegex = /\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
  const match = rawAttrs.match(styleRegex);
  if (match) {
    const existing = match[1] ?? match[2] ?? '';
    const updated = updateStyleColorDeclaration(existing, cssColor);
    return rawAttrs.replace(styleRegex, updated ? ` style="${updated}"` : '');
  }
  if (!cssColor) return rawAttrs;
  return `${rawAttrs} style="color: ${cssColor}"`;
}

function stripInnerLinkColors(innerHtml: string): string {
  if (!innerHtml) return '';
  let cleaned = innerHtml.replace(/<font\b([^>]*)>/gi, (_full, attrs: string) => {
    const withoutColor = attrs.replace(/\scolor\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    return `<font${withoutColor}>`;
  });
  cleaned = cleaned.replace(/<([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g, (full, tag: string, attrs: string) => {
    if (!/\sstyle\s*=/i.test(attrs)) return full;
    const isSelfClosing = /\/\s*$/.test(attrs);
    const body = isSelfClosing ? attrs.replace(/\/\s*$/, '') : attrs;
    const nextAttrs = applyColorToTagAttrs(body, null);
    return isSelfClosing ? `<${tag}${nextAttrs} />` : `<${tag}${nextAttrs}>`;
  });
  return cleaned;
}

/**
 * Applies a uniform color (hex, 'inherit' for same-as-text, or 'reset' for theme default)
 * to every <a> element inside an HTML string, clearing nested inline colors inside links
 * so pasted Google Docs / Word spans never override the selected link color.
 */
export function applyLinkColorToHtml(
  html: string,
  color: AllLinksColorValue
): { html: string; updatedCount: number } {
  if (!html) return { html: '', updatedCount: 0 };
  const normalized = normalizeAllLinksColor(color);
  let updatedCount = 0;

  const nextHtml = html.replace(
    /<a\b([^>]*)>([\s\S]*?)<\/a>/gi,
    (_match, attrs: string, inner: string) => {
      updatedCount += 1;
      const nextAttrs = applyColorToTagAttrs(attrs, normalized.cssColor);
      const nextInner = stripInnerLinkColors(inner);
      return `<a${nextAttrs}>${nextInner}</a>`;
    }
  );

  return { html: nextHtml, updatedCount };
}
