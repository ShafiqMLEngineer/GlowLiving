'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { Lock } from 'lucide-react';
import SessionExpiredModal from '@/components/admin/SessionExpiredModal';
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

interface DecorAdminDashboardShellProps {
  initialData: AdminBootstrapPayload;
}

export default function DecorAdminDashboardShell({ initialData }: DecorAdminDashboardShellProps) {
  const router = useRouter();
  const {
    user,
    authReady,
    isAdminUser,
    adminCheckLoading,
    adminAccessError,
    sessionExpired,
    sessionExpiredReason,
    clearSessionExpired,
    signOutUser,
  } = useFirebase();

  const [authToken, setAuthToken] = useState<string | null>(null);
  const [hasAuthenticatedOnce, setHasAuthenticatedOnce] = useState(false);
  const [manualSessionReason, setManualSessionReason] = useState<string | null>(null);
  const [lastKnownEmail, setLastKnownEmail] = useState(initialData.adminMeta.email);
  const explicitLogoutRef = useRef(false);

  useEffect(() => {
    if (!authReady || adminCheckLoading) return;

    if (user && isAdminUser) {
      explicitLogoutRef.current = false;
      setHasAuthenticatedOnce(true);
      if (user.email) setLastKnownEmail(user.email);

      let active = true;
      void user
        .getIdToken()
        .then((token) => {
          if (active) setAuthToken(token);
        })
        .catch(() => {
          // Ignore token fetch errors here; handled by FirebaseProvider or autosave
        });
      return () => {
        active = false;
      };
    }

    // Only redirect away if the admin has never authenticated in this mount (or explicitly logged out).
    // Once authenticated, keep the dashboard mounted underneath SessionExpiredModal so active edits
    // are never lost.
    if (!hasAuthenticatedOnce && !explicitLogoutRef.current) {
      void signOutUser().finally(() => {
        router.replace('/decoradmin');
      });
    }
  }, [adminCheckLoading, authReady, hasAuthenticatedOnce, isAdminUser, router, signOutUser, user]);

  const handleSessionExpired = useCallback((reason?: string) => {
    const nextReason =
      reason || 'Your administrator session has expired. Please sign in again to continue editing.';
    setManualSessionReason((prev) => (prev === nextReason ? prev : nextReason));
  }, []);

  const handleReauthenticated = useCallback(() => {
    setManualSessionReason(null);
    clearSessionExpired();
  }, [clearSessionExpired]);

  const handleServerLogout = useCallback(async () => {
    explicitLogoutRef.current = true;
    setManualSessionReason(null);
    setHasAuthenticatedOnce(false);
    try {
      await signOutUser();
    } catch {
      // Ignore Firebase sign-out error
    }
    setAuthToken(null);
    router.replace('/decoradmin');
  }, [router, signOutUser]);

  if (!hasAuthenticatedOnce) {
    if (!authReady || adminCheckLoading || !user || !isAdminUser) {
      return (
        <main className="min-h-[72vh] flex items-center justify-center px-5 py-14">
          <div className="w-full max-w-md bg-white rounded-xl border border-[#2B2B2B]/10 p-8 shadow-[0_14px_40px_rgba(43,43,43,0.08)] text-center space-y-2">
            <Lock className="w-5 h-5 mx-auto text-[#5E6E5F]" />
            <p className="text-xs text-[#6B6266]">Verifying administrator session...</p>
          </div>
        </main>
      );
    }
  }

  const sessionLocked =
    Boolean(manualSessionReason) ||
    sessionExpired ||
    (!adminCheckLoading && (!user || !isAdminUser));

  return (
    <>
      <div
        className={sessionLocked ? 'pointer-events-none select-none' : undefined}
        aria-hidden={sessionLocked || undefined}
      >
        <AdminDashboardClient
          seedData={initialData.seedData}
          initialAdsTxt={initialData.initialAdsTxt}
          localMediaFiles={initialData.localMediaFiles}
          adminMeta={initialData.adminMeta}
          authToken={authToken}
          sessionLocked={sessionLocked}
          onSessionExpired={handleSessionExpired}
          onServerLogout={handleServerLogout}
        />
      </div>
      <SessionExpiredModal
        open={sessionLocked}
        defaultEmail={user?.email || lastKnownEmail || initialData.adminMeta.email}
        reason={manualSessionReason || sessionExpiredReason || adminAccessError}
        onReauthenticated={handleReauthenticated}
        onSignOut={handleServerLogout}
      />
    </>
  );
}
