import fs from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  ALLOWED_LOCAL_IMAGE_EXTENSIONS,
  MAX_PROXY_IMAGE_BYTES,
  validateProxyImageUrl,
} from '@/lib/imageProxyPolicy';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const PUBLIC_IMAGES_DIR = path.resolve(process.cwd(), 'public', 'images');
const FETCH_TIMEOUT_MS = 12_000;

async function readStreamWithLimit(
  body: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<Buffer | null> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, total);
}

export async function GET(request: NextRequest) {
  const rawUrl = request.nextUrl.searchParams.get('url') || '';
  const validation = validateProxyImageUrl(rawUrl);

  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  // Handle local public/images/* files with strict path confinement and symlink check
  if (validation.kind === 'local') {
    const ext = path.extname(validation.relativePath).toLowerCase();
    const contentType = ALLOWED_LOCAL_IMAGE_EXTENSIONS[ext];
    if (!contentType) {
      return NextResponse.json({ error: 'Unsupported local image type.' }, { status: 400 });
    }

    const candidate = path.resolve(PUBLIC_IMAGES_DIR, validation.relativePath);
    if (!candidate.startsWith(PUBLIC_IMAGES_DIR + path.sep)) {
      return NextResponse.json({ error: 'Invalid local image path.' }, { status: 403 });
    }

    try {
      const [realBase, realTarget] = await Promise.all([
        fs.realpath(PUBLIC_IMAGES_DIR),
        fs.realpath(candidate),
      ]);
      if (!realTarget.startsWith(realBase + path.sep)) {
        return NextResponse.json({ error: 'Invalid local image path.' }, { status: 403 });
      }
      const stat = await fs.stat(realTarget);
      if (!stat.isFile() || stat.size > MAX_PROXY_IMAGE_BYTES) {
        return NextResponse.json({ error: 'Image is unavailable or too large.' }, { status: 400 });
      }
      const buffer = await fs.readFile(realTarget);
      return new NextResponse(buffer, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(buffer.byteLength),
          'Cache-Control': 'public, max-age=3600',
          'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': 'inline',
        },
      });
    } catch {
      return NextResponse.json({ error: 'Image not found.' }, { status: 404 });
    }
  }

  // Handle allowlisted remote HTTPS images (no redirects to unvalidated hosts)
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const upstream = await fetch(validation.url, {
      method: 'GET',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif,*/*;q=0.5',
      },
    });

    if (!upstream.ok || !upstream.body) {
      return NextResponse.json({ error: 'Could not retrieve the original image.' }, { status: 502 });
    }

    const rawContentType = (upstream.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
    if (!ALLOWED_IMAGE_MIME_TYPES.has(rawContentType)) {
      return NextResponse.json({ error: 'Unsupported remote image format.' }, { status: 415 });
    }

    const declaredLen = Number.parseInt(upstream.headers.get('content-length') || '', 10);
    if (Number.isFinite(declaredLen) && declaredLen > MAX_PROXY_IMAGE_BYTES) {
      return NextResponse.json({ error: 'Image exceeds the maximum download size.' }, { status: 413 });
    }

    const buffer = await readStreamWithLimit(upstream.body, MAX_PROXY_IMAGE_BYTES);
    if (!buffer) {
      return NextResponse.json({ error: 'Image exceeds the maximum download size.' }, { status: 413 });
    }

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': rawContentType === 'image/jpg' ? 'image/jpeg' : rawContentType,
        'Content-Length': String(buffer.byteLength),
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Could not fetch the original image.' }, { status: 502 });
  } finally {
    clearTimeout(timeout);
  }
}
