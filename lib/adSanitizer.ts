export interface AdValidationResult {
  valid: boolean;
  mode: 'html' | 'sandboxed';
  sanitizedHtml: string;
  error?: string;
}

const MAX_AD_CODE_LENGTH = 20000;

const BLOCKED_TAGS_REGEX = /<(object|embed|form|meta|base|applet|link)\b/gi;
const EVENT_HANDLER_REGEX = /\son[a-z]+\s*=/i;
const DANGEROUS_SCHEME_REGEX = /\b(href|src|action)\s*=\s*(?:["']\s*)?(javascript:|vbscript:|data:text\/html)/i;
const DANGEROUS_SCRIPT_BODY_REGEX =
  /\b(document\.cookie|localStorage|sessionStorage|window\.top|window\.parent|eval\s*\(|new\s+Function\s*\()/i;

function isSafeAdUrl(raw: string): boolean {
  const val = (raw || '').trim();
  if (!val) return false;
  if (val.startsWith('/') && !val.startsWith('//')) return true;
  if (val.startsWith('//')) return true;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function sanitizeStaticBannerHtml(raw: string): string {
  // Strip comments and enforce clean safe attributes on static banner HTML
  let out = raw.replace(/<!--[\s\S]*?-->/g, '');
  out = out.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  out = out.replace(
    /\s(href|src)\s*=\s*(["'])\s*([^"']*)\2/gi,
    (_m, attr: string, quote: string, val: string) => {
      if (!isSafeAdUrl(val)) return ` ${attr}=${quote}#${quote}`;
      return ` ${attr}=${quote}${val.trim()}${quote}`;
    }
  );
  return out.trim();
}

function countPattern(str: string, regex: RegExp): number {
  const matches = str.match(regex);
  return matches ? matches.length : 0;
}

/**
 * Validates and classifies pasted banner advertisement code.
 * - Rejects empty, malformed, or dangerous payloads with clear admin-facing messages.
 * - Routes static HTML/image banners through strict HTML sanitization ('html' mode).
 * - Routes <script>/<ins>/<iframe> ad network snippets through a sandboxed iframe renderer ('sandboxed' mode)
 *   so ad network scripts execute cleanly in isolation without exposing host cookies or DOM.
 */
export function validateAndProcessAdCode(rawInput: string): AdValidationResult {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      mode: 'html',
      sanitizedHtml: '',
      error: 'Advertisement code cannot be empty.',
    };
  }

  if (trimmed.length > MAX_AD_CODE_LENGTH) {
    return {
      valid: false,
      mode: 'html',
      sanitizedHtml: '',
      error: `Advertisement code exceeds the ${MAX_AD_CODE_LENGTH} character limit.`,
    };
  }

  if (BLOCKED_TAGS_REGEX.test(trimmed)) {
    return {
      valid: false,
      mode: 'html',
      sanitizedHtml: '',
      error: 'Unsupported HTML tags (<object>, <embed>, <form>, <meta>, <base>) are not permitted in ad slots.',
    };
  }

  if (EVENT_HANDLER_REGEX.test(trimmed)) {
    return {
      valid: false,
      mode: 'html',
      sanitizedHtml: '',
      error: 'Inline JavaScript event handlers (e.g. onclick, onerror, onload) are blocked for security.',
    };
  }

  if (DANGEROUS_SCHEME_REGEX.test(trimmed)) {
    return {
      valid: false,
      mode: 'html',
      sanitizedHtml: '',
      error: 'Unsafe URL schemes (javascript:, vbscript:, data:text/html) are not allowed.',
    };
  }

  // Verify basic HTML structure: must contain at least one recognized ad tag
  const hasSupportedTag = /<(a|img|div|span|p|figure|picture|ins|iframe|script)\b/i.test(trimmed);
  if (!hasSupportedTag) {
    return {
      valid: false,
      mode: 'html',
      sanitizedHtml: '',
      error:
        'Invalid or unsupported advertisement code. Paste valid banner HTML (<a>/<img>/<div>), an <iframe>, or a supported ad network <script>/<ins> snippet.',
    };
  }

  // Check balanced <script> and <iframe> tags
  const scriptOpens = countPattern(trimmed, /<script\b/gi);
  const scriptCloses = countPattern(trimmed, /<\/script>/gi);
  if (scriptOpens !== scriptCloses) {
    return {
      valid: false,
      mode: 'sandboxed',
      sanitizedHtml: '',
      error: 'Malformed advertisement snippet: unclosed <script> tag detected.',
    };
  }

  const iframeOpens = countPattern(trimmed, /<iframe\b/gi);
  const iframeCloses = countPattern(trimmed, /<\/iframe>/gi);
  if (iframeOpens !== iframeCloses) {
    return {
      valid: false,
      mode: 'sandboxed',
      sanitizedHtml: '',
      error: 'Malformed advertisement snippet: unclosed <iframe> tag detected.',
    };
  }

  // Validate & normalize external script/iframe src protocols
  let normalizedSnippet = trimmed;
  const srcMatches = Array.from(
    trimmed.matchAll(/<(script|iframe)\b[^>]*\bsrc\s*=\s*(?:["']([^"']*)["']|([^\s>]+))/gi)
  );
  for (const m of srcMatches) {
    const srcVal = (m[2] || m[3] || '').trim();
    if (
      !srcVal ||
      (!srcVal.startsWith('https://') &&
        !srcVal.startsWith('http://') &&
        !srcVal.startsWith('//'))
    ) {
      return {
        valid: false,
        mode: 'sandboxed',
        sanitizedHtml: '',
        error: `External ${m[1].toLowerCase()} URLs must use HTTPS (found "${srcVal || 'empty'}").`,
      };
    }
  }
  normalizedSnippet = normalizedSnippet.replace(
    /(<(?:script|iframe)\b[^>]*\bsrc\s*=\s*["']?)http:\/\//gi,
    '$1https://'
  );

  const hasScriptOrIframe = scriptOpens > 0 || iframeOpens > 0 || /<ins\b/i.test(normalizedSnippet);
  if (hasScriptOrIframe) {
    if (DANGEROUS_SCRIPT_BODY_REGEX.test(normalizedSnippet)) {
      return {
        valid: false,
        mode: 'sandboxed',
        sanitizedHtml: '',
        error:
          'Script rejected: access to cookies, localStorage, parent/top frames, or dynamic eval/Function is prohibited.',
      };
    }
    return {
      valid: true,
      mode: 'sandboxed',
      sanitizedHtml: normalizedSnippet,
    };
  }

  const sanitized = sanitizeStaticBannerHtml(trimmed);
  if (!sanitized) {
    return {
      valid: false,
      mode: 'html',
      sanitizedHtml: '',
      error: 'Advertisement code produced empty output after sanitization.',
    };
  }

  return {
    valid: true,
    mode: 'html',
    sanitizedHtml: sanitized,
  };
}
