'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Lock,
  RotateCcw,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  buildFigureStyle,
  buildResponsiveImageStyle,
  clampImageDimension,
  computeResizedDimensions,
  ImageAlignment,
  MAX_IMAGE_DIM_PX,
  MIN_IMAGE_DIM_PX,
  ResizeCorner,
} from '@/lib/editorUtils';
import { isSafeUrl } from '@/lib/sanitize';

export interface SelectedImageMeta {
  width: number;
  height: number;
  naturalWidth: number;
  naturalHeight: number;
  align: ImageAlignment;
  alt: string;
  caption: string;
  originalSrc: string;
}

export function ensureOriginalSrc(img: HTMLImageElement): string {
  const existing = (img.getAttribute('data-original-src') || '').trim();
  if (existing && isSafeUrl(existing)) {
    return existing;
  }
  const rawSrc = (img.getAttribute('src') || img.src || '').trim();
  if (rawSrc && isSafeUrl(rawSrc) && !/^(mailto:|tel:)/i.test(rawSrc)) {
    img.setAttribute('data-original-src', rawSrc);
    return rawSrc;
  }
  return rawSrc;
}

export function readImageMeta(img: HTMLImageElement): SelectedImageMeta {
  const figure = img.parentElement?.tagName === 'FIGURE' ? img.parentElement : null;
  const figcaption = figure?.querySelector('figcaption') || null;
  const rect = img.getBoundingClientRect();
  const attrW = Number.parseInt(img.getAttribute('width') || '', 10);
  const attrH = Number.parseInt(img.getAttribute('height') || '', 10);
  const naturalWidth = img.naturalWidth || (rect.width > 0 ? Math.round(rect.width) : 600);
  const naturalHeight = img.naturalHeight || (rect.height > 0 ? Math.round(rect.height) : 400);

  const renderedW = rect.width > 0 ? Math.round(rect.width) : attrW || naturalWidth;
  const renderedH = rect.height > 0 ? Math.round(rect.height) : attrH || naturalHeight;

  const rawAlign = (
    figure?.getAttribute('data-align') ||
    img.getAttribute('data-align') ||
    'center'
  ).toLowerCase();
  const align: ImageAlignment =
    rawAlign === 'left' || rawAlign === 'right' ? rawAlign : 'center';

  return {
    width: Math.max(1, renderedW),
    height: Math.max(1, renderedH),
    naturalWidth,
    naturalHeight,
    align,
    alt: img.getAttribute('alt') || '',
    caption: figcaption?.textContent || '',
    originalSrc: ensureOriginalSrc(img),
  };
}

export function applyImageLayout(
  img: HTMLImageElement,
  params: { width: number; height: number; align: ImageAlignment }
) {
  const width = clampImageDimension(params.width);
  const height = clampImageDimension(params.height);
  ensureOriginalSrc(img);
  img.setAttribute('width', String(width));
  img.setAttribute('height', String(height));
  img.setAttribute('data-align', params.align);

  const figure = img.parentElement?.tagName === 'FIGURE' ? img.parentElement : null;
  if (figure) {
    figure.className = 'bb-image-figure';
    figure.setAttribute('data-align', params.align);
    figure.setAttribute('style', buildFigureStyle(width, params.align));
    img.setAttribute('style', buildResponsiveImageStyle({ width, height, insideFigure: true }));
    img.className = 'rounded-xl block w-full max-w-full h-auto';
  } else {
    img.setAttribute(
      'style',
      buildResponsiveImageStyle({ width, height, align: params.align, insideFigure: false })
    );
    img.className = 'rounded-xl my-3 max-w-full h-auto';
  }
}

export function updateImageCaptionDom(
  img: HTMLImageElement,
  captionText: string,
  meta: { width: number; height: number; align: ImageAlignment }
) {
  const trimmed = captionText.trim();
  const existingFigure = img.parentElement?.tagName === 'FIGURE' ? img.parentElement : null;

  if (!trimmed) {
    if (existingFigure && existingFigure.parentNode) {
      const parent = existingFigure.parentNode;
      parent.insertBefore(img, existingFigure);
      parent.removeChild(existingFigure);
    }
    applyImageLayout(img, meta);
    return;
  }

  let figure = existingFigure;
  if (!figure && img.parentNode) {
    figure = document.createElement('figure');
    figure.className = 'bb-image-figure';
    const parent = img.parentNode;
    // If image sits alone inside a <p>, replace that <p> so HTML stays valid (<figure> cannot live inside <p>)
    if (
      parent instanceof HTMLElement &&
      parent.tagName === 'P' &&
      parent.parentNode &&
      (parent.textContent || '').trim() === ''
    ) {
      parent.parentNode.insertBefore(figure, parent);
      figure.appendChild(img);
      parent.parentNode.removeChild(parent);
    } else {
      parent.insertBefore(figure, img);
      figure.appendChild(img);
    }
  }

  if (figure) {
    let figcaption = figure.querySelector('figcaption');
    if (!figcaption) {
      figcaption = document.createElement('figcaption');
      figure.appendChild(figcaption);
    }
    figcaption.textContent = captionText;
    applyImageLayout(img, meta);
  }
}

