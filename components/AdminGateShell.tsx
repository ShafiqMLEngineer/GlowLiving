'use client';

import React, { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { AdminBootstrapPayload } from '@/lib/adminBootstrap';
import { useFirebase } from '@/lib/firebaseProvider';

const AdminDashboardClient = dynamic(() => import('@/components/AdminDashboardClient'), {
  ssr: false,
  loading: () => (
    <main className="max-w-md mx-auto px-5 py-16">
      <div className="bg-white rounded-xl p-8 shadow-[0_14px_40px_rgba(43,43,43,0.08)] text-center text-sm text-[#6B6266]">
        Loading editorial studio...
      </div>
    </main>
  ),
});

interface AdminGateShellProps {
  initialAuthenticated: boolean;
  initialData: AdminBootstrapPayload | null;
}

function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  const combined = `${code} ${msg}`;

  if (combined.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in is currently disabled in Firebase Console. Enable Email/Password under Authentication → Sign-in method (or sign in with Google below).';
  }
  if (
    combined.includes('auth/invalid-credential') ||
    combined.includes('auth/wrong-password') ||
    combined.includes('auth/user-not-found')
  ) {
    return 'Invalid email or password. Verify this administrator account exists in Firebase Authentication and try again.';
  }
  if (combined.includes('auth/invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (combined.includes('auth/too-many-requests')) {
    return 'Too many failed sign-in attempts. Please wait a few minutes or reset your password.';
  }
  if (combined.includes('auth/network-request-failed')) {
    return 'Network error while contacting Firebase Authentication. Please check your connection.';
  }
  if (combined.includes('auth/popup-blocked')) {
    return 'Sign-in popup was blocked by your browser. Allow popups for this site and try again.';
  }
  if (combined.includes('auth/unauthorized-domain')) {
    return 'Add this domain under Firebase Console → Authentication → Settings → Authorized domains.';
  }
  if (combined.includes('auth/popup-closed-by-user')) {
    return '';
  }
  return msg || 'Unable to sign in.';
}

export default function AdminGateShell({
  initialAuthenticated,
  initialData,
}: AdminGateShellProps) {
  const router = useRouter();
  const {
    user,
    authReady,
    isAdminUser,
    adminCheckLoading,
    adminAccessError,
    signInWithEmailPassword,
    signInWithGoogle,
    signOutUser,
    sendVerificationEmail,
    reloadCurrentUser,
    sendPasswordReset,
  } = useFirebase();

  const [bootstrapData, setBootstrapData] = useState<AdminBootstrapPayload | null>(initialData);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [loadingBootstrap, setLoadingBootstrap] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  const loadProtectedBootstrap = useCallback(async (token: string | null) => {
    const headers: HeadersInit = {
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch('/api/admin/bootstrap', {
      method: 'GET',
      headers,
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) {
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(payload.error || 'Could not load admin workspace.');
    }
    return (await res.json()) as AdminBootstrapPayload;
  }, []);

  useEffect(() => {
    let active = true;
    if (!authReady) return;

    if (!user || !isAdminUser) {
      setAuthToken(null);
      if (!initialAuthenticated) {
        setBootstrapData(null);
      }
      return;
    }

    const syncAdminWorkspace = async () => {
      setLoadingBootstrap(true);
      try {
        const token = await user.getIdToken();
        if (!active) return;
        setAuthToken(token);
        if (!bootstrapData) {
          const data = await loadProtectedBootstrap(token);
          if (!active) return;
          setBootstrapData(data);
        }
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Could not load admin workspace.');
      } finally {
        if (active) setLoadingBootstrap(false);
      }
    };

    void syncAdminWorkspace();
    return () => {
      active = false;
    };
  }, [authReady, bootstrapData, initialAuthenticated, isAdminUser, loadProtectedBootstrap, user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setInfoNotice(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Please enter both your administrator email address and password.');
      return;
    }

    setSubmitting(true);
    try {
      const signedInUser = await signInWithEmailPassword(trimmedEmail, password);
      setPassword('');
      if (signedInUser.emailVerified) {
        const token = await signedInUser.getIdToken(true);
        setAuthToken(token);
      }
    } catch (err) {
      const mapped = mapFirebaseAuthError(err);
      if (mapped) setError(mapped);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (googleBusy) return;
    setError(null);
    setInfoNotice(null);
    setGoogleBusy(true);
    try {
      const signedInUser = await signInWithGoogle();
      if (signedInUser.emailVerified) {
        const token = await signedInUser.getIdToken(true);
        setAuthToken(token);
      }
    } catch (err) {
      const mapped = mapFirebaseAuthError(err);
      if (mapped) setError(mapped);
    } finally {
      setGoogleBusy(false);
    }
  };

  const handlePasswordReset = async () => {
    const trimmed = email.trim();
    if (!trimmed) {
      setError('Enter your administrator email address first to receive a password reset email.');
      return;
    }
    setError(null);
    setInfoNotice(null);
    setResetBusy(true);
    try {
      await sendPasswordReset(trimmed);
      setInfoNotice(`Password reset email sent to ${trimmed}. Check your inbox.`);
    } catch (err) {
      const mapped = mapFirebaseAuthError(err);
      if (mapped) setError(mapped);
    } finally {
      setResetBusy(false);
    }
  };

  const handleResendVerification = async () => {
    setError(null);
    setInfoNotice(null);
    setVerifyBusy(true);
    try {
      await sendVerificationEmail();
      setInfoNotice('Verification email sent. Confirm the link in your inbox, then click Refresh.');
    } catch (err) {
      setError(mapFirebaseAuthError(err) || 'Could not send verification email.');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleRefreshVerification = async () => {
    setError(null);
    setInfoNotice(null);
    setVerifyBusy(true);
    try {
      await reloadCurrentUser();
    } catch (err) {
      setError(mapFirebaseAuthError(err) || 'Could not refresh account status.');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleServerLogout = useCallback(async () => {
    try {
      await signOutUser();
    } catch {
      // Ignore Firebase sign-out error
    }
    setAuthToken(null);
    setBootstrapData(null);
    setEmail('');
    setPassword('');
    setError(null);
    setInfoNotice(null);
    router.refresh();
  }, [router, signOutUser]);

  if (user && isAdminUser && bootstrapData) {
    return (
      <AdminDashboardClient
        seedData={bootstrapData.seedData}
        initialAdsTxt={bootstrapData.initialAdsTxt}
        localMediaFiles={bootstrapData.localMediaFiles}
        adminMeta={bootstrapData.adminMeta}
        authToken={authToken}
        onServerLogout={handleServerLogout}
      />
    );
  }

  if (!authReady || adminCheckLoading || loadingBootstrap) {
    return (
      <main className="min-h-[72vh] flex items-center justify-center px-5 py-14">
        <div className="w-full max-w-md bg-white rounded-xl border border-[#2B2B2B]/10 p-8 shadow-[0_14px_40px_rgba(43,43,43,0.08)] text-center space-y-2">
          <Lock className="w-5 h-5 mx-auto text-[#5E6E5F]" />
          <p className="text-xs text-[#6B6266]">Verifying administrator session...</p>
        </div>
      </main>
    );
  }

  const displayedError = error || adminAccessError;

  return (
    <main className="min-h-[72vh] flex items-center justify-center px-5 py-14">
      <div className="w-full max-w-md bg-white rounded-xl border border-[#2B2B2B]/10 p-8 shadow-[0_14px_40px_rgba(43,43,43,0.08)]">
        <div className="flex items-center gap-2 text-xs text-[#5E6E5F] font-semibold mb-2">
          <Lock className="w-4 h-4" />
          <span>Glow Living Decor · Protected Admin</span>
        </div>

        <h1 className="font-display text-2xl font-bold text-[#2B2B2B] mb-2">
          Admin Sign In
        </h1>

        <p className="text-xs text-[#6B6266] mb-6 leading-relaxed">
          Sign in with your verified administrator account to open the editorial dashboard.
        </p>

        {displayedError && (
          <div
            data-testid="admin-auth-error"
            role="status"
            aria-live="assertive"
            className="mb-4 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800 space-y-2"
          >
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{displayedError}</span>
            </div>
            {user && !user.emailVerified && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={verifyBusy}
                  onClick={handleResendVerification}
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-rose-200 text-[11px] font-medium text-rose-900 hover:bg-rose-100 cursor-pointer inline-flex items-center gap-1"
                >
                  <MailCheck className="w-3.5 h-3.5" />
                  <span>Send Verification Email</span>
                </button>
                <button
                  type="button"
                  disabled={verifyBusy}
                  onClick={handleRefreshVerification}
                  className="px-2.5 py-1.5 rounded-lg bg-[#2B2B2B] text-white text-[11px] font-medium cursor-pointer inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>I Verified My Email</span>
                </button>
              </div>
            )}
            {user && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={handleServerLogout}
                  className="text-[11px] underline font-medium text-rose-900 inline-flex items-center gap-1 cursor-pointer"
                >
                  <LogOut className="w-3 h-3" />
                  <span>Sign Out ({user.email})</span>
                </button>
              </div>
            )}
          </div>
        )}

        {infoNotice && (
          <div
            role="status"
            className="mb-4 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900"
          >
            {infoNotice}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="admin-email-input"
              className="block text-xs font-medium text-[#2B2B2B] mb-1.5"
            >
              Administrator Email
            </label>
            <input
              id="admin-email-input"
              name="email"
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#2B2B2B]/15 text-sm text-[#2B2B2B] outline-none focus:border-[#8A9A8B]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="admin-password-input"
                className="block text-xs font-medium text-[#2B2B2B]"
              >
                Password
              </label>
              <button
                type="button"
                disabled={resetBusy}
                onClick={handlePasswordReset}
                className="text-[11px] text-[#5E6E5F] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <KeyRound className="w-3 h-3" />
                <span>{resetBusy ? 'Sending...' : 'Reset password'}</span>
              </button>
            </div>
            <div className="relative">
              <input
                id="admin-password-input"
                name="password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-[#2B2B2B]/15 text-sm text-[#2B2B2B] outline-none focus:border-[#8A9A8B]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#6B6266] hover:text-[#2B2B2B] cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || googleBusy}
            className="w-full py-2.5 px-4 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold hover:bg-[#8A9A8B] transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{submitting ? 'Signing in...' : 'Sign In with Email & Password'}</span>
          </button>
        </form>

        <div className="my-4 flex items-center gap-3 text-[11px] text-[#6B6266]">
          <div className="flex-1 h-px bg-[#2B2B2B]/10" />
          <span>or</span>
          <div className="flex-1 h-px bg-[#2B2B2B]/10" />
        </div>

        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={googleBusy || submitting}
          className="w-full py-2.5 px-4 rounded-xl bg-white border border-[#2B2B2B]/15 text-[#2B2B2B] text-xs font-semibold hover:bg-[#FFF0F5] transition-colors cursor-pointer disabled:opacity-50"
        >
          {googleBusy ? 'Connecting Google...' : 'Sign In with Google'}
        </button>

        <div className="mt-6 pt-4 border-t border-[#2B2B2B]/10 flex items-center justify-between text-[11px] text-[#6B6266]">
          <Link
            href="/"
            className="inline-flex items-center gap-1 hover:text-[#2B2B2B] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Site</span>
          </Link>
          <span>Role-verified access</span>
        </div>
      </div>
    </main>
  );
}
