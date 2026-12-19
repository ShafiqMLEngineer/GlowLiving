import { normalizeAffiliateProducts } from '@/lib/affiliateProducts';
import { normalizeTextAlignment } from '@/lib/editorUtils';
import { isValidFirestoreId, normalizeTagList } from '@/lib/validation';
import type {
  AffiliateProductItem,
  DraftSaveStatus,
  PostDraft,
  PostItem,
  PostStatus,
  TextAlignment,
} from '@/types/blog';

export const AUTOSAVE_DEBOUNCE_MS = 1500;
export const AUTOSAVE_PERIODIC_MS = 20000;
export const LOCAL_BACKUP_DEBOUNCE_MS = 150;
export const RETRY_DELAYS_MS = [2000, 4000, 8000, 15000, 30000] as const;
export const PERMISSION_DENIED_COOLDOWN_MS = 15000;

export type SessionVerificationVerdict = 'valid' | 'expired' | 'transient';

export const LOCAL_DRAFT_PREFIX = 'glow_post_draft_v2_';
export const LEGACY_LOCAL_DRAFT_PREFIX = 'glow_draft_post_';
export const ACTIVE_EDITOR_SESSION_KEY = 'glow_active_post_editor_v1';

const MAX_STALE_CONFLICT_RETRIES = 3;

export type StorageLike = Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem' | 'length' | 'key'
>;

export interface PostDraftSnapshot {
  title: string;
  slug: string;
  postStatus: PostStatus;
  category: string;
  categorySlug: string;
  tags: string[];
  tagsInput: string;
  excerpt: string;
  content: string;
  imageUrl: string;
  author: string;
  publishedAt: string;
  readTime: string;
  featuredInSlider: boolean;
  trending: boolean;
  seoTitle: string;
  seoDescription: string;
  adsEnabled: boolean;
  textAlignDesktop?: TextAlignment;
  textAlignMobile?: TextAlignment;
  textAlignHeadings?: boolean;
  textAlignOverride?: boolean;
  tocEnabled?: boolean;
  affiliateProducts?: AffiliateProductItem[];
  basePostUpdatedAt?: string;
}

export interface LocalPostDraftRecord {
  draftId: string;
  blogId: string | null;
  version: number;
  clientUpdatedAt: number;
  lastSyncedVersion: number;
  lastSyncedAt: number | null;
  fingerprint: string;
  snapshot: PostDraftSnapshot;
}

export interface ActiveEditorSessionPointer {
  draftId: string;
  blogId: string | null;
  updatedAt: number;
}

export interface DraftSaveState {
  status: DraftSaveStatus;
  version: number;
  lastSyncedVersion: number;
  lastSavedAt: number | null;
  lastLocalSavedAt: number | null;
  hasPendingChanges: boolean;
  retryAttempt: number;
  errorMessage: string | null;
}

export type RemoteDraftSaveResult =
  | { status: 'saved'; version: number; savedAt: number }
  | { status: 'stale'; remoteVersion: number };

export type DraftFlushReason =
  | 'debounce'
  | 'periodic'
  | 'blur'
  | 'tab-switch'
  | 'visibility'
  | 'pagehide'
  | 'unload'
  | 'online'
  | 'retry'
  | 'manual-retry'
  | 'resume-auth'
  | 'coalesced'
  | 'stale-retry'
  | 'switch-post'
  | 'logout';

export type DraftRecoveryResolution =
  | { kind: 'none' }
  | {
      kind: 'database';
      snapshot: PostDraftSnapshot;
      version: number;
      savedAt: number;
      fingerprint: string;
    }
  | {
      kind: 'local_only';
      snapshot: PostDraftSnapshot;
      version: number;
      savedAt: number;
      fingerprint: string;
    }
  | {
      kind: 'local_newer_conflict';
      localSnapshot: PostDraftSnapshot;
      localVersion: number;
      localSavedAt: number;
      remoteSnapshot: PostDraftSnapshot;
      remoteVersion: number;
      remoteSavedAt: number;
    };

export function createInitialDraftSaveState(
  overrides?: Partial<DraftSaveState>
): DraftSaveState {
  return {
    status: 'idle',
    version: 0,
    lastSyncedVersion: 0,
    lastSavedAt: null,
    lastLocalSavedAt: null,
    hasPendingChanges: false,
    retryAttempt: 0,
    errorMessage: null,
    ...overrides,
  };
}

export function buildPostDraftId(blogId: string): string {
  const clean = (blogId || '').trim().replace(/[^a-zA-Z0-9_\-]/g, '_');
  const candidate = `draft_post_${clean}`.slice(0, 128);
  return isValidFirestoreId(candidate) ? candidate : `draft_post_${Date.now()}`;
}

export function createNewPostDraftId(nowMs = Date.now(), randomHex?: string): string {
  const rand =
    randomHex && /^[a-zA-Z0-9]+$/.test(randomHex)
      ? randomHex.slice(0, 12)
      : Math.random().toString(36).slice(2, 10);
  return `draft_new_${Math.floor(nowMs)}_${rand}`.slice(0, 128);
}

