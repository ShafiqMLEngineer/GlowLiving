import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import {
  getExpectedAdminEmail,
  isAuthenticatedRequest,
  isValidJwtShape,
  verifyFirebaseIdToken,
  verifyOrigin,
} from './auth';

function fakeJwt(seed = 'headerpayloadsig'): string {
  return `eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.${seed}1234567890abcdef.signature_${seed}`;
}

test('getExpectedAdminEmail reads env override or defaults to zsham433@gmail.com', () => {
  const prevPublic = process.env.NEXT_PUBLIC_ADMIN_EMAIL;
  const prevEmail = process.env.ADMIN_EMAIL;
  delete process.env.NEXT_PUBLIC_ADMIN_EMAIL;
  delete process.env.ADMIN_EMAIL;
  try {
    assert.equal(getExpectedAdminEmail(), 'zsham433@gmail.com');
    process.env.NEXT_PUBLIC_ADMIN_EMAIL = 'Editor@GlowLivingDecor.com';
    assert.equal(getExpectedAdminEmail(), 'editor@glowlivingdecor.com');
  } finally {
    if (prevPublic !== undefined) process.env.NEXT_PUBLIC_ADMIN_EMAIL = prevPublic;
    else delete process.env.NEXT_PUBLIC_ADMIN_EMAIL;
    if (prevEmail !== undefined) process.env.ADMIN_EMAIL = prevEmail;
    else delete process.env.ADMIN_EMAIL;
  }
});

test('isValidJwtShape rejects missing or malformed tokens without calling network', () => {
  assert.equal(isValidJwtShape(''), false);
  assert.equal(isValidJwtShape('not.a.jwt!'), false);
  assert.equal(isValidJwtShape(fakeJwt()), true);
});

