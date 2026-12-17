export function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  const combined = `${code} ${msg}`;

  if (msg === 'Unauthorized access') {
    return 'Unauthorized access';
  }
  if (combined.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in is currently disabled in Firebase Console. Enable Email/Password under Authentication → Sign-in method.';
  }
  if (
    combined.includes('auth/invalid-credential') ||
    combined.includes('auth/wrong-password') ||
    combined.includes('auth/user-not-found')
  ) {
    return 'Invalid email or password. Verify your administrator credentials in Firebase Authentication and try again.';
  }
  if (combined.includes('auth/invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (combined.includes('auth/too-many-requests')) {
    return 'Too many failed sign-in attempts. Please wait a few minutes or use Forgot password.';
  }
  if (combined.includes('auth/network-request-failed')) {
    return 'Network error while contacting Firebase Authentication. Please check your connection.';
  }
  if (
    combined.includes('auth/id-token-expired') ||
    combined.includes('auth/user-token-expired') ||
    combined.includes('auth/id-token-revoked')
  ) {
    return 'Your administrator session has expired. Please sign in again to continue.';
  }
  return msg || 'Unable to sign in.';
}
