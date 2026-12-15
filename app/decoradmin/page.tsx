import fs from 'fs';
import path from 'path';
import React from 'react';
import type { Metadata } from 'next';
import AdminDashboardClient from '@/components/AdminDashboardClient';
import { readAdsTxt, readLocalSeedDb } from '@/lib/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Admin Dashboard | Glow Living Decor',
  robots: { index: false, follow: false },
};

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|svg|ico)$/i;

function listPublicMediaDir(dirRelative: string, urlPrefix: string): string[] {
  try {
    const abs = path.resolve(process.cwd(), 'public', dirRelative);
    if (!fs.existsSync(abs)) return [];
    return fs
      .readdirSync(abs)
      .filter((name) => IMAGE_EXT_RE.test(name))
      .map((name) => `${urlPrefix}/${name}`);
  } catch {
    return [];
  }
}

export default async function DecorAdminPage() {
  const seedRaw = await readLocalSeedDb();
  const { adminAuth: _omitAdminAuth, ...safeSeed } = seedRaw;
  const initialAdsTxt = await readAdsTxt();
  const localMediaFiles = Array.from(
    new Set([
      ...listPublicMediaDir('images', '/images'),
      ...listPublicMediaDir('uploads', '/uploads'),
      ...listPublicMediaDir(path.join('assets', 'aistudio'), '/assets/aistudio'),
    ])
  );

  return (
    <AdminDashboardClient
      seedData={safeSeed}
      initialAdsTxt={initialAdsTxt}
      localMediaFiles={localMediaFiles}
    />
  );
}