test('verifyFirebaseIdToken requires verified email and role == admin in users/{uid}', async () => {
  const token = fakeJwt('admincase');

  const unverifiedFetch = (async () =>
    new Response(
      JSON.stringify({
        users: [{ localId: 'uid-1', email: 'zsham433@gmail.com', emailVerified: false }],
      }),
      { status: 200 }
    )) as unknown as typeof fetch;

  const unverifiedRes = await verifyFirebaseIdToken(token, unverifiedFetch);
  assert.equal(unverifiedRes.ok, false);
  if (!unverifiedRes.ok) assert.equal(unverifiedRes.reason, 'unverified_email');

  const nonAdminRoleFetch = (async (url: string | URL | Request) => {
    const target = String(url);
    if (target.includes('accounts:lookup')) {
      return new Response(
        JSON.stringify({
          users: [{ localId: 'uid-admin', email: 'zsham433@gmail.com', emailVerified: true }],
        }),
        { status: 200 }
      );
    }
    if (target.includes('/users/uid-admin')) {
      return new Response(
        JSON.stringify({
          fields: { role: { stringValue: 'user' } },
        }),
        { status: 200 }
      );
    }
    return new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;

  const nonAdminRoleRes = await verifyFirebaseIdToken(token, nonAdminRoleFetch);
  assert.equal(nonAdminRoleRes.ok, false);
  if (!nonAdminRoleRes.ok) assert.equal(nonAdminRoleRes.reason, 'not_admin');

  const wrongEmailFetch = (async (url: string | URL | Request) => {
    const target = String(url);
    if (target.includes('accounts:lookup')) {
      return new Response(
        JSON.stringify({
          users: [{ localId: 'uid-other', email: 'other@example.com', emailVerified: true }],
        }),
        { status: 200 }
      );
    }
    if (target.includes('/users/uid-other')) {
      return new Response(
        JSON.stringify({
          fields: { role: { stringValue: 'admin' } },
        }),
        { status: 200 }
      );
    }
    return new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;

  const wrongEmailRes = await verifyFirebaseIdToken(token, wrongEmailFetch);
  assert.equal(wrongEmailRes.ok, false);
  if (!wrongEmailRes.ok) assert.equal(wrongEmailRes.reason, 'not_admin');

  const validAdminFetch = (async (url: string | URL | Request) => {
    const target = String(url);
    if (target.includes('accounts:lookup')) {
      return new Response(
        JSON.stringify({
          users: [{ localId: 'uid-admin', email: 'zsham433@gmail.com', emailVerified: true }],
        }),
        { status: 200 }
      );
    }
    if (target.includes('/users/uid-admin')) {
      return new Response(
        JSON.stringify({
          fields: { role: { stringValue: 'admin' } },
        }),
        { status: 200 }
      );
    }
    return new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;

  const validAdminRes = await verifyFirebaseIdToken(token, validAdminFetch);
  assert.equal(validAdminRes.ok, true);
  if (validAdminRes.ok) {
    assert.equal(validAdminRes.uid, 'uid-admin');
    assert.equal(validAdminRes.email, 'zsham433@gmail.com');
    assert.equal(validAdminRes.role, 'admin');
  }
});

test('isAuthenticatedRequest authorizes Bearer token and rejects unauthenticated requests', async () => {
  const unauthedReq = new NextRequest('http://localhost:3000/api/admin/bootstrap');
  assert.equal(await isAuthenticatedRequest(unauthedReq), false);

  const authedReq = new NextRequest('http://localhost:3000/api/admin/bootstrap', {
    headers: { Authorization: `Bearer ${fakeJwt('beareradmin')}` },
  });
  const okFetch = (async (url: string | URL | Request) => {
    const target = String(url);
    if (target.includes('accounts:lookup')) {
      return new Response(
        JSON.stringify({
          users: [{ localId: 'uid-1', email: 'zsham433@gmail.com', emailVerified: true }],
        }),
        { status: 200 }
      );
    }
    return new Response(
      JSON.stringify({ fields: { role: { stringValue: 'admin' } } }),
      { status: 200 }
    );
  }) as unknown as typeof fetch;

  assert.equal(await isAuthenticatedRequest(authedReq, okFetch), true);
});

test('verifyOrigin allows proxied APP_URL host while rejecting cross-site origins', () => {
  const prevAppUrl = process.env.APP_URL;
  process.env.APP_URL = 'https://ais-dev-example.asia-northeast1.run.app';
  try {
    const missingOriginNoHeader = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'POST',
      headers: { host: 'localhost:3000' },
    });
    assert.equal(verifyOrigin(missingOriginNoHeader), false);

    const withHeader = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'POST',
      headers: { host: 'localhost:3000', 'x-requested-with': 'XMLHttpRequest' },
    });
    assert.equal(verifyOrigin(withHeader), true);

    const crossOrigin = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'POST',
      headers: { host: 'localhost:3000', origin: 'https://evil.example' },
    });
    assert.equal(verifyOrigin(crossOrigin), false);

    const proxiedOrigin = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        origin: 'https://ais-dev-example.asia-northeast1.run.app',
      },
    });
    assert.equal(verifyOrigin(proxiedOrigin), true);

    const sharedProxyOrigin = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        origin: 'https://ais-pre-example.asia-northeast1.run.app',
      },
    });
    assert.equal(verifyOrigin(sharedProxyOrigin), true);
  } finally {
    if (prevAppUrl !== undefined) process.env.APP_URL = prevAppUrl;
    else delete process.env.APP_URL;
  }
});

test('verifyFirebaseIdToken returns lookup_failed on transient 429/503 and invalid_token on Firestore 401', async () => {
  const token = fakeJwt('transientcase');

  for (const status of [429, 503]) {
    const idpTransientFetch = (async () =>
      new Response('{"error":{"message":"TEMP"}}', { status })) as unknown as typeof fetch;
    const res = await verifyFirebaseIdToken(token, idpTransientFetch);
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.reason, 'lookup_failed');

    const fsTransientFetch = (async (url: string | URL | Request) => {
      if (String(url).includes('accounts:lookup')) {
        return new Response(
          JSON.stringify({
            users: [{ localId: 'uid-admin', email: 'zsham433@gmail.com', emailVerified: true }],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status });
    }) as unknown as typeof fetch;
    const fsRes = await verifyFirebaseIdToken(token, fsTransientFetch);
    assert.equal(fsRes.ok, false);
    if (!fsRes.ok) assert.equal(fsRes.reason, 'lookup_failed');
  }

  const fsUnauthedFetch = (async (url: string | URL | Request) => {
    if (String(url).includes('accounts:lookup')) {
      return new Response(
        JSON.stringify({
          users: [{ localId: 'uid-admin', email: 'zsham433@gmail.com', emailVerified: true }],
        }),
        { status: 200 }
      );
    }
    return new Response('{}', { status: 401 });
  }) as unknown as typeof fetch;
  const fsUnauthedRes = await verifyFirebaseIdToken(token, fsUnauthedFetch);
  assert.equal(fsUnauthedRes.ok, false);
  if (!fsUnauthedRes.ok) assert.equal(fsUnauthedRes.reason, 'invalid_token');
});
