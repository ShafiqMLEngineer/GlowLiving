import React from 'react';
import type { Metadata } from 'next';
import AdminGateShell from '@/components/AdminGateShell';
import { getAuthenticatedAdminBootstrap } from '@/lib/adminBootstrap';
import { isAdminPasswordConfigured, isAuthenticatedServerCookies } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Admin Sign In | Glow Living Decor',
  robots: { index: false, follow: false },
};

export default async function DecorAdminPage() {
  const authenticated = isAuthenticatedServerCookies();
  const passwordConfigured = isAdminPasswordConfigured();
  const initialData = authenticated ? await getAuthenticatedAdminBootstrap() : null;

  return (
    <AdminGateShell
      initialAuthenticated={authenticated}
      initialPasswordConfigured={passwordConfigured}
      initialData={initialData}
    />
  );
}
