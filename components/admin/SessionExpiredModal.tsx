'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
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
import { isConfiguredAdminEmail } from '@/lib/adminConfig';
import { mapFirebaseAuthError } from '@/lib/authErrors';
import { useFirebase } from '@/lib/firebaseProvider';

interface SessionExpiredModalProps {
  open: boolean;
  defaultEmail: string;
  reason?: string | null;
  hasUnsavedWork?: boolean;
  onReauthenticated?: () => void;
  onSignOut: () => Promise<void> | void;
  /** Optional auth override for automated isolated verification. Defaults to Firebase Email/Password auth. */
  onAuthenticate?: (email: string, password: string) => Promise<void>;
}

export default function SessionExpiredModal({
  open,
  defaultEmail,
  reason,
  hasUnsavedWork = true,
  onReauthenticated,
  onSignOut,
  onAuthenticate,
}: SessionExpiredModalProps) {
  const {
    user,
    signInWithEmailPassword,
    sendVerificationEmail,
    reloadCurrentUser,
    sendPasswordReset,
  } = useFirebase();

  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setPassword('');
      setError(null);
      setInfoNotice(null);
      return;
    }
    if (defaultEmail) {
      setEmail((prev) => prev || defaultEmail);
    }
    const timer = window.setTimeout(() => {
      passwordInputRef.current?.focus({ preventScroll: true });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [defaultEmail, open]);

  if (!open) return null;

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
    if (!isConfiguredAdminEmail(trimmedEmail)) {
      setError('Unauthorized access');
      return;
    }

    setSubmitting(true);
    try {
      if (onAuthenticate) {
        await onAuthenticate(trimmedEmail, password);
      } else {
        await signInWithEmailPassword(trimmedEmail, password);
      }
      setPassword('');
      onReauthenticated?.();
    } catch (err) {
      setError(mapFirebaseAuthError(err) || 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordReset = async () => {
    const trimmed = email.trim();
    if (!trimmed) {
      setError('Enter your administrator email address first to receive a password reset link.');
      return;
    }
    if (!isConfiguredAdminEmail(trimmed)) {
      setError('Unauthorized access');
      return;
    }
    setError(null);
    setInfoNotice(null);
    setResetBusy(true);
    try {
      await sendPasswordReset(trimmed);
      setInfoNotice(`Password reset email sent to ${trimmed}. Check your inbox.`);
    } catch (err) {
      setError(mapFirebaseAuthError(err) || 'Could not send password reset email.');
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
      setInfoNotice(
        'Verification email sent. Confirm the link in your inbox, then click I Verified My Email.'
      );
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
      onReauthenticated?.();
    } catch (err) {
      setError(mapFirebaseAuthError(err) || 'Could not refresh account status.');
    } finally {
      setVerifyBusy(false);
    }
  };

  return (
    <div
      data-testid="session-expired-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-expired-title"
      className="fixed inset-0 z-[100] bg-[#2B2B2B]/45 backdrop-blur-md flex items-center justify-center overflow-y-auto px-5 py-8"
    >
      <div className="my-auto w-full max-w-md bg-white rounded-xl border border-[#2B2B2B]/15 p-7 shadow-[0_20px_50px_rgba(43,43,43,0.22)]">
        <div className="flex items-center gap-2 text-xs text-amber-800 font-semibold mb-2">
          <Lock className="w-4 h-4 shrink-0" />
          <span>Session Expired · Editor Protected</span>
        </div>

        <h2
          id="session-expired-title"
          className="font-display text-2xl font-bold text-[#2B2B2B] mb-2"
        >
          Sign In to Continue
        </h2>

        <p className="text-xs text-[#6B6266] leading-relaxed mb-3">
          {reason || 'Your administrator session has expired. Please sign in again to resume.'}
        </p>

        {hasUnsavedWork && (
          <div className="mb-4 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900 leading-relaxed">
            Your draft and unsaved edits are safely preserved in this browser and will sync
            automatically as soon as you sign back in.
          </div>
        )}

        {error && (
          <div
            data-testid="session-expired-error"
            role="status"
            aria-live="assertive"
            className="mb-4 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800 space-y-2"
          >
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            {user && !user.emailVerified && !onAuthenticate && (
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
              htmlFor="reauth-email-input"
              className="block text-xs font-medium text-[#2B2B2B] mb-1.5"
            >
              Administrator Email
            </label>
            <input
              id="reauth-email-input"
              name="email"
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#2B2B2B]/15 text-sm text-[#2B2B2B] outline-none focus:border-[#8A9A8B]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="reauth-password-input"
                className="block text-xs font-medium text-[#2B2B2B]"
              >
                Password
              </label>
              {!onAuthenticate && (
                <button
                  type="button"
                  disabled={resetBusy}
                  onClick={handlePasswordReset}
                  className="text-[11px] text-[#5E6E5F] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <KeyRound className="w-3 h-3" />
                  <span>{resetBusy ? 'Sending...' : 'Forgot password?'}</span>
                </button>
              )}
            </div>
            <div className="relative">
              <input
                ref={passwordInputRef}
                id="reauth-password-input"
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
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold hover:bg-[#8A9A8B] transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{submitting ? 'Verifying...' : 'Sign In & Resume'}</span>
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-[#2B2B2B]/10 flex items-center justify-between gap-2 text-[11px] text-[#6B6266]">
          <span>Local backup remains saved</span>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="inline-flex items-center gap-1 text-rose-700 hover:underline font-medium cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out &amp; Leave</span>
          </button>
        </div>
      </div>
    </div>
  );
}
