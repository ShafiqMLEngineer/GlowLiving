// Shared schema bounds & validators synced verbatim with firebase-blueprint.json & firestore.rules

export const VALID_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;
export const VALID_SLUG_REGEX = /^[a-z0-9-]+$/;
export const VALID_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const SCHEMA_LIMITS = {
  idMax: 128,
  titleMax: 240,
  categoryNameMax: 80,
  slugMax: 180,
  excerptMax: 1000,
  contentMax: 200000,
  urlMax: 2000,
  emailMax: 120,
  nameMax: 80,
  subjectMax: 140,
  messageMax: 2000,
  commentAuthorMax: 60,
  commentBodyMax: 1000,
  tagsMaxCount: 20,
  tagMaxLen: 40,
} as const;

export const CORE_PAGE_SLUGS = new Set([
  'about',
  'contact',
  'privacy-policy',
  'disclaimer',
]);

export function slugifyText(input: string): string {
  return (
    input
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || `item-${Date.now()}`
  );
}

export function isValidFirestoreId(id: string): boolean {
  return (
    typeof id === 'string' &&
    id.length >= 1 &&
    id.length <= SCHEMA_LIMITS.idMax &&
    VALID_ID_REGEX.test(id)
  );
}

export function emailToSubscriberDocId(email: string): string {
  const clean = email.trim().toLowerCase().slice(0, SCHEMA_LIMITS.emailMax);
  const encoded = clean
    .replace(/@/g, '_at_')
    .replace(/\./g, '_dot_')
    .replace(/[^a-zA-Z0-9_\-]/g, '_');
  return `sub_${encoded}`.slice(0, SCHEMA_LIMITS.idMax);
}

export function normalizeTagList(input: unknown): string[] {
  const arr = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(',')
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    const clean = String(item || '')
      .trim()
      .slice(0, SCHEMA_LIMITS.tagMaxLen);
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      out.push(clean);
      if (out.length >= SCHEMA_LIMITS.tagsMaxCount) break;
    }
  }
  return out;
}

export function validateContactPayload(input: {
  name?: string;
  email?: string;
  subject?: string;
  message?: string;
}): { ok: true; data: { name: string; email: string; subject: string; message: string } } | { ok: false; error: string } {
  const name = (input.name || '').trim().slice(0, SCHEMA_LIMITS.nameMax);
  const email = (input.email || '').trim().slice(0, SCHEMA_LIMITS.emailMax);
  const subject = (input.subject || 'General Inquiry').trim().slice(0, SCHEMA_LIMITS.subjectMax);
  const message = (input.message || '').trim().slice(0, SCHEMA_LIMITS.messageMax);

  if (!name || !VALID_EMAIL_REGEX.test(email) || !message) {
    return { ok: false, error: 'Please provide your name, a valid email address, and your message.' };
  }
  return { ok: true, data: { name, email, subject, message } };
}

export function validateNewsletterEmail(rawEmail: string): { ok: true; email: string; docId: string } | { ok: false; error: string } {
  const email = (rawEmail || '').trim().toLowerCase().slice(0, SCHEMA_LIMITS.emailMax);
  if (!email || !VALID_EMAIL_REGEX.test(email)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  return { ok: true, email, docId: emailToSubscriberDocId(email) };
}

export function validatePostPayload(input: {
  id?: string;
  title?: string;
  slug?: string;
  content?: string;
  status?: string;
}): { ok: true; id: string; slug: string; title: string; status: 'published' | 'draft' } | { ok: false; error: string } {
  const title = (input.title || '').trim().slice(0, SCHEMA_LIMITS.titleMax);
  if (!title) {
    return { ok: false, error: 'Post title is required.' };
  }
  const content = (input.content || '').trim();
  const plain = content.replace(/<[^>]*>/g, '').trim();
  if (!content || (!plain && !/<img\b/i.test(content))) {
    return { ok: false, error: 'Post content cannot be empty.' };
  }
  if (content.length > SCHEMA_LIMITS.contentMax) {
    return { ok: false, error: 'Post content exceeds maximum length.' };
  }
  const slug = slugifyText(input.slug || title).slice(0, SCHEMA_LIMITS.slugMax);
  if (!VALID_SLUG_REGEX.test(slug)) {
    return { ok: false, error: 'Post slug must contain only lowercase letters, numbers, and hyphens.' };
  }
  const id = (input.id || `post-${Date.now()}`).trim();
  if (!isValidFirestoreId(id)) {
    return { ok: false, error: 'Invalid post ID.' };
  }
  const status = input.status === 'draft' ? 'draft' : 'published';
  return { ok: true, id, slug, title, status };
}
