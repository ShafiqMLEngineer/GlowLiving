import fs from 'fs';
import path from 'path';
import { getExpectedAdminEmail, isEnvPasswordLocked, readServerAdminAuthRecord } from '@/lib/auth';
import { readAdsTxt, readLocalSeedDb } from '@/lib/db';
import { BlogDatabase } from '@/types/blog';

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

export interface AdminBootstrapPayload {
  seedData: BlogDatabase;
  initialAdsTxt: string;
  localMediaFiles: string[];
  adminMeta: {
    email: string;
    envPasswordLocked: boolean;
    passwordUpdatedAt?: string;
  };
}

export async function getAuthenticatedAdminBootstrap(): Promise<AdminBootstrapPayload> {
  const [seedRaw, initialAdsTxt] = await Promise.all([readLocalSeedDb(), readAdsTxt()]);
  const { adminAuth: _omitAdminAuth, ...safeSeed } = seedRaw;
  const localMediaFiles = Array.from(
    new Set([
      ...listPublicMediaDir('images', '/images'),
      ...listPublicMediaDir('uploads', '/uploads'),
      ...listPublicMediaDir(path.join('assets', 'aistudio'), '/assets/aistudio'),
    ])
  );
  const authRecord = readServerAdminAuthRecord();

  return {
    seedData: safeSeed,
    initialAdsTxt,
    localMediaFiles,
    adminMeta: {
      email: getExpectedAdminEmail(),
      envPasswordLocked: isEnvPasswordLocked(),
      passwordUpdatedAt: authRecord?.updatedAt,
    },
  };
}
