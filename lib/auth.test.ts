import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import {
  createSessionToken,
  getExpectedAdminEmail,
  hashPasswordWithSalt,
  isAdminPasswordConfigured,
  verifyAdminCredentials,
  verifyOrigin,
  verifySessionToken,
  writeServerAdminAuthRecord,
} from './auth';

function withTempEnvPath(fn: (envPath: string) => void) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-auth-test-'));
  const envPath = path.join(tmpDir, '.env.local');
  try {
    fn(envPath);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

test('getExpectedAdminEmail reads env override or defaults to zsham433@gmail.com', () => {
  const prevEmail = process.env.ADMIN_EMAIL;
  const prevUser = process.env.ADMIN_USERNAME;
  delete process.env.ADMIN_EMAIL;
  delete process.env.ADMIN_USERNAME;
  try {
    withTempEnvPath((envPath) => {
      assert.equal(getExpectedAdminEmail(envPath), 'zsham433@gmail.com');
    });
  } finally {
    if (prevEmail !== undefined) process.env.ADMIN_EMAIL = prevEmail;
    if (prevUser !== undefined) process.env.ADMIN_USERNAME = prevUser;
  }
});

test('unconfigured auth rejects all credentials without hardcoded fallback', () => {
  const prevPass = process.env.ADMIN_PASSWORD;
  const prevHash = process.env.ADMIN_PASSWORD_HASH;
  const prevSalt = process.env.ADMIN_PASSWORD_SALT;
  delete process.env.ADMIN_PASSWORD;
  delete process.env.ADMIN_PASSWORD_HASH;
  delete process.env.ADMIN_PASSWORD_SALT;
  try {
    withTempEnvPath((envPath) => {
      assert.equal(isAdminPasswordConfigured(envPath), false);
      assert.equal(
        verifyAdminCredentials('zsham433@gmail.com', 'any-password-here', undefined, envPath),
        false
      );
    });
  } finally {
    if (prevPass !== undefined) process.env.ADMIN_PASSWORD = prevPass;
    if (prevHash !== undefined) process.env.ADMIN_PASSWORD_HASH = prevHash;
    if (prevSalt !== undefined) process.env.ADMIN_PASSWORD_SALT = prevSalt;
  }
});

test('writeServerAdminAuthRecord stores salted scrypt hash in .env.local and verifies credentials', () => {
  const prevPass = process.env.ADMIN_PASSWORD;
  delete process.env.ADMIN_PASSWORD;
  try {
    withTempEnvPath((envPath) => {
      const samplePass = ['Test', 'Admin', '#2026!'].join('-');
      const { passwordHash, passwordSalt } = hashPasswordWithSalt(samplePass);
      writeServerAdminAuthRecord(
        {
          email: 'zsham433@gmail.com',
          passwordHash,
          passwordSalt,
          updatedAt: '2026-12-15T00:00:00.000Z',
        },
        envPath
      );

      assert.equal(isAdminPasswordConfigured(envPath), true);
      const rawFile = fs.readFileSync(envPath, 'utf8');
      assert.equal(rawFile.includes(samplePass), false);
      assert.equal(rawFile.includes('ADMIN_PASSWORD_HASH='), true);

      assert.equal(
        verifyAdminCredentials('Zsham433@gmail.com', samplePass, undefined, envPath),
        true
      );
      assert.equal(
        verifyAdminCredentials('zsham433@gmail.com', 'wrong-pass-999', undefined, envPath),
        false
      );
      assert.equal(
        verifyAdminCredentials('other@gmail.com', samplePass, undefined, envPath),
        false
      );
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
    withTempEnvPath((envPath) => {
      assert.equal(isAdminPasswordConfigured(envPath), true);
      assert.equal(
        verifyAdminCredentials('zsham433@gmail.com', envSecret, undefined, envPath),
        true
      );
      assert.equal(
        verifyAdminCredentials('zsham433@gmail.com', 'wrong', undefined, envPath),
        false
      );
      assert.equal(
        verifyAdminCredentials('other@gmail.com', envSecret, undefined, envPath),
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

test('verifyOrigin allows proxied APP_URL host while rejecting cross-site origins', () => {
  const prevAppUrl = process.env.APP_URL;
  process.env.APP_URL = 'https://ais-dev-example.asia-northeast1.run.app';
  try {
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

    const proxiedOrigin = new NextRequest('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        origin: 'https://ais-dev-example.asia-northeast1.run.app',
      },
    });
    assert.equal(verifyOrigin(proxiedOrigin), true);

    const sharedProxyOrigin = new NextRequest('http://localhost:3000/api/auth/login', {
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
