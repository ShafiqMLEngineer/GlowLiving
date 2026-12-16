import React from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import DecorAdminDashboardShell from '@/components/DecorAdminDashboardShell';
import { getAuthenticatedAdminBootstrap } from '@/lib/adminBootstrap';
import { isAuthenticatedServerCookies } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Admin Dashboard | Glow Living Decor',
  robots: { index: false, follow: false },
};

export default async function DecorAdminDashboardPage() {
  const authenticated = await isAuthenticatedServerCookies();
  if (!authenticated) {
    redirect('/decoradmin');
  }

  const initialData = await getAuthenticatedAdminBootstrap();
  return <DecorAdminDashboardShell initialData={initialData} />;
}