export function getPostDraftTimestampMs(draft: PostDraft): number {
  if (typeof draft.clientUpdatedAt === 'number' && Number.isFinite(draft.clientUpdatedAt)) {
    return draft.clientUpdatedAt;
  }
  const iso = draft.lastSavedAt || draft.updatedAt || draft.createdAt;
  if (iso) {
    const parsed = Date.parse(iso);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function extractDraftSnapshot(
  post: Partial<PostItem>,
  tagsInput?: string,
  basePostUpdatedAt?: string
): PostDraftSnapshot {
  const resolvedTagsInput =
    typeof tagsInput === 'string'
      ? tagsInput
      : Array.isArray(post.tags)
        ? post.tags.join(', ')
        : '';
  const tags = normalizeTagList(resolvedTagsInput);
  const textAlignDesktop = normalizeTextAlignment(post.textAlignDesktop);
  const textAlignMobile = normalizeTextAlignment(post.textAlignMobile);
  const textAlignHeadings = post.textAlignHeadings === false ? false : undefined;
  const textAlignOverride = post.textAlignOverride === true ? true : undefined;
  const tocEnabled = post.tocEnabled === true ? true : undefined;
  const affiliateProducts = normalizeAffiliateProducts(post.affiliateProducts);
  const baseUpdated = (basePostUpdatedAt ?? post.updatedAt ?? '').trim();

  return {
    title: typeof post.title === 'string' ? post.title : '',
    slug: typeof post.slug === 'string' ? post.slug : '',
    postStatus: post.status === 'draft' ? 'draft' : 'published',
    category: typeof post.category === 'string' ? post.category : '',
    categorySlug: typeof post.categorySlug === 'string' ? post.categorySlug : '',
    tags,
    tagsInput: resolvedTagsInput,
    excerpt: typeof post.excerpt === 'string' ? post.excerpt : '',
    content: typeof post.content === 'string' ? post.content : '',
    imageUrl: typeof post.imageUrl === 'string' ? post.imageUrl : '',
    author: typeof post.author === 'string' ? post.author : '',
    publishedAt: typeof post.publishedAt === 'string' ? post.publishedAt : '',
    readTime: typeof post.readTime === 'string' ? post.readTime : '',
    featuredInSlider: Boolean(post.featuredInSlider),
    trending: Boolean(post.trending),
    seoTitle: typeof post.seoTitle === 'string' ? post.seoTitle : '',
    seoDescription: typeof post.seoDescription === 'string' ? post.seoDescription : '',
    adsEnabled: post.adsEnabled !== false,
    ...(textAlignDesktop ? { textAlignDesktop } : {}),
    ...(textAlignMobile ? { textAlignMobile } : {}),
    ...(textAlignHeadings === false ? { textAlignHeadings: false } : {}),
    ...(textAlignOverride === true ? { textAlignOverride: true } : {}),
    ...(tocEnabled === true ? { tocEnabled: true } : {}),
    ...(affiliateProducts.length > 0 ? { affiliateProducts } : {}),
    ...(baseUpdated ? { basePostUpdatedAt: baseUpdated } : {}),
  };
}

export function postDraftToSnapshot(draft: PostDraft): PostDraftSnapshot {
  const tags = normalizeTagList(draft.tags);
  const textAlignDesktop = normalizeTextAlignment(draft.textAlignDesktop);
  const textAlignMobile = normalizeTextAlignment(draft.textAlignMobile);
  const affiliateProducts = normalizeAffiliateProducts(draft.affiliateProducts);
  return {
    title: draft.title || '',
    slug: draft.slug || '',
    postStatus: draft.postStatus === 'draft' ? 'draft' : 'published',
    category: draft.category || '',
    categorySlug: draft.categorySlug || '',
    tags,
    tagsInput: tags.join(', '),
    excerpt: draft.excerpt || '',
    content: draft.content || '',
    imageUrl: draft.imageUrl || '',
    author: draft.author || '',
    publishedAt: draft.publishedAt || '',
    readTime: draft.readTime || '',
    featuredInSlider: Boolean(draft.featuredInSlider),
    trending: Boolean(draft.trending),
    seoTitle: draft.seoTitle || '',
    seoDescription: draft.seoDescription || '',
    adsEnabled: draft.adsEnabled !== false,
    ...(textAlignDesktop ? { textAlignDesktop } : {}),
    ...(textAlignMobile ? { textAlignMobile } : {}),
    ...(draft.textAlignHeadings === false ? { textAlignHeadings: false } : {}),
    ...(draft.textAlignOverride === true ? { textAlignOverride: true } : {}),
    ...(draft.tocEnabled === true ? { tocEnabled: true } : {}),
    ...(affiliateProducts.length > 0 ? { affiliateProducts } : {}),
    ...(draft.basePostUpdatedAt ? { basePostUpdatedAt: draft.basePostUpdatedAt } : {}),
  };
}

export function applyDraftSnapshotToPost(
  snapshot: PostDraftSnapshot,
  basePost?: Partial<PostItem> | null
): { post: Partial<PostItem>; tagsInput: string } {
  const next: Partial<PostItem> = {
    ...(basePost || {}),
    title: snapshot.title,
    slug: snapshot.slug,
    status: snapshot.postStatus,
    category: snapshot.category,
    categorySlug: snapshot.categorySlug,
    tags: [...snapshot.tags],
    excerpt: snapshot.excerpt,
    content: snapshot.content,
    imageUrl: snapshot.imageUrl,
    author: snapshot.author,
    publishedAt: snapshot.publishedAt,
    readTime: snapshot.readTime,
    featuredInSlider: snapshot.featuredInSlider,
    trending: snapshot.trending,
    seoTitle: snapshot.seoTitle,
    seoDescription: snapshot.seoDescription,
    adsEnabled: snapshot.adsEnabled,
  };
  if (snapshot.textAlignDesktop) next.textAlignDesktop = snapshot.textAlignDesktop;
  else delete next.textAlignDesktop;
  if (snapshot.textAlignMobile) next.textAlignMobile = snapshot.textAlignMobile;
  else delete next.textAlignMobile;
  if (snapshot.textAlignHeadings === false) next.textAlignHeadings = false;
  else delete next.textAlignHeadings;
  if (snapshot.textAlignOverride === true) next.textAlignOverride = true;
  else delete next.textAlignOverride;
  if (snapshot.tocEnabled === true) next.tocEnabled = true;
  else delete next.tocEnabled;
  const affiliateProducts = normalizeAffiliateProducts(snapshot.affiliateProducts);
  if (affiliateProducts.length > 0) next.affiliateProducts = affiliateProducts;
  else delete next.affiliateProducts;

  return {
    post: next,
    tagsInput: snapshot.tagsInput || snapshot.tags.join(', '),
  };
}

export function computeDraftFingerprint(snapshot: PostDraftSnapshot): string {
  return JSON.stringify({
    title: snapshot.title,
    slug: snapshot.slug,
    postStatus: snapshot.postStatus,
    category: snapshot.category,
    categorySlug: snapshot.categorySlug,
    tags: normalizeTagList(snapshot.tags),
    excerpt: snapshot.excerpt,
    content: snapshot.content,
    imageUrl: snapshot.imageUrl,
    author: snapshot.author,
    publishedAt: snapshot.publishedAt,
    readTime: snapshot.readTime,
    featuredInSlider: snapshot.featuredInSlider,
    trending: snapshot.trending,
    seoTitle: snapshot.seoTitle,
    seoDescription: snapshot.seoDescription,
    adsEnabled: snapshot.adsEnabled,
    textAlignDesktop: snapshot.textAlignDesktop ?? null,
    textAlignMobile: snapshot.textAlignMobile ?? null,
    textAlignHeadings: snapshot.textAlignHeadings === false ? false : true,
    textAlignOverride: snapshot.textAlignOverride === true,
    tocEnabled: snapshot.tocEnabled === true,
    affiliateProducts: normalizeAffiliateProducts(snapshot.affiliateProducts),
  });
}

export function hasMeaningfulDraftContent(
  snapshot: PostDraftSnapshot,
  isExistingPost: boolean,
  baselineFingerprint?: string | null
): boolean {
  const fp = computeDraftFingerprint(snapshot);
  if (baselineFingerprint && fp === baselineFingerprint) {
    return false;
  }
  if (isExistingPost) {
    return true;
  }
  if (
    snapshot.title.trim().length > 0 ||
    snapshot.slug.trim().length > 0 ||
    snapshot.excerpt.trim().length > 0 ||
    snapshot.seoTitle.trim().length > 0 ||
    snapshot.seoDescription.trim().length > 0 ||
    snapshot.tags.length > 0
  ) {
    return true;
  }
  const plain = snapshot.content
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length > 0 || /<img\b/i.test(snapshot.content)) {
    return true;
  }
  return Boolean(baselineFingerprint && fp !== baselineFingerprint);
}

function extractErrorText(error: unknown): string {
  const obj =
    typeof error === 'object' && error !== null ? (error as Record<string, unknown>) : null;
  const code = obj && 'code' in obj ? String(obj.code || '') : '';
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : obj && typeof obj.message === 'string'
          ? obj.message
          : '';
  const cause =
    obj && typeof obj.cause === 'object' && obj.cause !== null
      ? (obj.cause as Record<string, unknown>)
      : null;
  const causeCode = cause && 'code' in cause ? String(cause.code || '') : '';
  const causeMessage = cause && typeof cause.message === 'string' ? cause.message : '';
  let messageText = rawMessage;
  if (rawMessage.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMessage) as { error?: unknown; code?: unknown };
      if (typeof parsed.error === 'string') {
        messageText = `${typeof parsed.code === 'string' ? parsed.code : ''} ${parsed.error}`;
      }
    } catch {
      // Ignore malformed JSON error strings
    }
  }
  return `${code} ${messageText} ${causeCode} ${causeMessage}`.toLowerCase();
}

