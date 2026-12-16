import { auth } from '@/lib/firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function parseFirestoreErrorInfo(error: unknown): FirestoreErrorInfo | null {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (!raw.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (typeof parsed.error === 'string' && typeof parsed.operationType === 'string') {
      return parsed as FirestoreErrorInfo;
    }
  } catch {
    // Not a JSON-encoded FirestoreErrorInfo
  }
  return null;
}

export function isFirestorePermissionError(error: unknown): boolean {
  const parsed = parseFirestoreErrorInfo(error);
  const text = (parsed?.error || (error instanceof Error ? error.message : String(error || ''))).toLowerCase();
  return (
    text.includes('missing or insufficient permissions') ||
    text.includes('permission-denied') ||
    text.includes('permission_denied') ||
    text.includes('unauthorized access') ||
    text.includes('authentication required')
  );
}

export function getFriendlyFirestoreErrorMessage(
  error: unknown,
  fallback = 'Could not complete the Firestore operation.'
): string {
  const parsed = parseFirestoreErrorInfo(error);
  const rawMessage = parsed?.error || (error instanceof Error ? error.message : String(error || ''));
  const lower = rawMessage.toLowerCase();

  if (
    lower.includes('missing or insufficient permissions') ||
    lower.includes('permission-denied') ||
    lower.includes('permission_denied')
  ) {
    const target = parsed?.path ? ` (${parsed.path})` : '';
    return `Firestore permission denied${target}. Make sure you are signed in with verified admin account zsham433@gmail.com.`;
  }

  if (lower.includes('authentication required') || lower.includes('unauthorized access')) {
    return rawMessage;
  }

  if (lower.includes('email verification')) {
    return rawMessage;
  }

  return rawMessage || fallback;
}
