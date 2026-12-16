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

const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;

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

async function getDocRest<T>(docPath: string): Promise<T | null> {
  const url = `${FIRESTORE_BASE}/${docPath}?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (res.status === 404 || !res.ok) return null;
  const data = (await res.json()) as FirestoreDocument;
  if (!data.fields) return null;
  return decodeDocument<T>(data);
}

async function runQueryRest<T>(structuredQuery: Record<string, unknown>): Promise<T[]> {
  const url = `${FIRESTORE_BASE}:runQuery?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery }),
    cache: 'no-store',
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

export async function fetchPublicFirestoreState(): Promise<{
  seeded: boolean;
  hasRemoteData: boolean;
  settings?: SiteSettings & { adsTxt?: string };
  categories: CategoryItem[];
  posts: PostItem[];
  pages: PageItem[];
  bannerAds: BannerAdItem[];
} | null> {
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

export async function fetchPostCommentsRest(postId: string): Promise<PostComment[]> {
  try {
    const url = `${FIRESTORE_BASE}/posts/${encodeURIComponent(postId)}:runQuery?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'comments' }],
          orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'ASCENDING' }],
          limit: 50,
        },
      }),
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{ document?: FirestoreDocument }>;
    return rows
      .filter((r) => Boolean(r.document?.fields))
      .map((r) => decodeDocument<PostComment>(r.document!));
  } catch {
    return [];
  }
}
