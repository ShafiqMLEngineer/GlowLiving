import {
  buildDownloadFilename,
  extensionFromMimeOrUrl,
  getOriginalImageUrl,
} from '@/lib/imageProxyPolicy';

export const WATERMARK_TEXT = 'glowlivingdecor';

interface DownloadWatermarkedOptions {
  src: string;
  originalSrc?: string | null;
  caption?: string;
  alt?: string;
  postTitle?: string;
  index?: number;
}

function resolveFetchableUrl(url: string): string {
  const trimmed = (url || '').trim();
  if (trimmed.startsWith('/images/')) {
    return trimmed;
  }
  if (typeof window !== 'undefined') {
    try {
      const parsed = new URL(trimmed, window.location.origin);
      if (parsed.origin === window.location.origin && parsed.pathname.startsWith('/images/')) {
        return parsed.pathname + parsed.search;
      }
    } catch {
      // Fall through to proxy
    }
  }
  return `/api/image-proxy?url=${encodeURIComponent(trimmed)}`;
}

function loadBitmapFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode the original image.'));
    };
    img.src = objectUrl;
  });
}

function drawWatermark(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const minSide = Math.min(width, height);
  const fontSize = Math.max(14, Math.min(54, Math.round(minSide * 0.036)));
  const marginX = Math.max(14, Math.round(width * 0.028));
  const marginY = Math.max(12, Math.round(height * 0.026));
  const padX = Math.max(10, Math.round(fontSize * 0.55));
  const padY = Math.max(5, Math.round(fontSize * 0.3));

  ctx.save();
  ctx.font = `600 ${fontSize}px 'Poppins', system-ui, -apple-system, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const metrics = ctx.measureText(WATERMARK_TEXT);
  const textWidth = metrics.width;
  const boxWidth = textWidth + padX * 2;
  const boxHeight = fontSize + padY * 2;
  const boxX = Math.max(8, width - marginX - boxWidth);
  const boxY = Math.max(8, height - marginY - boxHeight);
  const radius = Math.max(4, Math.round(fontSize * 0.25));

  // Soft translucent scrim behind watermark so it stays crisp on both light and dark photos
  ctx.fillStyle = 'rgba(24, 24, 24, 0.42)';
  ctx.beginPath();
  ctx.moveTo(boxX + radius, boxY);
  ctx.lineTo(boxX + boxWidth - radius, boxY);
  ctx.quadraticCurveTo(boxX + boxWidth, boxY, boxX + boxWidth, boxY + radius);
  ctx.lineTo(boxX + boxWidth, boxY + boxHeight - radius);
  ctx.quadraticCurveTo(boxX + boxWidth, boxY + boxHeight, boxX + boxWidth - radius, boxY + boxHeight);
  ctx.lineTo(boxX + radius, boxY + boxHeight);
  ctx.quadraticCurveTo(boxX, boxY + boxHeight, boxX, boxY + boxHeight - radius);
  ctx.lineTo(boxX, boxY + radius);
  ctx.quadraticCurveTo(boxX, boxY, boxX + radius, boxY);
  ctx.closePath();
  ctx.fill();

  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = Math.max(2, Math.round(fontSize * 0.14));
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 1;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.fillText(WATERMARK_TEXT, boxX + padX, boxY + boxHeight / 2);
  ctx.restore();
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Could not export the watermarked image.'));
      },
      mimeType,
      quality
    );
  });
}

function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Fetches the full-quality original image, stamps the "glowlivingdecor" watermark
 * at its full natural resolution, and initiates a direct browser download.
 */
export async function downloadWatermarkedImage(options: DownloadWatermarkedOptions): Promise<string> {
  const originalUrl = getOriginalImageUrl(options.src, options.originalSrc);
  if (!originalUrl) {
    throw new Error('This image does not have a valid download address.');
  }

  const fetchUrl = resolveFetchableUrl(originalUrl);
  const response = await fetch(fetchUrl, { method: 'GET', cache: 'force-cache' });
  if (!response.ok) {
    let serverMsg = '';
    try {
      const data = (await response.json()) as { error?: string };
      serverMsg = data.error || '';
    } catch {
      // Ignore non-JSON error
    }
    throw new Error(serverMsg || 'Unable to download this image right now.');
  }

  const sourceBlob = await response.blob();
  const sourceMime = (sourceBlob.type || response.headers.get('content-type') || '').toLowerCase();
  const ext = extensionFromMimeOrUrl(sourceMime, originalUrl);
  const outputMime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';

  const img = await loadBitmapFromBlob(sourceBlob);
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  if (!width || !height) {
    throw new Error('Could not read the dimensions of the original image.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Your browser could not prepare the image canvas.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);
  drawWatermark(ctx, width, height);

  const watermarkedBlob = await canvasToBlob(canvas, outputMime, 0.95);
  const filename = buildDownloadFilename({
    caption: options.caption,
    alt: options.alt,
    postTitle: options.postTitle,
    index: options.index,
    mimeType: outputMime,
    url: originalUrl,
  });

  triggerBrowserDownload(watermarkedBlob, filename);
  return filename;
}
