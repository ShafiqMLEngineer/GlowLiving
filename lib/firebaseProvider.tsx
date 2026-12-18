'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  EmailAuthProvider,
  onIdTokenChanged,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, testConnection } from '@/lib/firebase';
import { isConfiguredAdminEmail } from '@/lib/adminConfig';
import {
  isDefinitiveAuthSessionError,
  SessionVerificationVerdict,
} from '@/lib/draftAutosave';

const PROACTIVE_REFRESH_INTERVAL_MS = 40 * 60 * 1000;
const VISIBILITY_REFRESH_STALE_MS = 30 * 60 * 1000;
const MIN_BACKGROUND_SYNC_GAP_MS = 10 * 1000;
const MIN_VISIBILITY_ATTEMPT_GAP_MS = 60 * 1000;

type SessionCookieSyncResult =
  | 'synced'
  | 'cookie_blocked'
  | 'unauthorized'
  | 'forbidden'
  | 'transient';

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  isAdminUser: boolean;
  adminRole: 'admin' | 'user' | null;
  adminCheckLoading: boolean;
  adminAccessError: string | null;
  sessionSynced: boolean;
  sessionExpired: boolean;
  sessionExpiredReason: string | null;
  notifySessionExpired: (reason?: string) => void;
  clearSessionExpired: () => void;
  confirmSessionValidity: (error?: unknown) => Promise<SessionVerificationVerdict>;
  signInWithEmailPassword: (email: string, password: string) => Promise<User>;
  signOutUser: () => Promise<void>;
  sendVerificationEmail: () => Promise<void>;
  reloadCurrentUser: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  updateUserPassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue>({
  user: null,
  authReady: false,
  isAdminUser: false,
  adminRole: null,
  adminCheckLoading: false,
  adminAccessError: null,
  sessionSynced: false,
  sessionExpired: false,
  sessionExpiredReason: null,
  notifySessionExpired: () => {},
  clearSessionExpired: () => {},
  confirmSessionValidity: async () => 'transient',
  signInWithEmailPassword: async () => {
    throw new Error('FirebaseProvider not mounted');
  },
  signOutUser: async () => {},
  sendVerificationEmail: async () => {},
  reloadCurrentUser: async () => {},
  sendPasswordReset: async () => {},
  updateUserPassword: async () => {},
});

class FirebaseErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-lg mx-auto my-12 p-6 rounded-xl bg-white border border-rose-200 text-sm text-[#2B2B2B] shadow-sm">
          <h2 className="font-display text-lg font-semibold text-rose-800 mb-2">
            Something went wrong
          </h2>
          <p className="text-xs text-[#6B6266] mb-4 break-words">{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="px-4 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-medium cursor-pointer"
          >
            Try Again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

async function syncServerSessionCookie(
  idToken: string | null,
  options?: { verifyCookie?: boolean }
): Promise<SessionCookieSyncResult> {
  try {
    if (idToken) {
      const res = await fetch('/api/auth/session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          Authorization: `Bearer ${idToken}`,
        },
        credentials: 'include',
        body: JSON.stringify({ action: 'sync' }),
      });
      if (res.status === 429 || res.status >= 500) {
        return 'transient';
      }
      if (res.status === 401) {
        return 'unauthorized';
      }
      if (res.status === 403) {
        try {
          const errBody = (await res.json()) as { reason?: string };
          if (errBody.reason === 'not_admin' || errBody.reason === 'unverified_email') {
            return 'forbidden';
          }
        } catch {
          // Ignore unreadable body
        }
        return 'transient';
      }
      if (!res.ok) {
        return 'transient';
      }
      if (!options?.verifyCookie) {
        return 'synced';
      }
      const checkRes = await fetch('/api/auth/session', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
      });
      if (checkRes.status === 429 || checkRes.status >= 500) {
        return 'transient';
      }
      if (!checkRes.ok) {
        return 'cookie_blocked';
      }
      const data = (await checkRes.json()) as { authenticated?: boolean; reason?: string };
      if (data.authenticated) return 'synced';
      if (data.reason === 'lookup_failed') return 'transient';
      return 'cookie_blocked';
    }
    await fetch('/api/auth/session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      credentials: 'include',
      body: JSON.stringify({ action: 'logout' }),
    });
    return 'unauthorized';
  } catch {
    return 'transient';
  }
}

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [adminRole, setAdminRole] = useState<'admin' | 'user' | null>(null);
  const [adminCheckLoading, setAdminCheckLoading] = useState(false);
  const [adminAccessError, setAdminAccessError] = useState<string | null>(null);
  const [sessionSynced, setSessionSynced] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [sessionExpiredReason, setSessionExpiredReason] = useState<string | null>(null);

  const preserveAccessErrorRef = useRef<string | null>(null);
  const verifiedUidRef = useRef<string | null>(null);
  const explicitSignOutRef = useRef(false);
  const roleEvalSeqRef = useRef(0);
  const lastTokenSyncAtRef = useRef(0);
  const lastRefreshAttemptAtRef = useRef(0);
  const sessionSyncedRef = useRef(false);
  const inFlightVerifyRef = useRef<Promise<SessionVerificationVerdict> | null>(null);

  const updateSessionSynced = useCallback((next: boolean) => {
    sessionSyncedRef.current = next;
    setSessionSynced((prev) => (prev === next ? prev : next));
  }, []);

  const notifySessionExpired = useCallback((reason?: string) => {
    const nextReason =
      reason || 'Your administrator session has expired. Please sign in again to continue editing.';
    setSessionExpired(true);
    setSessionExpiredReason((prev) => (prev === nextReason ? prev : nextReason));
  }, []);

  const clearSessionExpired = useCallback(() => {
    setSessionExpired(false);
    setSessionExpiredReason(null);
  }, []);

  const confirmSessionValidity = useCallback(
    async (_error?: unknown): Promise<SessionVerificationVerdict> => {
      if (inFlightVerifyRef.current) {
        return inFlightVerifyRef.current;
      }

      const run = (async (): Promise<SessionVerificationVerdict> => {
        try {
          if (typeof auth.authStateReady === 'function') {
            await auth.authStateReady().catch(() => {});
          }
          const current = auth.currentUser;
          if (!current) {
            return 'expired';
          }
          if (!isConfiguredAdminEmail(current.email) || !current.emailVerified) {
            return 'expired';
          }

          lastRefreshAttemptAtRef.current = Date.now();
          let freshToken: string;
          try {
            freshToken = await current.getIdToken(true);
          } catch (err) {
            return isDefinitiveAuthSessionError(err) ? 'expired' : 'transient';
          }

          const syncResult = await syncServerSessionCookie(freshToken, { verifyCookie: false });
          if (syncResult === 'synced' || syncResult === 'cookie_blocked') {
            lastTokenSyncAtRef.current = Date.now();
            if (syncResult === 'synced') {
              updateSessionSynced(true);
            }
            return 'valid';
          }
          if (syncResult === 'unauthorized' || syncResult === 'forbidden') {
            verifiedUidRef.current = null;
            setIsAdminUser(false);
            updateSessionSynced(false);
            return 'expired';
          }
          return 'transient';
        } catch {
          return 'transient';
        }
      })();

      inFlightVerifyRef.current = run;
      try {
        return await run;
      } finally {
        if (inFlightVerifyRef.current === run) {
          inFlightVerifyRef.current = null;
        }
      }
    },
    [updateSessionSynced]
  );

  const evaluateUserRole = useCallback(
    async (nextUser: User | null, options?: { background?: boolean }) => {
      const seq = ++roleEvalSeqRef.current;
      setUser(nextUser);

      if (!nextUser) {
        if (verifiedUidRef.current !== null && !explicitSignOutRef.current) {
          setSessionExpired(true);
          setSessionExpiredReason(
            'Your administrator session has expired. Please sign in again to continue editing.'
          );
        }
        verifiedUidRef.current = null;
        setIsAdminUser(false);
        setAdminRole(null);
        updateSessionSynced(false);
        if (preserveAccessErrorRef.current) {
          setAdminAccessError(preserveAccessErrorRef.current);
          preserveAccessErrorRef.current = null;
        } else {
          setAdminAccessError(null);
        }
        setAdminCheckLoading(false);
        setAuthReady(true);
        return;
      }

      if (!isConfiguredAdminEmail(nextUser.email)) {
        if (verifiedUidRef.current !== null) {
          setSessionExpired(true);
          setSessionExpiredReason(
            'Unauthorized account. Please sign in with the authorized administrator account.'
          );
        }
        verifiedUidRef.current = null;
        preserveAccessErrorRef.current = 'Unauthorized access';
        setIsAdminUser(false);
        setAdminRole(null);
        updateSessionSynced(false);
        setAdminAccessError('Unauthorized access');
        setAdminCheckLoading(false);
        setAuthReady(true);
        await syncServerSessionCookie(null);
        await signOut(auth).catch(() => {});
        return;
      }

      if (!nextUser.emailVerified) {
        if (verifiedUidRef.current !== null) {
          setSessionExpired(true);
          setSessionExpiredReason(
            'Email verification is required before continuing in the administrator dashboard.'
          );
        }
        verifiedUidRef.current = null;
        setIsAdminUser(false);
        setAdminRole(null);
        updateSessionSynced(false);
        setAdminAccessError(
          `Email verification is required for ${nextUser.email || 'this account'}. Click "Send Verification Email", confirm the link in your inbox, then click "I Verified My Email".`
        );
        setAdminCheckLoading(false);
        setAuthReady(true);
        return;
      }

      const isSameVerifiedAdmin = verifiedUidRef.current === nextUser.uid;
      if (!isSameVerifiedAdmin && !options?.background) {
        setAdminCheckLoading(true);
      }
      setAdminAccessError(null);

      try {
        // On background token refreshes for the already-verified admin, refresh the session cookie
        // without unmounting or blocking the active editor UI.
        if (isSameVerifiedAdmin && options?.background) {
          const latestSyncActivity = Math.max(
            lastTokenSyncAtRef.current,
            lastRefreshAttemptAtRef.current
          );
          if (
            sessionSyncedRef.current &&
            Date.now() - latestSyncActivity < MIN_BACKGROUND_SYNC_GAP_MS
          ) {
            return;
          }
          const idToken = await nextUser.getIdToken();
          if (seq !== roleEvalSeqRef.current) return;
          const syncResult = await syncServerSessionCookie(idToken, {
            verifyCookie: !sessionSyncedRef.current,
          });
          if (seq !== roleEvalSeqRef.current) return;
          if (syncResult === 'synced') {
            updateSessionSynced(true);
            lastTokenSyncAtRef.current = Date.now();
          } else if (syncResult === 'cookie_blocked') {
            updateSessionSynced(false);
            lastTokenSyncAtRef.current = Date.now();
          } else if (syncResult === 'unauthorized' || syncResult === 'forbidden') {
            verifiedUidRef.current = null;
            setAdminRole(null);
            setIsAdminUser(false);
            updateSessionSynced(false);
            setSessionExpired(true);
            setSessionExpiredReason(
              'Your administrator session has expired. Please sign in again to continue editing.'
            );
          }
          // On 'transient', preserve current active session state without forcing re-login.
          return;
        }

        const userRef = doc(db, 'users', nextUser.uid);
        const userSnap = await getDoc(userRef);
        if (seq !== roleEvalSeqRef.current) return;

        if (userSnap.exists()) {
          const data = userSnap.data() as { role?: string };
          if (data.role === 'admin') {
            verifiedUidRef.current = nextUser.uid;
            explicitSignOutRef.current = false;
            setAdminRole('admin');
            setIsAdminUser(true);
            setAdminAccessError(null);
            setSessionExpired(false);
            setSessionExpiredReason(null);
            const idToken = await nextUser.getIdToken();
            if (seq !== roleEvalSeqRef.current) return;
            const syncResult = await syncServerSessionCookie(idToken, { verifyCookie: true });
            if (seq !== roleEvalSeqRef.current) return;
            if (syncResult === 'synced') {
              updateSessionSynced(true);
              lastTokenSyncAtRef.current = Date.now();
            } else if (syncResult === 'cookie_blocked') {
              updateSessionSynced(false);
              lastTokenSyncAtRef.current = Date.now();
            } else if (syncResult === 'unauthorized' || syncResult === 'forbidden') {
              updateSessionSynced(false);
            }
            return;
          }
          if (verifiedUidRef.current !== null) {
            setSessionExpired(true);
            setSessionExpiredReason('Administrator access could not be confirmed for this account.');
          }
          verifiedUidRef.current = null;
          preserveAccessErrorRef.current = 'Unauthorized access';
          setAdminRole('user');
          setIsAdminUser(false);
          updateSessionSynced(false);
          setAdminAccessError('Unauthorized access');
          await syncServerSessionCookie(null);
          await signOut(auth).catch(() => {});
          return;
        }

        await setDoc(userRef, {
          uid: nextUser.uid,
          email: (nextUser.email || '').trim().toLowerCase(),
          role: 'admin',
          createdAt: serverTimestamp(),
        });
        const verifiedSnap = await getDoc(userRef);
        if (seq !== roleEvalSeqRef.current) return;
        const verifiedRole = verifiedSnap.exists()
          ? (verifiedSnap.data() as { role?: string }).role
          : null;

        if (verifiedRole === 'admin') {
          verifiedUidRef.current = nextUser.uid;
          explicitSignOutRef.current = false;
          setAdminRole('admin');
          setIsAdminUser(true);
          setAdminAccessError(null);
          setSessionExpired(false);
          setSessionExpiredReason(null);
          const idToken = await nextUser.getIdToken();
          if (seq !== roleEvalSeqRef.current) return;
          const syncResult = await syncServerSessionCookie(idToken, { verifyCookie: true });
          if (seq !== roleEvalSeqRef.current) return;
          if (syncResult === 'synced') {
            updateSessionSynced(true);
            lastTokenSyncAtRef.current = Date.now();
          } else if (syncResult === 'cookie_blocked') {
            updateSessionSynced(false);
            lastTokenSyncAtRef.current = Date.now();
          } else if (syncResult === 'unauthorized' || syncResult === 'forbidden') {
            updateSessionSynced(false);
          }
          return;
        }

        verifiedUidRef.current = null;
        preserveAccessErrorRef.current = 'Unauthorized access';
        setAdminRole('user');
        setIsAdminUser(false);
        updateSessionSynced(false);
        setAdminAccessError('Unauthorized access');
        await syncServerSessionCookie(null);
        await signOut(auth).catch(() => {});
      } catch (err) {
        if (seq !== roleEvalSeqRef.current) return;
        if (isSameVerifiedAdmin && !isDefinitiveAuthSessionError(err)) {
          // Preserve active verified session across transient errors or non-auth failures;
          // Firestore rules still validate auth on every request.
          return;
        }
        if (verifiedUidRef.current !== null && isDefinitiveAuthSessionError(err)) {
          setSessionExpired(true);
          setSessionExpiredReason(
            'Your administrator session expired or could not be verified. Please sign in again to continue.'
          );
        }
        verifiedUidRef.current = null;
        setAdminRole(null);
        setIsAdminUser(false);
        updateSessionSynced(false);
        setAdminAccessError('Could not verify administrator permissions in Firestore.');
      } finally {
        if (seq === roleEvalSeqRef.current) {
          setAdminCheckLoading(false);
          setAuthReady(true);
        }
      }
    },
    [updateSessionSynced]
  );

  useEffect(() => {
    testConnection();
    const unsubscribe = onIdTokenChanged(auth, (nextUser) => {
      const isBackgroundSameAdmin = Boolean(
        nextUser && verifiedUidRef.current && nextUser.uid === verifiedUidRef.current
      );
      void evaluateUserRole(nextUser, { background: isBackgroundSameAdmin });
    });
    return unsubscribe;
  }, [evaluateUserRole]);

  const userUid = user?.uid ?? null;

  // Proactively refresh the Firebase ID token & server session cookie before the 1-hour expiry
  useEffect(() => {
    if (!userUid || !isAdminUser || sessionExpired) return;

    const refreshTokenSilently = async () => {
      const current = auth.currentUser;
      if (!current || current.uid !== userUid) return;
      lastRefreshAttemptAtRef.current = Date.now();
      try {
        const freshToken = await current.getIdToken(true);
        const syncResult = await syncServerSessionCookie(freshToken, {
          verifyCookie: !sessionSyncedRef.current,
        });
        if (syncResult === 'synced') {
          updateSessionSynced(true);
          lastTokenSyncAtRef.current = Date.now();
        } else if (syncResult === 'cookie_blocked') {
          updateSessionSynced(false);
          lastTokenSyncAtRef.current = Date.now();
        } else if (syncResult === 'unauthorized' || syncResult === 'forbidden') {
          verifiedUidRef.current = null;
          setIsAdminUser(false);
          updateSessionSynced(false);
          notifySessionExpired(
            'Your administrator session has expired. Please sign in again to continue editing.'
          );
        }
      } catch (err) {
        if (isDefinitiveAuthSessionError(err)) {
          verifiedUidRef.current = null;
          setIsAdminUser(false);
          updateSessionSynced(false);
          notifySessionExpired(
            'Your administrator session has expired. Please sign in again to continue editing.'
          );
        }
      }
    };

    const intervalId = window.setInterval(() => {
      void refreshTokenSilently();
    }, PROACTIVE_REFRESH_INTERVAL_MS);

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastRefreshAttemptAtRef.current < MIN_VISIBILITY_ATTEMPT_GAP_MS) return;
      if (now - lastTokenSyncAtRef.current > VISIBILITY_REFRESH_STALE_MS) {
        void refreshTokenSilently();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isAdminUser, notifySessionExpired, sessionExpired, updateSessionSynced, userUid]);

  const signInWithEmailPassword = useCallback(
    async (email: string, password: string) => {
      preserveAccessErrorRef.current = null;
      explicitSignOutRef.current = false;
      if (!isConfiguredAdminEmail(email)) {
        throw new Error('Unauthorized access');
      }
      const result = await signInWithEmailAndPassword(auth, email.trim(), password);
      await evaluateUserRole(result.user);
      if (result.user.emailVerified && verifiedUidRef.current !== result.user.uid) {
        throw new Error(preserveAccessErrorRef.current || 'Unauthorized access');
      }
      return result.user;
    },
    [evaluateUserRole]
  );

  const signOutUser = useCallback(async () => {
    explicitSignOutRef.current = true;
    preserveAccessErrorRef.current = null;
    verifiedUidRef.current = null;
    lastTokenSyncAtRef.current = 0;
    lastRefreshAttemptAtRef.current = 0;
    setSessionExpired(false);
    setSessionExpiredReason(null);
    updateSessionSynced(false);
    await syncServerSessionCookie(null);
    await signOut(auth);
  }, [updateSessionSynced]);

  const sendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) {
      throw new Error('Sign in first to send a verification email.');
    }
    await sendEmailVerification(auth.currentUser);
  }, []);

  const reloadCurrentUser = useCallback(async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
    await evaluateUserRole(auth.currentUser);
  }, [evaluateUserRole]);

  const sendPasswordReset = useCallback(async (email: string) => {
    if (!isConfiguredAdminEmail(email)) {
      throw new Error('Unauthorized access');
    }
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const updateUserPassword = useCallback(async (currentPassword: string, newPassword: string) => {
    if (!auth.currentUser || !auth.currentUser.email) {
      throw new Error('Sign in with an email and password account to update your password.');
    }
    const credential = EmailAuthProvider.credential(auth.currentUser.email, currentPassword);
    await reauthenticateWithCredential(auth.currentUser, credential);
    await updatePassword(auth.currentUser, newPassword);
  }, []);

  const contextValue = useMemo<FirebaseContextValue>(
    () => ({
      user,
      authReady,
      isAdminUser,
      adminRole,
      adminCheckLoading,
      adminAccessError,
      sessionSynced,
      sessionExpired,
      sessionExpiredReason,
      notifySessionExpired,
      clearSessionExpired,
      confirmSessionValidity,
      signInWithEmailPassword,
      signOutUser,
      sendVerificationEmail,
      reloadCurrentUser,
      sendPasswordReset,
      updateUserPassword,
    }),
    [
      adminAccessError,
      adminCheckLoading,
      adminRole,
      authReady,
      clearSessionExpired,
      confirmSessionValidity,
      isAdminUser,
      notifySessionExpired,
      reloadCurrentUser,
      sendPasswordReset,
      sendVerificationEmail,
      sessionExpired,
      sessionExpiredReason,
      sessionSynced,
      signInWithEmailPassword,
      signOutUser,
      updateUserPassword,
      user,
    ]
  );

  return (
    <FirebaseErrorBoundary>
      <FirebaseContext.Provider value={contextValue}>
        {children}
      </FirebaseContext.Provider>
    </FirebaseErrorBoundary>
  );
}

export function useFirebase() {
  return useContext(FirebaseContext);
}
