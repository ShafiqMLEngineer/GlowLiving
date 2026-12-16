'use client';

import React, { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { Lock } from 'lucide-react';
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
  const { user, authReady, isAdminUser, adminCheckLoading, signOutUser } = useFirebase();
  const [authToken, setAuthToken] = useState<string | null>(null);

  useEffect(() => {
    if (!authReady || adminCheckLoading) return;
    if (!user || !isAdminUser) {
      void signOutUser().finally(() => {
        router.replace('/decoradmin');
      });
      return;
    }

    let active = true;
    void user.getIdToken().then((token) => {
      if (active) setAuthToken(token);
    });
    return () => {
      active = false;
    };
  }, [adminCheckLoading, authReady, isAdminUser, router, signOutUser, user]);

  const handleServerLogout = useCallback(async () => {
    try {
      await signOutUser();
    } catch {
      // Ignore Firebase sign-out error
    }
    setAuthToken(null);
    router.replace('/decoradmin');
  }, [router, signOutUser]);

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

  return (
    <AdminDashboardClient
      seedData={initialData.seedData}
      initialAdsTxt={initialData.initialAdsTxt}
      localMediaFiles={initialData.localMediaFiles}
      adminMeta={initialData.adminMeta}
      authToken={authToken}
      onServerLogout={handleServerLogout}
    />
  );
}
