import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import {
  createSessionToken,
  getExpectedAdminEmail,
  isAdminPasswordConfigured,
  setupInitialAdminCredentials,
  verifyAdminCredentials,
  verifyOrigin,
  verifySessionToken,
} from './auth';

function withTempAuthPath(fn: (authPath: string) => void) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-auth-test-'));
  const authPath = path.join(tmpDir, '.admin-auth.json');
  try {
    fn(authPath);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

test('getExpectedAdminEmail defaults to zsham433@gmail.com', () => {
  const prevEmail = process.env.ADMIN_EMAIL;
  const prevUser = process.env.ADMIN_USERNAME;
  delete process.env.ADMIN_EMAIL;
  delete process.env.ADMIN_USERNAME;
  try {
    assert.equal(getExpectedAdminEmail(), 'zsham433@gmail.com');
  } finally {
    if (prevEmail !== undefined) process.env.ADMIN_EMAIL = prevEmail;
    if (prevUser !== undefined) process.env.ADMIN_USERNAME = prevUser;
  }
});

test('unconfigured auth rejects all credentials without hardcoded fallback', () => {
  const prevPass = process.env.ADMIN_PASSWORD;
  delete process.env.ADMIN_PASSWORD;
  try {
    withTempAuthPath((authPath) => {
      assert.equal(isAdminPasswordConfigured(authPath), false);
      assert.equal(
        verifyAdminCredentials('zsham433@gmail.com', 'any-password-here', undefined, authPath),
        false
      );
    });
  } finally {
    if (prevPass !== undefined) process.env.ADMIN_PASSWORD = prevPass;
  }
});

test('setupInitialAdminCredentials enforces email, strength, one-time claim, and scrypt hashing', () => {
  const prevPass = process.env.ADMIN_PASSWORD;
  delete process.env.ADMIN_PASSWORD;
  try {
    withTempAuthPath((authPath) => {
      const wrongEmail = setupInitialAdminCredentials(
        'attacker@example.com',
        'StrongPass1234!',
        authPath
      );
      assert.equal(wrongEmail.ok, false);
      if (!wrongEmail.ok) assert.equal(wrongEmail.status, 403);

      const weakPass = setupInitialAdminCredentials('zsham433@gmail.com', 'short', authPath);
      assert.equal(weakPass.ok, false);
      if (!weakPass.ok) assert.equal(weakPass.status, 400);

      const samplePass = ['Test', 'Admin', '#2026!'].join('-');
      const created = setupInitialAdminCredentials('Zsham433@gmail.com', samplePass, authPath);
      assert.equal(created.ok, true);
      assert.equal(isAdminPasswordConfigured(authPath), true);

      const rawFile = fs.readFileSync(authPath, 'utf8');
      assert.equal(rawFile.includes(samplePass), false);

      assert.equal(
        verifyAdminCredentials('zsham433@gmail.com', samplePass, undefined, authPath),
        true
      );
      assert.equal(
        verifyAdminCredentials('zsham433@gmail.com', 'wrong-pass-999', undefined, authPath),
        false
      );
      assert.equal(
        verifyAdminCredentials('other@gmail.com', samplePass, undefined, authPath),
        false
      );

      const secondAttempt = setupInitialAdminCredentials(
        'zsham433@gmail.com',
        'AnotherStrongPass123!',
        authPath
      );
      assert.equal(secondAttempt.ok, false);
      if (!secondAttempt.ok) assert.equal(secondAttempt.status, 409);
    });
  } finally {
    if (prevPass !== undefined) process.env.ADMIN_PASSWORD = prevPass;
  }
});

test('verifyAdminCredentials validates against ADMIN_PASSWORD env override', () => {
  const prevPass = process.env.ADMIN_PASSWORD;
  const envSecret = ['Env', 'Secret', '2026!'].join('-');
  process.env.ADMIN_PASSWORD = envSecret;
  try {
    withTempAuthPath((authPath) => {
      assert.equal(isAdminPasswordConfigured(authPath), true);
      assert.equal(
        verifyAdminCredentials('zsham433@gmail.com', envSecret, undefined, authPath),
        true
      );
      assert.equal(
        verifyAdminCredentials('zsham433@gmail.com', 'wrong', undefined, authPath),
        false
      );
      assert.equal(
        verifyAdminCredentials('other@gmail.com', envSecret, undefined, authPath),
        false
      );
    });
  } finally {
    if (prevPass !== undefined) process.env.ADMIN_PASSWORD = prevPass;
    else delete process.env.ADMIN_PASSWORD;
  }
});

test('createSessionToken and verifySessionToken reject tampering and foreign emails', () => {
  const token = createSessionToken('zsham433@gmail.com');
  assert.equal(verifySessionToken(token), true);

  const [payload, sig] = token.split('.');
  const tampered = `${payload}.${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`;
  assert.equal(verifySessionToken(tampered), false);

  const wrongUserToken = createSessionToken('someone-else@gmail.com');
  assert.equal(verifySessionToken(wrongUserToken), false);
});

test('verifyOrigin enforces same-host Origin or X-Requested-With header', () => {
  const missingOriginNoHeader = new NextRequest('http://localhost:3000/api/auth/login', {
    method: 'POST',
    headers: { host: 'localhost:3000' },
  });
  assert.equal(verifyOrigin(missingOriginNoHeader), false);

  const withHeader = new NextRequest('http://localhost:3000/api/auth/login', {
    method: 'POST',
    headers: { host: 'localhost:3000', 'x-requested-with': 'XMLHttpRequest' },
  });
  assert.equal(verifyOrigin(withHeader), true);

  const crossOrigin = new NextRequest('http://localhost:3000/api/auth/login', {
    method: 'POST',
    headers: { host: 'localhost:3000', origin: 'https://evil.example' },
  });
  assert.equal(verifyOrigin(crossOrigin), false);

  const sameOrigin = new NextRequest('http://localhost:3000/api/auth/login', {
    method: 'POST',
    headers: { host: 'localhost:3000', origin: 'http://localhost:3000' },
  });
  assert.equal(verifyOrigin(sameOrigin), true);
});
