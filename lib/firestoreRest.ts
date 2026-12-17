import firebaseConfig from '../firebase-applet-config.json';
import {
  BannerAdItem,
  CategoryItem,
  PageItem,
  PostComment,
  PostItem,
  SiteSettings,
} from '@/types/blog';

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { bytesValue: string }
  | { referenceValue: string }
  | { geoPointValue: { latitude: number; longitude: number } }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

interface FirestoreDocument {
  name: string;
  fields?: Record<string, FirestoreValue>;
}

export interface PublicFirestoreState {
  seeded: boolean;
  hasRemoteData: boolean;
  settings?: SiteSettings & { adsTxt?: string };
  categories: CategoryItem[];
  posts: PostItem[];
  pages: PageItem[];
  bannerAds: BannerAdItem[];
}

const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;
const PUBLIC_STATE_TTL_MS = 30_000;
const COMMENTS_TTL_MS = 10_000;
const FETCH_TIMEOUT_MS = 8_000;

interface FirestoreRestCacheStore {
  publicState: { value: PublicFirestoreState | null; expiresAt: number } | null;
  inFlightPublicState: Promise<PublicFirestoreState | null> | null;
  generation: number;
  comments: Map<string, { value: PostComment[]; expiresAt: number }>;
  inFlightComments: Map<string, Promise<PostComment[]>>;
}

const globalForFirestoreCache = globalThis as unknown as {
  __bbFirestoreRestCache?: FirestoreRestCacheStore;
};

function getCacheStore(): FirestoreRestCacheStore {
  if (!globalForFirestoreCache.__bbFirestoreRestCache) {
    globalForFirestoreCache.__bbFirestoreRestCache = {
      publicState: null,
      inFlightPublicState: null,
      generation: 0,
      comments: new Map(),
      inFlightComments: new Map(),
    };
  }
  return globalForFirestoreCache.__bbFirestoreRestCache;
}

export function invalidatePublicFirestoreCache(): void {
  const store = getCacheStore();
  store.generation += 1;
  store.publicState = null;
  store.inFlightPublicState = null;
  store.comments.clear();
  store.inFlightComments.clear();
}

export function invalidatePostCommentsCache(postId?: string): void {
  const store = getCacheStore();
  if (postId) {
    store.comments.delete(postId);
    store.inFlightComments.delete(postId);
  } else {
    store.comments.clear();
    store.inFlightComments.clear();
  }
}

function decodeValue(val: FirestoreValue | undefined): unknown {
  if (!val) return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('stringValue' in val) return val.stringValue;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map((v) => decodeValue(v));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeDocument<T>(docObj: FirestoreDocument): T {
  const out: Record<string, unknown> = {};
  const fields = docObj.fields || {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeValue(v);
  }
  if (!out.id && docObj.name) {
    const parts = docObj.name.split('/');
    out.id = parts[parts.length - 1];
  }
  return out as T;
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, cache: 'no-store', signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function getDocRest<T>(docPath: string): Promise<T | null> {
  const url = `${FIRESTORE_BASE}/${docPath}?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
  const res = await fetchWithTimeout(url, { method: 'GET' });
  if (res.status === 404 || !res.ok) return null;
  const data = (await res.json()) as FirestoreDocument;
  if (!data.fields) return null;
  return decodeDocument<T>(data);
}

async function runQueryRest<T>(structuredQuery: Record<string, unknown>): Promise<T[]> {
  const url = `${FIRESTORE_BASE}:runQuery?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery }),
  });
  if (!res.ok) return [];
  const rows = (await res.json()) as Array<{ document?: FirestoreDocument }>;
  const results: T[] = [];
  for (const row of rows) {
    if (row.document && row.document.fields) {
      results.push(decodeDocument<T>(row.document));
    }
  }
  return results;
}