interface ImageResizeOverlayProps {
  selectedImg: HTMLImageElement | null;
  stageRef: React.RefObject<HTMLDivElement>;
  editorRef: React.RefObject<HTMLDivElement>;
  lockAspect: boolean;
  revision: number;
  onResizeCommit: (meta: SelectedImageMeta) => void;
  onResizePreview: (width: number, height: number) => void;
}

const CORNERS: { id: ResizeCorner; label: string; posClass: string; cursorClass: string }[] = [
  { id: 'nw', label: 'Resize image from top-left corner', posClass: '-top-1.5 -left-1.5', cursorClass: 'cursor-nwse-resize' },
  { id: 'ne', label: 'Resize image from top-right corner', posClass: '-top-1.5 -right-1.5', cursorClass: 'cursor-nesw-resize' },
  { id: 'sw', label: 'Resize image from bottom-left corner', posClass: '-bottom-1.5 -left-1.5', cursorClass: 'cursor-nesw-resize' },
  { id: 'se', label: 'Resize image from bottom-right corner', posClass: '-bottom-1.5 -right-1.5', cursorClass: 'cursor-nwse-resize' },
];

export function ImageResizeOverlay({
  selectedImg,
  stageRef,
  editorRef,
  lockAspect,
  revision,
  onResizeCommit,
  onResizePreview,
}: ImageResizeOverlayProps) {
  const [box, setBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const [dragSize, setDragSize] = useState<{ width: number; height: number } | null>(null);

  const measure = useCallback(() => {
    if (!selectedImg || !stageRef.current || !selectedImg.isConnected) {
      setBox(null);
      return;
    }
    const imgRect = selectedImg.getBoundingClientRect();
    const stageRect = stageRef.current.getBoundingClientRect();
    if (imgRect.width <= 0 || imgRect.height <= 0) {
      setBox(null);
      return;
    }
    setBox({
      top: imgRect.top - stageRect.top,
      left: imgRect.left - stageRect.left,
      width: imgRect.width,
      height: imgRect.height,
    });
  }, [selectedImg, stageRef]);

  useEffect(() => {
    measure();
    if (!selectedImg) return;

    const onWinResize = () => measure();
    window.addEventListener('resize', onWinResize);
    selectedImg.addEventListener('load', onWinResize);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(selectedImg);
      if (editorRef.current) ro.observe(editorRef.current);
    }

    return () => {
      window.removeEventListener('resize', onWinResize);
      selectedImg.removeEventListener('load', onWinResize);
      ro?.disconnect();
    };
  }, [selectedImg, editorRef, revision, measure]);

  if (!selectedImg || !box) return null;

  const startDrag = (corner: ResizeCorner, e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();

    const handle = e.currentTarget;
    if (typeof handle.setPointerCapture === 'function') {
      try {
        handle.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported in synthetic events
      }
    }

    const meta = readImageMeta(selectedImg);
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = box.width;
    const startH = box.height;
    const editorInnerWidth = editorRef.current
      ? Math.max(200, Math.round(editorRef.current.clientWidth - 32))
      : 720;

    let latestW = Math.round(startW);
    let latestH = Math.round(startH);
    setDragSize({ width: latestW, height: latestH });

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      const next = computeResizedDimensions({
        startW,
        startH,
        dx,
        dy,
        corner,
        lockAspect: moveEvent.shiftKey ? !lockAspect : lockAspect,
        maxW: editorInnerWidth,
      });
      latestW = next.width;
      latestH = next.height;
      applyImageLayout(selectedImg, { width: latestW, height: latestH, align: meta.align });
      setDragSize({ width: latestW, height: latestH });
      onResizePreview(latestW, latestH);
      measure();
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setDragSize(null);
      measure();
      onResizeCommit(readImageMeta(selectedImg));
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  return (
    <div
      data-testid="image-resize-overlay"
      aria-hidden="false"
      style={{
        top: `${box.top}px`,
        left: `${box.left}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
      }}
      className="pointer-events-none absolute z-10 rounded-xl ring-2 ring-[#5E6E5F] ring-offset-1"
    >
      {CORNERS.map((corner) => (
        <button
          key={corner.id}
          type="button"
          data-testid={`resize-handle-${corner.id}`}
          aria-label={corner.label}
          title={corner.label}
          onPointerDown={(e) => startDrag(corner.id, e)}
          onMouseDown={(e) => e.preventDefault()}
          className={`pointer-events-auto absolute ${corner.posClass} ${corner.cursorClass} w-3.5 h-3.5 rounded-sm bg-white border-2 border-[#2B2B2B] shadow-sm hover:scale-110 transition-transform touch-none`}
        />
      ))}

      {dragSize && (
        <div className="absolute -bottom-7 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-[#2B2B2B] text-white text-[10px] font-medium tabular-nums whitespace-nowrap shadow">
          {dragSize.width} × {dragSize.height} px
        </div>
      )}
    </div>
  );
}

interface ImageInspectorBarProps {
  meta: SelectedImageMeta;
  editorWidth: number;
  lockAspect: boolean;
  onToggleLock: () => void;
  onChangeDimensions: (width: number, height: number) => void;
  onChangeAlign: (align: ImageAlignment) => void;
  onChangeAlt: (alt: string) => void;
  onChangeCaption: (caption: string) => void;
  onResetSize: () => void;
  onDelete: () => void;
  onClose: () => void;
}

export function ImageInspectorBar({
  meta,
  editorWidth,
  lockAspect,
  onToggleLock,
  onChangeDimensions,
  onChangeAlign,
  onChangeAlt,
  onChangeCaption,
  onResetSize,
  onDelete,
  onClose,
}: ImageInspectorBarProps) {
  const [widthInput, setWidthInput] = useState(String(meta.width));
  const [heightInput, setHeightInput] = useState(String(meta.height));

  useEffect(() => {
    setWidthInput(String(meta.width));
    setHeightInput(String(meta.height));
  }, [meta.width, meta.height]);

  const aspect =
    meta.naturalWidth > 0 && meta.naturalHeight > 0
      ? meta.naturalWidth / meta.naturalHeight
      : meta.width / Math.max(1, meta.height);

  const commitWidth = (raw: string) => {
    setWidthInput(raw);
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < MIN_IMAGE_DIM_PX) return;
    const w = clampImageDimension(parsed);
    const h = lockAspect ? clampImageDimension(Math.round(w / aspect)) : meta.height;
    setHeightInput(String(h));
    onChangeDimensions(w, h);
  };

  const commitHeight = (raw: string) => {
    setHeightInput(raw);
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < MIN_IMAGE_DIM_PX) return;
    const h = clampImageDimension(parsed);
    const w = lockAspect ? clampImageDimension(Math.round(h * aspect)) : meta.width;
    setWidthInput(String(w));
    onChangeDimensions(w, h);
  };

  const applyPercent = (pct: number) => {
    const baseWidth = Math.max(240, editorWidth || 680);
    const w = clampImageDimension(Math.round((baseWidth * pct) / 100));
    const h = clampImageDimension(Math.round(w / aspect));
    onChangeDimensions(w, h);
  };

  return (
    <div
      data-testid="image-inspector-bar"
      className="px-3 py-2 bg-[#FFF0F5]/80 border-b border-[#2B2B2B]/12 text-xs space-y-2 relative z-10"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-[#2B2B2B] text-[11px]">Image Settings</span>

        <div className="flex items-center gap-1">
          <label htmlFor="rte-img-w" className="text-[11px] text-[#6B6266]">
            W
          </label>
          <input
            id="rte-img-w"
            type="number"
            min={MIN_IMAGE_DIM_PX}
            max={MAX_IMAGE_DIM_PX}
            value={widthInput}
            onChange={(e) => commitWidth(e.target.value)}
            onBlur={() => setWidthInput(String(meta.width))}
            aria-label="Image width in pixels"
            className="w-16 px-1.5 py-1 rounded border border-[#2B2B2B]/15 bg-white text-[11px] tabular-nums outline-none focus:border-[#8A9A8B]"
          />
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onToggleLock}
            aria-label={lockAspect ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
            aria-pressed={lockAspect}
            title={lockAspect ? 'Aspect ratio locked (click to unlock)' : 'Aspect ratio unlocked'}
            className={`p-1 rounded border cursor-pointer ${
              lockAspect
                ? 'bg-[#2B2B2B] text-white border-[#2B2B2B]'
                : 'bg-white text-[#2B2B2B] border-[#2B2B2B]/15 hover:bg-[#FFF0F5]'
            }`}
          >
            {lockAspect ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
          </button>
          <label htmlFor="rte-img-h" className="text-[11px] text-[#6B6266]">
            H
          </label>
          <input
            id="rte-img-h"
            type="number"
            min={MIN_IMAGE_DIM_PX}
            max={MAX_IMAGE_DIM_PX}
            value={heightInput}
            onChange={(e) => commitHeight(e.target.value)}
            onBlur={() => setHeightInput(String(meta.height))}
            aria-label="Image height in pixels"
            className="w-16 px-1.5 py-1 rounded border border-[#2B2B2B]/15 bg-white text-[11px] tabular-nums outline-none focus:border-[#8A9A8B]"
          />
          <span className="text-[10px] text-[#6B6266]">px</span>
        </div>

        <div className="h-4 w-px bg-[#2B2B2B]/12 hidden sm:block" aria-hidden="true" />

        <div className="flex items-center gap-0.5" role="group" aria-label="Image size presets">
          {[25, 50, 75, 100].map((pct) => (
            <button
              key={pct}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyPercent(pct)}
              className="px-1.5 py-1 rounded text-[11px] bg-white border border-[#2B2B2B]/12 hover:bg-[#FCE4EC]/60 cursor-pointer tabular-nums"
              title={`Set width to ${pct}% of content area`}
            >
              {pct}%
            </button>
          ))}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onResetSize}
            aria-label="Reset image to original size"
            title="Reset to original size"
            className="p-1 rounded bg-white border border-[#2B2B2B]/12 hover:bg-[#FCE4EC]/60 cursor-pointer ml-0.5"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>

        <div className="h-4 w-px bg-[#2B2B2B]/12 hidden sm:block" aria-hidden="true" />

        <div className="flex items-center gap-0.5" role="group" aria-label="Image alignment">
          {(
            [
              { id: 'left', icon: AlignLeft, label: 'Align image left' },
              { id: 'center', icon: AlignCenter, label: 'Align image center' },
              { id: 'right', icon: AlignRight, label: 'Align image right' },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = meta.align === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onChangeAlign(item.id)}
                aria-label={item.label}
                aria-pressed={active}
                title={item.label}
                className={`p-1 rounded border cursor-pointer ${
                  active
                    ? 'bg-[#2B2B2B] text-white border-[#2B2B2B]'
                    : 'bg-white text-[#2B2B2B] border-[#2B2B2B]/12 hover:bg-[#FCE4EC]/60'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            );
          })}
        </div>

        <div className="ml-auto flex items-center gap-1">
          <span className="text-[10px] text-[#6B6266] tabular-nums hidden md:inline">
            Original {meta.naturalWidth}×{meta.naturalHeight}
          </span>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onDelete}
            aria-label="Remove selected image"
            title="Remove image"
            className="p-1 rounded bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onClose}
            aria-label="Done editing image"
            title="Deselect image"
            className="p-1 rounded bg-white border border-[#2B2B2B]/15 hover:bg-white/70 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <label htmlFor="rte-img-alt" className="text-[11px] text-[#6B6266] shrink-0">
            Alt text
          </label>
          <input
            id="rte-img-alt"
            type="text"
            value={meta.alt}
            onChange={(e) => onChangeAlt(e.target.value)}
            placeholder="Describe this image for SEO & accessibility"
            className="flex-1 min-w-0 px-2 py-1 rounded border border-[#2B2B2B]/15 bg-white text-[11px] outline-none focus:border-[#8A9A8B]"
          />
        </div>
        <div className="flex items-center gap-1.5 min-w-0">
          <label htmlFor="rte-img-caption" className="text-[11px] text-[#6B6266] shrink-0">
            Caption
          </label>
          <input
            id="rte-img-caption"
            type="text"
            value={meta.caption}
            onChange={(e) => onChangeCaption(e.target.value)}
            placeholder="Optional caption shown below image"
            className="flex-1 min-w-0 px-2 py-1 rounded border border-[#2B2B2B]/15 bg-white text-[11px] outline-none focus:border-[#8A9A8B]"
          />
        </div>
      </div>
    </div>
  );
}
