export const DEFAULT_ADMIN_EMAIL = 'zsham433@gmail.com';

const EXTRA_BOOTSTRAP_ADMIN_EMAILS = new Set([
  'sfq433@gmail.com',
  'zsham433@gmail.com',
]);

export function getConfiguredAdminEmail(): string {
  const fromEnv = (
    process.env.NEXT_PUBLIC_ADMIN_EMAIL ||
    (typeof process !== 'undefined' ? process.env.ADMIN_EMAIL : '') ||
    ''
  ).trim();
  return (fromEnv || DEFAULT_ADMIN_EMAIL).toLowerCase();
}

export function isConfiguredAdminEmail(email: string | null | undefined): boolean {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return false;
  return clean === getConfiguredAdminEmail() || EXTRA_BOOTSTRAP_ADMIN_EMAILS.has(clean);
}
