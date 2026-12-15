import fs from 'fs';
import path from 'path';
import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticatedRequest, verifyOrigin } from '@/lib/auth';

const ALLOWED_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.ico', '.svg']);
const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(req: NextRequest) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  try {
    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'No image file uploaded.' }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'File exceeds 5MB limit.' }, { status: 400 });
    }

    const ext = path.extname(file.name || '').toLowerCase();
    if (!ALLOWED_EXT.has(ext)) {
      return NextResponse.json(
        { error: 'Unsupported image format. Allowed: jpg, jpeg, png, webp, gif, ico, svg.' },
        { status: 400 }
      );
    }

    const baseName =
      path
        .basename(file.name, ext)
        .toLowerCase()
        .replace(/[^a-z0-9-_]/g, '-')
        .replace(/-+/g, '-')
        .slice(0, 48) || 'image';

    const safeFileName = `${baseName}-${Date.now()}${ext}`;
    const uploadDir = path.resolve(process.cwd(), 'public', 'uploads');
    if (!fs.existsSync(uploadDir)) {
      await fs.promises.mkdir(uploadDir, { recursive: true });
    }

    const targetPath = path.resolve(uploadDir, safeFileName);
    if (!targetPath.startsWith(uploadDir + path.sep)) {
      return NextResponse.json({ error: 'Invalid file path.' }, { status: 400 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    await fs.promises.writeFile(targetPath, bytes);

    return NextResponse.json({ ok: true, url: `/uploads/${safeFileName}` }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Image upload failed.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  try {
    const urlPath = (req.nextUrl.searchParams.get('file') || '').trim();
    if (!urlPath.startsWith('/uploads/')) {
      return NextResponse.json(
        { error: 'Only uploaded files inside /uploads/ can be deleted.' },
        { status: 400 }
      );
    }

    const fileName = path.basename(urlPath);
    const uploadDir = path.resolve(process.cwd(), 'public', 'uploads');
    const targetPath = path.resolve(uploadDir, fileName);
    if (!targetPath.startsWith(uploadDir + path.sep)) {
      return NextResponse.json({ error: 'Invalid file path.' }, { status: 400 });
    }

    if (!fs.existsSync(targetPath)) {
      return NextResponse.json({ error: 'File not found.' }, { status: 404 });
    }

    await fs.promises.unlink(targetPath);
    return NextResponse.json({ ok: true, deleted: urlPath });
  } catch {
    return NextResponse.json({ error: 'Failed to delete uploaded image.' }, { status: 500 });
  }
}