async function loadPublicFirestoreStateUncached(): Promise<PublicFirestoreState | null> {
  try {
    const [settingsDoc, categories, posts, pages, bannerAds] = await Promise.all([
      getDocRest<SiteSettings & { adsTxt?: string }>('settings/site'),
      runQueryRest<CategoryItem>({
        from: [{ collectionId: 'categories' }],
        limit: 100,
      }),
      runQueryRest<PostItem>({
        from: [{ collectionId: 'posts' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'status' },
            op: 'EQUAL',
            value: { stringValue: 'published' },
          },
        },
        limit: 100,
      }),
      runQueryRest<PageItem>({
        from: [{ collectionId: 'pages' }],
        limit: 50,
      }),
      runQueryRest<BannerAdItem>({
        from: [{ collectionId: 'bannerAds' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'enabled' },
            op: 'EQUAL',
            value: { booleanValue: true },
          },
        },
        limit: 50,
      }),
    ]);

    const sortedPosts = [...posts].sort((a, b) =>
      (b.publishedAt || '').localeCompare(a.publishedAt || '')
    );

    const hasRemoteData = Boolean(
      settingsDoc ||
        categories.length > 0 ||
        sortedPosts.length > 0 ||
        pages.length > 0 ||
        bannerAds.length > 0
    );

    if (!hasRemoteData) {
      return null;
    }

    return {
      seeded: Boolean(settingsDoc),
      hasRemoteData,
      settings: settingsDoc || undefined,
      categories,
      posts: sortedPosts,
      pages,
      bannerAds,
    };
  } catch {
    return null;
  }
}

/**
 * Fetches public Firestore collections with a short server-side TTL cache and
 * in-flight promise coalescing so concurrent layout/page/metadata calls share
 * one round-trip and subsequent navigations respond instantly.
 */
export async function fetchPublicFirestoreState(): Promise<PublicFirestoreState | null> {
  const store = getCacheStore();
  const now = Date.now();
  if (store.publicState && store.publicState.expiresAt > now) {
    return store.publicState.value;
  }
  if (store.inFlightPublicState) {
    return store.inFlightPublicState;
  }

  const requestGen = store.generation;
  const promise = loadPublicFirestoreStateUncached()
    .then((result) => {
      if (store.generation === requestGen && result !== null) {
        store.publicState = {
          value: result,
          expiresAt: Date.now() + PUBLIC_STATE_TTL_MS,
        };
      }
      return result;
    })
    .finally(() => {
      if (store.inFlightPublicState === promise) {
        store.inFlightPublicState = null;
      }
    });

  store.inFlightPublicState = promise;
  return promise;
}

export async function fetchPostCommentsRest(postId: string): Promise<PostComment[]> {
  if (!postId || !/^[a-zA-Z0-9_-]{1,128}$/.test(postId)) {
    return [];
  }
  const store = getCacheStore();
  const now = Date.now();
  const cached = store.comments.get(postId);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }
  const pending = store.inFlightComments.get(postId);
  if (pending) {
    return pending;
  }

  const requestGen = store.generation;
  const promise = (async (): Promise<PostComment[]> => {
    try {
      const url = `${FIRESTORE_BASE}/posts/${encodeURIComponent(postId)}:runQuery?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
      const res = await fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'comments' }],
            orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'ASCENDING' }],
            limit: 50,
          },
        }),
      });
      if (!res.ok) return [];
      const rows = (await res.json()) as Array<{ document?: FirestoreDocument }>;
      const list = rows
        .filter((r) => Boolean(r.document?.fields))
        .map((r) => decodeDocument<PostComment>(r.document!));
      if (store.generation === requestGen) {
        store.comments.set(postId, { value: list, expiresAt: Date.now() + COMMENTS_TTL_MS });
      }
      return list;
    } catch {
      return [];
    }
  })().finally(() => {
    if (store.inFlightComments.get(postId) === promise) {
      store.inFlightComments.delete(postId);
    }
  });

  store.inFlightComments.set(postId, promise);
  return promise;
}