export function isTransientNetworkError(error: unknown): boolean {
  const text = extractErrorText(error);
  return (
    text.includes('network-request-failed') ||
    text.includes('unavailable') ||
    text.includes('failed to fetch') ||
    text.includes('networkerror') ||
    text.includes('client is offline') ||
    text.includes('offline') ||
    text.includes('deadline-exceeded') ||
    text.includes('aborted') ||
    text.includes('etimedout') ||
    text.includes('econnreset') ||
    text.includes('firestore/internal') ||
    text.includes('firestore/cancelled') ||
    text.includes('lookup_failed') ||
    text.includes('timeout') ||
    text.includes('http 429') ||
    text.includes('status 429') ||
    text.includes('429 too many') ||
    text.includes('http 500') ||
    text.includes('status 500') ||
    text.includes('http 502') ||
    text.includes('status 502') ||
    text.includes('http 503') ||
    text.includes('status 503') ||
    text.includes('503 service') ||
    text.includes('http 504') ||
    text.includes('status 504')
  );
}

export function isQuotaExceededError(error: unknown): boolean {
  const text = extractErrorText(error);
  return text.includes('quota exceeded') || text.includes('resource-exhausted');
}

export function isPermissionDeniedError(error: unknown): boolean {
  if (isTransientNetworkError(error)) return false;
  const text = extractErrorText(error);
  return (
    text.includes('permission-denied') ||
    text.includes('permission_denied') ||
    text.includes('missing or insufficient permissions') ||
    text.includes('http 403') ||
    text.includes('status 403')
  );
}

export function isDefinitiveAuthSessionError(error: unknown): boolean {
  if (isTransientNetworkError(error)) return false;
  const text = extractErrorText(error);
  return (
    text.includes('auth/id-token-expired') ||
    text.includes('auth/user-token-expired') ||
    text.includes('auth/id-token-revoked') ||
    text.includes('auth/user-disabled') ||
    text.includes('auth/invalid-user-token') ||
    text.includes('auth/requires-recent-login') ||
    text.includes('auth/network-token-expired') ||
    text.includes('unauthenticated') ||
    text.includes('authentication required') ||
    text.includes('unauthorized access') ||
    text.includes('session expired') ||
    text.includes('email verification is required') ||
    text.includes('invalid_token') ||
    text.includes('missing_token') ||
    text.includes('unverified_email') ||
    text.includes('not_admin')
  );
}

export function isAuthOrSessionError(error: unknown): boolean {
  return isDefinitiveAuthSessionError(error);
}

export function computeRetryDelayMs(attempt: number): number {
  const safeAttempt = Math.max(1, Math.floor(attempt));
  const idx = Math.min(safeAttempt - 1, RETRY_DELAYS_MS.length - 1);
  return RETRY_DELAYS_MS[idx];
}

