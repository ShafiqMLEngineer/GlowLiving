import { redirect } from 'next/navigation';
import { isAuthenticatedServerCookies } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function DecorAdminCatchAllPage() {
  const authenticated = await isAuthenticatedServerCookies();
  if (!authenticated) {
    redirect('/decoradmin');
  }
  redirect('/decoradmin/dashboard');
}
