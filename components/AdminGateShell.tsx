'use client';

import React, { useCallback, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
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
  initialPasswordConfigured: boolean;
  initialData: AdminBootstrapPayload | null;
}

export default function AdminGateShell({
  initialAuthenticated,
  initialPasswordConfigured,
  initialData,
}: AdminGateShellProps) {
  const router = useRouter();
  const { signOutUser } = useFirebase();

  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [passwordConfigured, setPasswordConfigured] = useState(initialPasswordConfigured);
  const [bootstrapData, setBootstrapData] = useState<AdminBootstrapPayload | null>(initialData);
  const [authToken, setAuthToken] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Please enter both your email address and password.');
      return;
    }

    if (!passwordConfigured) {
      if (password.length < 10) {
        setError('Please choose a password with at least 10 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = passwordConfigured ? '/api/auth/login' : '/api/auth/setup';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'include',
        body: JSON.stringify({ email: trimmedEmail, password }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        error?: string;
      };

      if (!res.ok || !payload.token) {
        setError(payload.error || 'Authentication failed.');
        return;
      }

      const token = payload.token;
      const data = await loadProtectedBootstrap(token);
      setAuthToken(token);
      setPasswordConfigured(true);
      setBootstrapData(data);
      setAuthenticated(true);
      setPassword('');
      setConfirmPassword('');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleServerLogout = useCallback(async () => {
    try {
      await fetch('/api/auth/session', {
        method: 'POST',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'include',
      });
    } catch {
      // Ignore network error during logout cleanup
    }
    try {
      await signOutUser();
    } catch {
      // Ignore Firebase sign-out error
    }
    setAuthToken(null);
    setBootstrapData(null);
    setAuthenticated(false);
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    router.refresh();
  }, [router, signOutUser]);

  if (authenticated && bootstrapData) {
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

  return (
    <main className="min-h-[72vh] flex items-center justify-center px-5 py-14">
      <div className="w-full max-w-md bg-white rounded-xl border border-[#2B2B2B]/10 p-8 shadow-[0_14px_40px_rgba(43,43,43,0.08)]">
        <div className="flex items-center gap-2 text-xs text-[#5E6E5F] font-semibold mb-2">
          {passwordConfigured ? (
            <Lock className="w-4 h-4" />
          ) : (
            <KeyRound className="w-4 h-4" />
          )}
          <span>Glow Living Decor · Protected Admin</span>
        </div>

        <h1 className="font-display text-2xl font-bold text-[#2B2B2B] mb-2">
          {passwordConfigured ? 'Admin Sign In' : 'Activate Admin Credentials'}
        </h1>

        <p className="text-xs text-[#6B6266] mb-6 leading-relaxed">
          {passwordConfigured
            ? 'Enter your authorized administrator email and password to access the editorial dashboard.'
            : 'No admin password is active on this server yet. Enter your authorized administrator email and choose a password (10+ characters) to lock this dashboard.'}
        </p>

        {error && (
          <div
            data-testid="admin-auth-error"
            role="status"
            aria-live="assertive"
            className="mb-4 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800"
          >
            {error}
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
            <label
              htmlFor="admin-password-input"
              className="block text-xs font-medium text-[#2B2B2B] mb-1.5"
            >
              {passwordConfigured ? 'Password' : 'Create Admin Password'}
            </label>
            <div className="relative">
              <input
                id="admin-password-input"
                name="password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={passwordConfigured ? undefined : 10}
                autoComplete={passwordConfigured ? 'current-password' : 'new-password'}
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

          {!passwordConfigured && (
            <div>
              <label
                htmlFor="admin-confirm-password-input"
                className="block text-xs font-medium text-[#2B2B2B] mb-1.5"
              >
                Confirm Password
              </label>
              <input
                id="admin-confirm-password-input"
                name="confirmPassword"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={10}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#2B2B2B]/15 text-sm text-[#2B2B2B] outline-none focus:border-[#8A9A8B]"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold hover:bg-[#8A9A8B] transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>
              {submitting
                ? 'Verifying...'
                : passwordConfigured
                  ? 'Sign In to Admin'
                  : 'Set Password & Unlock Admin'}
            </span>
          </button>
        </form>

        <div className="mt-6 pt-4 border-t border-[#2B2B2B]/10 flex items-center justify-between text-[11px] text-[#6B6266]">
          <Link
            href="/"
            className="inline-flex items-center gap-1 hover:text-[#2B2B2B] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Site</span>
          </Link>
          <span>Server-verified access</span>
        </div>
      </div>
    </main>
  );
}