export function formatDraftSavedTime(timestampMs: number | null): string {
  if (!timestampMs || !Number.isFinite(timestampMs)) return '';
  try {
    return new Date(timestampMs).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function reconcileDraftRecovery(params: {
  baseline: PostDraftSnapshot;
  remoteDraft: PostDraft | null;
  localDraft: LocalPostDraftRecord | null;
}): DraftRecoveryResolution {
  const baselineFp = computeDraftFingerprint(params.baseline);
  const remoteSnap = params.remoteDraft ? postDraftToSnapshot(params.remoteDraft) : null;
  const remoteFp = remoteSnap ? computeDraftFingerprint(remoteSnap) : null;
  const remoteDiffers = Boolean(remoteSnap && remoteFp !== baselineFp);
  const remoteSavedAt = params.remoteDraft ? getPostDraftTimestampMs(params.remoteDraft) : 0;

  const localSnap = params.localDraft ? params.localDraft.snapshot : null;
  const localFp = localSnap ? computeDraftFingerprint(localSnap) : null;
  const localDiffers = Boolean(localSnap && localFp !== baselineFp);

  if (!remoteDiffers && !localDiffers) {
    return { kind: 'none' };
  }

  if (remoteDiffers && !localDiffers) {
    return {
      kind: 'database',
      snapshot: remoteSnap!,
      version: Math.max(1, params.remoteDraft!.version || 1),
      savedAt: remoteSavedAt,
      fingerprint: remoteFp!,
    };
  }

  if (!remoteDiffers && localDiffers) {
    if (
      params.remoteDraft &&
      params.remoteDraft.version > params.localDraft!.version &&
      params.localDraft!.lastSyncedVersion >= params.localDraft!.version
    ) {
      return { kind: 'none' };
    }
    return {
      kind: 'local_only',
      snapshot: localSnap!,
      version: Math.max(1, params.localDraft!.version || 1),
      savedAt: params.localDraft!.clientUpdatedAt,
      fingerprint: localFp!,
    };
  }

  // Both remote and local differ from the baseline
  if (localFp === remoteFp) {
    return {
      kind: 'database',
      snapshot: remoteSnap!,
      version: Math.max(params.remoteDraft!.version || 1, params.localDraft!.version || 1),
      savedAt: Math.max(remoteSavedAt, params.localDraft!.clientUpdatedAt),
      fingerprint: remoteFp!,
    };
  }

  const local = params.localDraft!;
  const remote = params.remoteDraft!;
  const localWasAlreadySynced = local.lastSyncedVersion >= local.version;
  if (localWasAlreadySynced && remote.version > local.version) {
    return {
      kind: 'database',
      snapshot: remoteSnap!,
      version: Math.max(1, remote.version || 1),
      savedAt: remoteSavedAt,
      fingerprint: remoteFp!,
    };
  }

  const localHasUnsyncedOrNewer =
    !localWasAlreadySynced ||
    local.version > remote.version ||
    (local.version === remote.version && local.clientUpdatedAt > remoteSavedAt);

  if (localHasUnsyncedOrNewer) {
    return {
      kind: 'local_newer_conflict',
      localSnapshot: localSnap!,
      localVersion: Math.max(1, local.version || 1),
      localSavedAt: local.clientUpdatedAt,
      remoteSnapshot: remoteSnap!,
      remoteVersion: Math.max(1, remote.version || 1),
      remoteSavedAt,
    };
  }

  return {
    kind: 'database',
    snapshot: remoteSnap!,
    version: Math.max(1, remote.version || 1),
    savedAt: remoteSavedAt,
    fingerprint: remoteFp!,
  };
}

// --- LOCAL STORAGE HELPERS (never store auth tokens or passwords) ---

function getStorage(override?: StorageLike | null): StorageLike | null {
  if (override !== undefined) return override;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isValidLocalDraftRecord(value: unknown): value is LocalPostDraftRecord {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<LocalPostDraftRecord>;
  return (
    typeof v.draftId === 'string' &&
    isValidFirestoreId(v.draftId) &&
    (v.blogId === null || (typeof v.blogId === 'string' && isValidFirestoreId(v.blogId))) &&
    typeof v.version === 'number' &&
    Number.isFinite(v.version) &&
    typeof v.clientUpdatedAt === 'number' &&
    Number.isFinite(v.clientUpdatedAt) &&
    typeof v.lastSyncedVersion === 'number' &&
    Number.isFinite(v.lastSyncedVersion) &&
    typeof v.fingerprint === 'string' &&
    Boolean(v.snapshot && typeof v.snapshot === 'object')
  );
}

export function readLocalDraft(
  draftId: string,
  storageOverride?: StorageLike | null
): LocalPostDraftRecord | null {
  if (!draftId || !isValidFirestoreId(draftId)) return null;
  const storage = getStorage(storageOverride);
  if (!storage) return null;
  try {
    const raw = storage.getItem(`${LOCAL_DRAFT_PREFIX}${draftId}`);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidLocalDraftRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeLocalDraft(
  record: LocalPostDraftRecord,
  storageOverride?: StorageLike | null
): boolean {
  if (!record.draftId || !isValidFirestoreId(record.draftId)) return false;
  const storage = getStorage(storageOverride);
  if (!storage) return false;
  try {
    storage.setItem(`${LOCAL_DRAFT_PREFIX}${record.draftId}`, JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

export function removeLocalDraft(
  draftId: string | null | undefined,
  storageOverride?: StorageLike | null
): void {
  if (!draftId) return;
  const storage = getStorage(storageOverride);
  if (!storage) return;
  try {
    storage.removeItem(`${LOCAL_DRAFT_PREFIX}${draftId}`);
  } catch {
    // Ignore storage removal errors
  }
}

export function listLocalDrafts(
  storageOverride?: StorageLike | null
): LocalPostDraftRecord[] {
  const storage = getStorage(storageOverride);
  if (!storage) return [];
  const results: LocalPostDraftRecord[] = [];
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key || !key.startsWith(LOCAL_DRAFT_PREFIX)) continue;
      const raw = storage.getItem(key);
      if (!raw) continue;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (isValidLocalDraftRecord(parsed)) {
          results.push(parsed);
        }
      } catch {
        // Skip corrupt record
      }
    }
  } catch {
    return results;
  }
  return results.sort((a, b) => b.clientUpdatedAt - a.clientUpdatedAt);
}

export function readLegacyLocalDraft(
  postId: string | undefined,
  basePost: Partial<PostItem>,
  draftId: string,
  storageOverride?: StorageLike | null
): LocalPostDraftRecord | null {
  const storage = getStorage(storageOverride);
  if (!storage) return null;
  try {
    const raw = storage.getItem(`${LEGACY_LOCAL_DRAFT_PREFIX}${postId || 'new'}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      title?: string;
      slug?: string;
      excerpt?: string;
      content?: string;
      tagsInput?: string;
      textAlignDesktop?: TextAlignment | null;
      textAlignMobile?: TextAlignment | null;
      textAlignHeadings?: boolean;
      textAlignOverride?: boolean;
      savedAt?: number;
    };
    if (typeof parsed.savedAt !== 'number') return null;
    const hasAlignment =
      'textAlignDesktop' in parsed ||
      'textAlignMobile' in parsed ||
      'textAlignHeadings' in parsed ||
      'textAlignOverride' in parsed;
    const mergedPost: Partial<PostItem> = {
      ...basePost,
      title: parsed.title ?? basePost.title,
      slug: parsed.slug ?? basePost.slug,
      excerpt: parsed.excerpt ?? basePost.excerpt,
      content: parsed.content ?? basePost.content,
      ...(hasAlignment
        ? {
            textAlignDesktop: parsed.textAlignDesktop || undefined,
            textAlignMobile: parsed.textAlignMobile || undefined,
            textAlignHeadings: parsed.textAlignHeadings === false ? false : undefined,
            textAlignOverride: parsed.textAlignOverride === true ? true : undefined,
          }
        : {}),
    };
    const snapshot = extractDraftSnapshot(mergedPost, parsed.tagsInput, basePost.updatedAt);
    return {
      draftId,
      blogId: postId || null,
      version: 1,
      clientUpdatedAt: parsed.savedAt,
      lastSyncedVersion: 0,
      lastSyncedAt: null,
      fingerprint: computeDraftFingerprint(snapshot),
      snapshot,
    };
  } catch {
    return null;
  }
}

export function removeLegacyLocalDraft(
  postId?: string,
  storageOverride?: StorageLike | null
): void {
  const storage = getStorage(storageOverride);
  if (!storage) return;
  try {
    storage.removeItem(`${LEGACY_LOCAL_DRAFT_PREFIX}${postId || 'new'}`);
  } catch {
    // Ignore storage removal errors
  }
}

export function readActiveEditorSession(
  storageOverride?: StorageLike | null
): ActiveEditorSessionPointer | null {
  const storage = getStorage(storageOverride);
  if (!storage) return null;
  try {
    const raw = storage.getItem(ACTIVE_EDITOR_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveEditorSessionPointer>;
    if (
      typeof parsed.draftId === 'string' &&
      isValidFirestoreId(parsed.draftId) &&
      (parsed.blogId === null ||
        (typeof parsed.blogId === 'string' && isValidFirestoreId(parsed.blogId))) &&
      typeof parsed.updatedAt === 'number' &&
      Number.isFinite(parsed.updatedAt)
    ) {
      return {
        draftId: parsed.draftId,
        blogId: parsed.blogId,
        updatedAt: parsed.updatedAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeActiveEditorSession(
  pointer: ActiveEditorSessionPointer,
  storageOverride?: StorageLike | null
): void {
  if (!pointer.draftId || !isValidFirestoreId(pointer.draftId)) return;
  const storage = getStorage(storageOverride);
  if (!storage) return;
  try {
    storage.setItem(ACTIVE_EDITOR_SESSION_KEY, JSON.stringify(pointer));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearActiveEditorSession(
  storageOverride?: StorageLike | null
): void {
  const storage = getStorage(storageOverride);
  if (!storage) return;
  try {
    storage.removeItem(ACTIVE_EDITOR_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

// --- AUTOSAVE CONTROLLER ---

export type TimerHandle = ReturnType<typeof setTimeout>;

export interface DraftAutosaveControllerOptions {
  draftId: string;
  blogId: string | null;
  baselineSnapshot: PostDraftSnapshot;
  initialVersion?: number;
  initialSyncedVersion?: number;
  initialSyncedAt?: number | null;
  initialSyncedFingerprint?: string | null;
  saveLocal: (record: LocalPostDraftRecord) => void;
  saveRemote: (payload: {
    draftId: string;
    blogId: string | null;
    version: number;
    clientUpdatedAt: number;
    snapshot: PostDraftSnapshot;
    reason: DraftFlushReason;
  }) => Promise<RemoteDraftSaveResult>;
  onStateChange?: (state: DraftSaveState) => void;
  onAuthExpired?: (message: string) => void;
  verifySession?: (error: unknown) => Promise<SessionVerificationVerdict>;
  debounceMs?: number;
  periodicMs?: number;
  localDebounceMs?: number;
  now?: () => number;
  isOnline?: () => boolean;
  setTimer?: (fn: () => void, ms: number) => TimerHandle;
  clearTimer?: (handle: TimerHandle) => void;
}

export class DraftAutosaveController {
  private readonly draftId: string;
  private readonly blogId: string | null;
  private readonly saveLocal: DraftAutosaveControllerOptions['saveLocal'];
  private readonly saveRemote: DraftAutosaveControllerOptions['saveRemote'];
  private readonly onStateChange?: (state: DraftSaveState) => void;
  private readonly onAuthExpired?: (message: string) => void;
  private readonly verifySession?: (error: unknown) => Promise<SessionVerificationVerdict>;
  private readonly debounceMs: number;
  private readonly periodicMs: number;
  private readonly localDebounceMs: number;
  private readonly now: () => number;
  private readonly isOnline: () => boolean;
  private readonly setTimer: (fn: () => void, ms: number) => TimerHandle;
  private readonly clearTimer: (handle: TimerHandle) => void;

  private baselineFingerprint: string;
  private currentSnapshot: PostDraftSnapshot;
  private currentFingerprint: string;
  private lastLocalFingerprint: string | null = null;
  private lastSyncedFingerprint: string | null;

  private version: number;
  private lastSyncedVersion: number;
  private latestAppliedVersion: number;
  private inFlightVersion: number | null = null;
  private inFlightPromise: Promise<boolean> | null = null;
  private staleRetryCount = 0;

  private lastSavedAt: number | null;
  private lastLocalSavedAt: number | null = null;
  private status: DraftSaveStatus;
  private retryAttempt = 0;
  private errorMessage: string | null = null;
  private permissionDeniedAt: number | null = null;

  private pausedForAuth = false;
  private pausedForPublish = false;
  private disposed = false;

  private debounceTimer: TimerHandle | null = null;
  private periodicTimer: TimerHandle | null = null;
  private localTimer: TimerHandle | null = null;
  private retryTimer: TimerHandle | null = null;

  constructor(options: DraftAutosaveControllerOptions) {
    this.draftId = options.draftId;
    this.blogId = options.blogId;
    this.saveLocal = options.saveLocal;
    this.saveRemote = options.saveRemote;
    this.onStateChange = options.onStateChange;
    this.onAuthExpired = options.onAuthExpired;
    this.verifySession = options.verifySession;
    this.debounceMs = options.debounceMs ?? AUTOSAVE_DEBOUNCE_MS;
    this.periodicMs = options.periodicMs ?? AUTOSAVE_PERIODIC_MS;
    this.localDebounceMs = options.localDebounceMs ?? LOCAL_BACKUP_DEBOUNCE_MS;
    this.now = options.now ?? (() => Date.now());
    this.isOnline =
      options.isOnline ??
      (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
    this.setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle));

    this.currentSnapshot = options.baselineSnapshot;
    this.currentFingerprint = computeDraftFingerprint(options.baselineSnapshot);
    this.baselineFingerprint = this.currentFingerprint;
    this.lastSyncedVersion = Math.max(0, Math.floor(options.initialSyncedVersion ?? 0));
    this.version = Math.max(this.lastSyncedVersion, Math.floor(options.initialVersion ?? 0));
    this.latestAppliedVersion = this.lastSyncedVersion;
    this.lastSavedAt = options.initialSyncedAt ?? null;
    this.lastSyncedFingerprint =
      options.initialSyncedFingerprint !== undefined
        ? options.initialSyncedFingerprint
        : this.lastSyncedVersion > 0
          ? this.currentFingerprint
          : null;
    this.status =
      this.lastSavedAt && this.lastSyncedFingerprint === this.currentFingerprint
        ? 'saved'
        : 'idle';
  }

  public getDraftId(): string {
    return this.draftId;
  }

  public getBlogId(): string | null {
    return this.blogId;
  }

  public hasPendingChanges(): boolean {
    const reference = this.lastSyncedFingerprint ?? this.baselineFingerprint;
    return this.currentFingerprint !== reference;
  }

  public getState(): DraftSaveState {
    return {
      status: this.status,
      version: this.version,
      lastSyncedVersion: this.lastSyncedVersion,
      lastSavedAt: this.lastSavedAt,
      lastLocalSavedAt: this.lastLocalSavedAt,
      hasPendingChanges: this.hasPendingChanges(),
      retryAttempt: this.retryAttempt,
      errorMessage: this.errorMessage,
    };
  }

  private emit(): void {
    if (this.disposed) return;
    this.onStateChange?.(this.getState());
  }

  private clearAllTimers(): void {
    if (this.debounceTimer !== null) {
      this.clearTimer(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.periodicTimer !== null) {
      this.clearTimer(this.periodicTimer);
      this.periodicTimer = null;
    }
    if (this.localTimer !== null) {
      this.clearTimer(this.localTimer);
      this.localTimer = null;
    }
    if (this.retryTimer !== null) {
      this.clearTimer(this.retryTimer);
      this.retryTimer = null;
    }
  }

  public notifyChange(snapshot: PostDraftSnapshot): void {
    if (this.disposed) return;
    const fp = computeDraftFingerprint(snapshot);
    if (fp === this.currentFingerprint) return;

    this.currentSnapshot = snapshot;
    this.currentFingerprint = fp;
    this.version = Math.max(this.version, this.lastSyncedVersion, this.latestAppliedVersion) + 1;
    this.staleRetryCount = 0;

    if (this.localTimer === null) {
      this.localTimer = this.setTimer(() => {
        this.localTimer = null;
        this.flushLocalNow();
      }, this.localDebounceMs);
    }

    if (this.pausedForAuth) {
      this.status = 'session_expired';
      this.emit();
      return;
    }

    if (this.pausedForPublish) {
      this.emit();
      return;
    }

    if (!this.hasPendingChanges()) {
      if (this.debounceTimer !== null) {
        this.clearTimer(this.debounceTimer);
        this.debounceTimer = null;
      }
      if (this.periodicTimer !== null) {
        this.clearTimer(this.periodicTimer);
        this.periodicTimer = null;
      }
      if (this.retryTimer !== null) {
        this.clearTimer(this.retryTimer);
        this.retryTimer = null;
      }
      if (this.inFlightVersion === null) {
        this.status = this.lastSavedAt ? 'saved' : 'idle';
      }
      this.emit();
      return;
    }

    if (this.retryTimer !== null) {
      this.clearTimer(this.retryTimer);
      this.retryTimer = null;
    }
    this.retryAttempt = 0;

    const elapsedSinceDenied =
      this.status === 'permission_denied' && this.permissionDeniedAt !== null
        ? this.now() - this.permissionDeniedAt
        : null;
    const remainingCooldown =
      elapsedSinceDenied !== null && elapsedSinceDenied < PERMISSION_DENIED_COOLDOWN_MS
        ? Math.max(0, PERMISSION_DENIED_COOLDOWN_MS - elapsedSinceDenied)
        : 0;
    if (remainingCooldown === 0) {
      this.errorMessage = null;
    }

    const nextDebounceMs = Math.max(this.debounceMs, remainingCooldown);
    const nextPeriodicMs = Math.max(this.periodicMs, remainingCooldown);

    if (this.debounceTimer !== null) {
      this.clearTimer(this.debounceTimer);
    }
    this.debounceTimer = this.setTimer(() => {
      this.debounceTimer = null;
      void this.flushNow('debounce');
    }, nextDebounceMs);

    if (this.periodicTimer === null) {
      this.periodicTimer = this.setTimer(() => {
        this.periodicTimer = null;
        void this.flushNow('periodic');
      }, nextPeriodicMs);
    }

    this.emit();
  }

  public flushLocalNow(): void {
    if (this.disposed) return;
    if (this.localTimer !== null) {
      this.clearTimer(this.localTimer);
      this.localTimer = null;
    }
    if (!this.hasPendingChanges() && this.lastSyncedVersion === 0 && this.version === 0) {
      return;
    }
    if (
      this.lastLocalFingerprint === this.currentFingerprint &&
      this.lastLocalSavedAt !== null &&
      !this.hasPendingChanges()
    ) {
      return;
    }

    const timestamp = Math.floor(this.now());
    const effectiveVersion = Math.max(1, this.version);
    if (this.version < effectiveVersion) this.version = effectiveVersion;

    const record: LocalPostDraftRecord = {
      draftId: this.draftId,
      blogId: this.blogId,
      version: effectiveVersion,
      clientUpdatedAt: timestamp,
      lastSyncedVersion: this.lastSyncedVersion,
      lastSyncedAt: this.lastSavedAt,
      fingerprint: this.currentFingerprint,
      snapshot: this.currentSnapshot,
    };

    try {
      this.saveLocal(record);
      this.lastLocalFingerprint = this.currentFingerprint;
      this.lastLocalSavedAt = timestamp;
    } catch {
      // Ignore local backup write errors (private mode / quota)
    }
  }

  public async flushNow(reason: DraftFlushReason): Promise<boolean> {
    if (this.disposed) return false;

    if (this.status === 'permission_denied' && reason === 'blur') {
      this.flushLocalNow();
      return false;
    }

    if (this.debounceTimer !== null) {
      this.clearTimer(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.periodicTimer !== null) {
      this.clearTimer(this.periodicTimer);
      this.periodicTimer = null;
    }
    if (this.retryTimer !== null) {
      this.clearTimer(this.retryTimer);
      this.retryTimer = null;
    }

    this.flushLocalNow();

    if (this.pausedForAuth) {
      this.status = 'session_expired';
      this.emit();
      return false;
    }

    if (this.pausedForPublish) {
      return false;
    }

    if (!this.hasPendingChanges()) {
      if (this.inFlightVersion === null) {
        this.status = this.lastSavedAt ? 'saved' : 'idle';
        this.emit();
      }
      return true;
    }

    if (this.inFlightPromise) {
      return this.inFlightPromise;
    }

    if (
      !this.isOnline() &&
      reason !== 'manual-retry' &&
      reason !== 'online' &&
      reason !== 'unload' &&
      reason !== 'pagehide'
    ) {
      this.status = 'retrying';
      this.errorMessage = 'You appear to be offline. Waiting to retry...';
      this.emit();
      return false;
    }

    const reqVersion = Math.max(this.version, this.lastSyncedVersion + 1, this.latestAppliedVersion + 1);
    this.version = reqVersion;
    const reqSnapshot = this.currentSnapshot;
    const reqFingerprint = this.currentFingerprint;
    const reqTimestamp = Math.floor(this.now());

    this.inFlightVersion = reqVersion;
    this.status = 'saving';
    this.errorMessage = null;
    this.emit();

    let run: Promise<boolean> | null = null;
    run = (async (): Promise<boolean> => {
      try {
        const result = await this.saveRemote({
          draftId: this.draftId,
          blogId: this.blogId,
          version: reqVersion,
          clientUpdatedAt: reqTimestamp,
          snapshot: reqSnapshot,
          reason,
        });

        if (this.disposed) return false;
        if (this.inFlightVersion === reqVersion) {
          this.inFlightVersion = null;
        }

        // Ignore stale / out-of-order response from an older request
        if (reqVersion < this.latestAppliedVersion) {
          return true;
        }

        if (result.status === 'stale') {
          const remoteVer = Math.max(1, Math.floor(result.remoteVersion));
          this.latestAppliedVersion = Math.max(this.latestAppliedVersion, remoteVer);
          this.version = Math.max(this.version, remoteVer) + 1;
          this.staleRetryCount += 1;
          if (this.staleRetryCount <= MAX_STALE_CONFLICT_RETRIES && !this.pausedForAuth && !this.pausedForPublish) {
            this.inFlightPromise = null;
            return this.flushNow('stale-retry');
          }
          this.status = 'retrying';
          this.retryAttempt += 1;
          this.errorMessage = 'A newer draft version exists. Retrying save...';
          this.scheduleRetry();
          this.emit();
          return false;
        }

        const syncedVersion = Math.max(reqVersion, Math.floor(result.version));
        this.latestAppliedVersion = syncedVersion;
        this.lastSyncedVersion = syncedVersion;
        this.lastSyncedFingerprint = reqFingerprint;
        this.lastSavedAt = Math.floor(result.savedAt);
        this.retryAttempt = 0;
        this.staleRetryCount = 0;
        this.permissionDeniedAt = null;
        this.errorMessage = null;

        // Refresh local backup metadata with synced version
        try {
          this.saveLocal({
            draftId: this.draftId,
            blogId: this.blogId,
            version: Math.max(this.version, syncedVersion),
            clientUpdatedAt: Math.floor(this.now()),
            lastSyncedVersion: syncedVersion,
            lastSyncedAt: this.lastSavedAt,
            fingerprint: this.currentFingerprint,
            snapshot: this.currentSnapshot,
          });
          this.lastLocalFingerprint = this.currentFingerprint;
          this.lastLocalSavedAt = this.lastSavedAt;
        } catch {
          // Ignore local storage errors
        }

        if (this.currentFingerprint !== reqFingerprint && !this.pausedForAuth && !this.pausedForPublish) {
          this.inFlightPromise = null;
          this.emit();
          return this.flushNow('coalesced');
        }

        if (this.pausedForAuth) {
          this.status = 'session_expired';
        } else {
          this.status = 'saved';
        }
        this.emit();
        return true;
      } catch (err) {
        if (this.disposed) return false;
        if (this.inFlightVersion === reqVersion) {
          this.inFlightVersion = null;
        }
        if (reqVersion < this.latestAppliedVersion) {
          return false;
        }

        const definitiveAuth = isDefinitiveAuthSessionError(err);
        const permDenied = isPermissionDeniedError(err);

        if (definitiveAuth || permDenied) {
          if (this.verifySession) {
            const verdict = await this.verifySession(err).catch(() => 'transient' as const);
            if (this.disposed) return false;
            if (verdict === 'expired') {
              this.pauseForAuth(
                'Your administrator session expired while saving. Sign in again to sync your changes.'
              );
              return false;
            }
            if (verdict === 'valid') {
              this.flushLocalNow();
              this.permissionDeniedAt = this.now();
              this.status = permDenied ? 'permission_denied' : 'retrying';
              this.errorMessage = permDenied
                ? 'Cloud draft permission denied. Your edits are safely saved locally.'
                : 'Save failed - Retrying...';
              if (!permDenied && this.isOnline() && !this.pausedForPublish) {
                this.retryAttempt += 1;
                this.scheduleRetry();
              }
              this.emit();
              return false;
            }
            // 'transient' -> fall through to transient retry backoff below
          } else if (definitiveAuth) {
            this.pauseForAuth(
              'Your administrator session expired while saving. Sign in again to sync your changes.'
            );
            return false;
          } else {
            this.flushLocalNow();
            this.permissionDeniedAt = this.now();
            this.status = 'permission_denied';
            this.errorMessage =
              'Cloud draft permission denied. Your edits are safely saved locally.';
            this.emit();
            return false;
          }
        }

        this.flushLocalNow();
        this.status = 'retrying';

        if (isQuotaExceededError(err)) {
          this.retryAttempt += 1;
          this.errorMessage = 'Database quota exceeded. Your draft is backed up locally.';
          this.emit();
          return false;
        }

        this.retryAttempt += 1;
        this.errorMessage = 'Save failed - Retrying...';
        if (this.isOnline() && !this.pausedForPublish) {
          this.scheduleRetry();
        }
        this.emit();
        return false;
      } finally {
        if (this.inFlightVersion === reqVersion) {
          this.inFlightVersion = null;
        }
        if (run && this.inFlightPromise === run) {
          this.inFlightPromise = null;
        }
      }
    })();

    this.inFlightPromise = run;
    return run;
  }

  private scheduleRetry(): void {
    if (this.disposed || this.pausedForAuth || this.pausedForPublish) return;
    if (this.retryTimer !== null) {
      this.clearTimer(this.retryTimer);
    }
    const delay = computeRetryDelayMs(this.retryAttempt);
    this.retryTimer = this.setTimer(() => {
      this.retryTimer = null;
      void this.flushNow('retry');
    }, delay);
  }

  public pauseForAuth(message?: string): void {
    if (this.disposed) return;
    const wasPaused = this.pausedForAuth;
    this.pausedForAuth = true;
    this.clearAllTimers();
    this.flushLocalNow();
    this.status = 'session_expired';
    const msg =
      message || 'Your administrator session expired. Sign in again to resume saving.';
    this.errorMessage = msg;
    this.emit();
    if (!wasPaused) {
      this.onAuthExpired?.(msg);
    }
  }

  public resumeAfterAuth(): Promise<boolean> {
    if (this.disposed) return Promise.resolve(false);
    this.pausedForAuth = false;
    this.retryAttempt = 0;
    this.staleRetryCount = 0;
    this.permissionDeniedAt = null;
    this.errorMessage = null;
    if (this.hasPendingChanges()) {
      return this.flushNow('resume-auth');
    }
    this.status = this.lastSavedAt ? 'saved' : 'idle';
    this.emit();
    return Promise.resolve(true);
  }

  public pauseForPublish(): void {
    if (this.disposed) return;
    this.pausedForPublish = true;
    if (this.debounceTimer !== null) {
      this.clearTimer(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.periodicTimer !== null) {
      this.clearTimer(this.periodicTimer);
      this.periodicTimer = null;
    }
    if (this.retryTimer !== null) {
      this.clearTimer(this.retryTimer);
      this.retryTimer = null;
    }
    this.flushLocalNow();
  }

  public resumeAfterPublishFailure(): void {
    if (this.disposed) return;
    this.pausedForPublish = false;
    if (this.pausedForAuth) {
      this.status = 'session_expired';
      this.emit();
      return;
    }
    if (this.hasPendingChanges()) {
      this.debounceTimer = this.setTimer(() => {
        this.debounceTimer = null;
        void this.flushNow('debounce');
      }, this.debounceMs);
    }
    this.emit();
  }

  public getInFlightPromise(): Promise<boolean> | null {
    return this.inFlightPromise;
  }

  public markBaseline(snapshot: PostDraftSnapshot, meta?: { version?: number; savedAt?: number | null; synced?: boolean }): void {
    if (this.disposed) return;
    const fp = computeDraftFingerprint(snapshot);
    this.baselineFingerprint = fp;
    this.currentSnapshot = snapshot;
    this.currentFingerprint = fp;
    if (typeof meta?.version === 'number') {
      this.version = Math.max(0, Math.floor(meta.version));
    }
    if (meta?.synced) {
      this.lastSyncedVersion = this.version;
      this.latestAppliedVersion = this.version;
      this.lastSyncedFingerprint = fp;
      this.lastSavedAt = meta.savedAt ?? this.now();
      this.status = 'saved';
    }
    this.emit();
  }

  public dispose(): void {
    this.disposed = true;
    this.clearAllTimers();
  }
}
