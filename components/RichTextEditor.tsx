'use client';

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  Code,
  Highlighter,
  ImagePlus,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  List,
  ListOrdered,
  Maximize2,
  Minimize2,
  Minus,
  MonitorSmartphone,
  Omega,
  Palette,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  Table2,
  Underline,
  Undo2,
  Unlink,
} from 'lucide-react';
import { uploadToCloudinary } from '@/lib/cloudinary';
import {
  AlignmentPreviewMode,
  AllLinksColorValue,
  applyLinkColorToHtml,
  areEditorFormatsEqual,
  BlockStyleTag,
  clampFontSizePx,
  countInlineTextAlignments,
  countLinksInHtml,
  countWordsAndChars,
  FONT_FAMILY_OPTIONS,
  FONT_SIZE_PRESETS,
  getResponsiveAlignmentAttrs,
  hasCustomResponsiveAlignment,
  HIGHLIGHT_COLOR_PRESETS,
  ImageAlignment,
  MAX_FONT_SIZE_PX,
  MIN_FONT_SIZE_PX,
  normalizeAllLinksColor,
  reconcileEditorHtmlSync,
  ResponsiveTextAlignment,
  shouldIgnoreBlurSelection,
  TEXT_COLOR_PRESETS,
} from '@/lib/editorUtils';
import { isExternalHref, isSafeUrl } from '@/lib/sanitize';
import {
  AllLinksColorPopover,
  ColorPickerPopover,
  LinkBar,
  ResponsiveAlignmentBar,
  SpecialCharsPopover,
  TableActionsBar,
  TablePickerPopover,
} from '@/components/editor/EditorPopovers';
import {
  applyImageLayout,
  ensureOriginalSrc,
  ImageInspectorBar,
  ImageResizeOverlay,
  readImageMeta,
  SelectedImageMeta,
  updateImageCaptionDom,
} from '@/components/editor/ImageResizeOverlay';

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  onUploadImage?: (file: File) => Promise<string | null>;
  draftNotice?: string | null;
  responsiveAlignment?: ResponsiveTextAlignment;
  onChangeResponsiveAlignment?: (next: ResponsiveTextAlignment) => void;
  onEditorBlur?: () => void;
  tocEnabled?: boolean;
}

type OpenPopover =
  | 'textColor'
  | 'highlightColor'
  | 'linksColor'
  | 'table'
  | 'specialChars'
  | null;

interface ActiveFormats {
  block: BlockStyleTag;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikeThrough: boolean;
  inLink: boolean;
  inTable: boolean;
}

const DEFAULT_FORMATS: ActiveFormats = {
  block: 'p',
  bold: false,
  italic: false,
  underline: false,
  strikeThrough: false,
  inLink: false,
  inTable: false,
};

const STYLE_MARKER = '__glow_rte_style_marker__';
const MAX_PENDING_EMITS = 24;

interface ScrollTargetSnapshot {
  el: HTMLElement;
  top: number;
  left: number;
}

interface ScrollSnapshot {
  targets: ScrollTargetSnapshot[];
  windowX: number;
  windowY: number;
}

function setElementScrollInstant(el: HTMLElement, top: number, left: number) {
  if (Math.abs(el.scrollTop - top) < 1 && Math.abs(el.scrollLeft - left) < 1) return;
  try {
    el.scrollTo({ top, left, behavior: 'instant' as ScrollBehavior });
  } catch {
    el.scrollTop = top;
    el.scrollLeft = left;
  }
}

function cleanSerializedHtml(raw: string): string {
  return (raw || '').replace(/\s(?:data-editor-selected|contenteditable)="[^"]*"/gi, '');
}

export default function RichTextEditor({
  value,
  onChange,
  onUploadImage,
  draftNotice,
  responsiveAlignment,
  onChangeResponsiveAlignment,
  onEditorBlur,
  tocEnabled,
}: RichTextEditorProps) {
  const hasTocSetting = typeof tocEnabled === 'boolean';
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const activeAnchorRef = useRef<HTMLAnchorElement | null>(null);
  const lastEmittedRef = useRef<string>('');
  const pendingEmitsRef = useRef<string[]>([]);
  const prevSourceModeRef = useRef<boolean>(false);
  const isHydratedRef = useRef<boolean>(false);
  const isRestoringSelectionRef = useRef<boolean>(false);
  const pendingScrollRef = useRef<ScrollSnapshot | null>(null);
  const preserveScrollDepthRef = useRef<number>(0);
  const scrollRafRef = useRef<number | null>(null);
  const scrollRafFollowupRef = useRef<number | null>(null);
  const sourceToggleScrollRef = useRef<{ top: number; left: number } | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onEditorBlurRef = useRef(onEditorBlur);
  onEditorBlurRef.current = onEditorBlur;
  const blurTimerRef = useRef<number | null>(null);
  const lastInternalPointerDownRef = useRef<number>(0);

  const cancelScheduledBlur = useCallback(() => {
    if (blurTimerRef.current !== null) {
      window.clearTimeout(blurTimerRef.current);
      blurTimerRef.current = null;
    }
  }, []);

  const scheduleEditorBlur = useCallback(
    (relatedTarget: EventTarget | null) => {
      if (relatedTarget instanceof Node && wrapperRef.current?.contains(relatedTarget)) {
        cancelScheduledBlur();
        return;
      }
      cancelScheduledBlur();
      blurTimerRef.current = window.setTimeout(() => {
        blurTimerRef.current = null;
        const wrapper = wrapperRef.current;
        if (!wrapper || !wrapper.isConnected) return;
        const active = document.activeElement;
        if (active instanceof Node && wrapper.contains(active)) return;
        if (
          (active === null || active === document.body || active === document.documentElement) &&
          Date.now() - lastInternalPointerDownRef.current < 300
        ) {
          return;
        }
        onEditorBlurRef.current?.();
      }, 120);
    },
    [cancelScheduledBlur]
  );

  useEffect(() => cancelScheduledBlur, [cancelScheduledBlur]);

  const [sourceMode, setSourceMode] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [openPopover, setOpenPopover] = useState<OpenPopover>(null);
  const [activeFormats, setActiveFormats] = useState<ActiveFormats>(DEFAULT_FORMATS);

  const [fontFamily, setFontFamily] = useState('');
  const [fontSizeInput, setFontSizeInput] = useState('16');
  const [currentTextColor, setCurrentTextColor] = useState('#2B2B2B');
  const [currentHighlightColor, setCurrentHighlightColor] = useState('#FFF3B0');
  const [currentAllLinksColor, setCurrentAllLinksColor] = useState<AllLinksColorValue>('reset');

  // Link bar state
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [linkOpenNewTab, setLinkOpenNewTab] = useState(true);
  const [linkEditingExisting, setLinkEditingExisting] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  // Image selection & resize state
  const [selectedImg, setSelectedImg] = useState<HTMLImageElement | null>(null);
  const [selectedImgMeta, setSelectedImgMeta] = useState<SelectedImageMeta | null>(null);
  const [lockAspect, setLockAspect] = useState(true);
  const [overlayRevision, setOverlayRevision] = useState(0);

  // Upload state
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDraggingImage, setIsDraggingImage] = useState(false);

  // Responsive alignment panel state (enabled only when onChangeResponsiveAlignment is supplied)
  const [alignmentBarOpen, setAlignmentBarOpen] = useState(true);
  const [alignmentPreview, setAlignmentPreview] = useState<AlignmentPreviewMode | undefined>(
    undefined
  );

  const stats = useMemo(() => countWordsAndChars(value || ''), [value]);

  const inlineAlignCount = useMemo(
    () => (onChangeResponsiveAlignment ? countInlineTextAlignments(value || '') : 0),
    [onChangeResponsiveAlignment, value]
  );

  const alignDesktop = responsiveAlignment?.desktop;
  const alignMobile = responsiveAlignment?.mobile;
  const alignHeadings = responsiveAlignment?.includeHeadings;
  const alignOverride = responsiveAlignment?.overrideInline;

  const alignmentAttrs = useMemo(
    () =>
      getResponsiveAlignmentAttrs(
        {
          desktop: alignDesktop,
          mobile: alignMobile,
          includeHeadings: alignHeadings,
          overrideInline: alignOverride,
        },
        alignmentPreview
      ),
    [alignDesktop, alignMobile, alignHeadings, alignOverride, alignmentPreview]
  );

  const tocCount = useMemo(() => {
    const matches = (value || '').match(/<h2\b[^>]*>[\s\S]*?<\/h2>/gi);
    return matches ? matches.length : 0;
  }, [value]);

  const linkCount = useMemo(() => countLinksInHtml(value || ''), [value]);

  const cancelPendingScrollRestore = useCallback(() => {
    if (scrollRafRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
    if (scrollRafFollowupRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(scrollRafFollowupRef.current);
      scrollRafFollowupRef.current = null;
    }
    pendingScrollRef.current = null;
  }, []);

  const captureScrollSnapshot = useCallback((): ScrollSnapshot => {
    const targets: ScrollTargetSnapshot[] = [];
    if (typeof window === 'undefined') {
      return { targets, windowX: 0, windowY: 0 };
    }
    const seen = new Set<HTMLElement>();
    const addTarget = (el: HTMLElement | null) => {
      if (!el || seen.has(el) || el === document.documentElement || el === document.body) return;
      seen.add(el);
      targets.push({ el, top: el.scrollTop, left: el.scrollLeft });
    };
    addTarget(scrollContainerRef.current);

    let ancestor: HTMLElement | null = wrapperRef.current?.parentElement || null;
    while (ancestor && ancestor !== document.body && ancestor !== document.documentElement) {
      const style = window.getComputedStyle(ancestor);
      const canScrollY =
        /(auto|scroll|overlay)/.test(style.overflowY) &&
        ancestor.scrollHeight > ancestor.clientHeight + 1;
      const canScrollX =
        /(auto|scroll|overlay)/.test(style.overflowX) &&
        ancestor.scrollWidth > ancestor.clientWidth + 1;
      if (canScrollY || canScrollX) {
        addTarget(ancestor);
      }
      ancestor = ancestor.parentElement;
    }

    return {
      targets,
      windowX: window.scrollX,
      windowY: window.scrollY,
    };
  }, []);

  const applyScrollSnapshot = useCallback((snapshot: ScrollSnapshot) => {
    if (typeof window === 'undefined') return;
    for (const target of snapshot.targets) {
      if (target.el.isConnected) {
        setElementScrollInstant(target.el, target.top, target.left);
      }
    }
    if (
      Math.abs(window.scrollY - snapshot.windowY) >= 1 ||
      Math.abs(window.scrollX - snapshot.windowX) >= 1
    ) {
      try {
        window.scrollTo({
          left: snapshot.windowX,
          top: snapshot.windowY,
          behavior: 'instant' as ScrollBehavior,
        });
      } catch {
        window.scrollTo(snapshot.windowX, snapshot.windowY);
      }
    }
  }, []);

  const scheduleScrollRestore = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (scrollRafRef.current !== null) {
      window.cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
    if (scrollRafFollowupRef.current !== null) {
      window.cancelAnimationFrame(scrollRafFollowupRef.current);
      scrollRafFollowupRef.current = null;
    }
    // Two animation frames catch both immediate and post-layout deferred selection reveal
    // without using setTimeout; any user scroll gesture cancels immediately.
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const latest = pendingScrollRef.current;
      if (!latest) return;
      applyScrollSnapshot(latest);
      scrollRafFollowupRef.current = window.requestAnimationFrame(() => {
        scrollRafFollowupRef.current = null;
        const finalSnap = pendingScrollRef.current;
        pendingScrollRef.current = null;
        if (finalSnap) {
          applyScrollSnapshot(finalSnap);
        }
      });
    });
  }, [applyScrollSnapshot]);

  const preserveScrollPosition = useCallback(
    <T,>(fn: () => T): T => {
      if (typeof window === 'undefined') return fn();
      const isOuter = preserveScrollDepthRef.current === 0;
      const snapshot =
        isOuter || !pendingScrollRef.current ? captureScrollSnapshot() : pendingScrollRef.current;
      pendingScrollRef.current = snapshot;
      preserveScrollDepthRef.current += 1;
      try {
        return fn();
      } finally {
        preserveScrollDepthRef.current = Math.max(0, preserveScrollDepthRef.current - 1);
        if (isOuter && pendingScrollRef.current === snapshot) {
          applyScrollSnapshot(snapshot);
          scheduleScrollRestore();
        }
      }
    },
    [applyScrollSnapshot, captureScrollSnapshot, scheduleScrollRestore]
  );

  const focusEditorWithoutScroll = useCallback((): boolean => {
    const el = editorRef.current;
    if (!el || typeof document === 'undefined') return false;
    if (document.activeElement === el) return true;
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
    return false;
  }, []);

  // Re-apply captured scroll synchronously before browser paint when a formatting action triggers re-render
  useLayoutEffect(() => {
    if (pendingScrollRef.current) {
      applyScrollSnapshot(pendingScrollRef.current);
    }
  });

  // Never fight user-initiated scrolling on the editor scroll box or window
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const container = scrollContainerRef.current;
    const cancel = () => {
      if (pendingScrollRef.current) {
        cancelPendingScrollRestore();
      }
    };
    const handleWindowPointerDown = (e: PointerEvent) => {
      if (!pendingScrollRef.current) return;
      if (!(e.target instanceof Node) || !wrapperRef.current?.contains(e.target)) {
        cancelPendingScrollRestore();
      }
    };
    const handleContainerKeyDown = (e: KeyboardEvent) => {
      if (!pendingScrollRef.current) return;
      if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Meta' || e.key === 'Alt') return;
      if ((e.ctrlKey || e.metaKey) && /^(b|i|u|z|y|k)$/i.test(e.key)) return;
      cancelPendingScrollRestore();
    };
    const handleContainerScroll = () => {
      if (pendingScrollRef.current && preserveScrollDepthRef.current === 0) {
        applyScrollSnapshot(pendingScrollRef.current);
      }
    };
    if (container) {
      container.addEventListener('wheel', cancel, { passive: true });
      container.addEventListener('touchstart', cancel, { passive: true });
      container.addEventListener('pointerdown', cancel, { passive: true });
      container.addEventListener('keydown', handleContainerKeyDown);
      container.addEventListener('scroll', handleContainerScroll, { passive: true });
    }
    window.addEventListener('wheel', cancel, { passive: true });
    window.addEventListener('touchstart', cancel, { passive: true });
    window.addEventListener('pointerdown', handleWindowPointerDown, { passive: true });
    return () => {
      if (container) {
        container.removeEventListener('wheel', cancel);
        container.removeEventListener('touchstart', cancel);
        container.removeEventListener('pointerdown', cancel);
        container.removeEventListener('keydown', handleContainerKeyDown);
        container.removeEventListener('scroll', handleContainerScroll);
      }
      window.removeEventListener('wheel', cancel);
      window.removeEventListener('touchstart', cancel);
      window.removeEventListener('pointerdown', handleWindowPointerDown);
      cancelPendingScrollRestore();
    };
  }, [sourceMode, applyScrollSnapshot, cancelPendingScrollRestore]);

  const emitChange = useCallback((html: string) => {
    const cleaned = cleanSerializedHtml(html);
    lastEmittedRef.current = cleaned;
    pendingEmitsRef.current.push(cleaned);
    if (pendingEmitsRef.current.length > MAX_PENDING_EMITS) {
      pendingEmitsRef.current.splice(0, pendingEmitsRef.current.length - MAX_PENDING_EMITS);
    }
    onChangeRef.current(cleaned);
  }, []);

  // Sync external prop changes or returning from HTML source mode without clobbering active typing cursor
  useEffect(() => {
    const exitedSourceMode = prevSourceModeRef.current && !sourceMode;
    prevSourceModeRef.current = sourceMode;

    if (!sourceMode && editorRef.current) {
      const normalized = value || '';
      const { shouldWriteDom, nextPendingEmits } = reconcileEditorHtmlSync({
        value: normalized,
        lastEmitted: lastEmittedRef.current,
        pendingEmits: pendingEmitsRef.current,
        domHtml: editorRef.current.innerHTML,
        exitedSourceMode,
      });
      pendingEmitsRef.current = nextPendingEmits;

      if (shouldWriteDom) {
        if (isHydratedRef.current && !exitedSourceMode) {
          preserveScrollPosition(() => {
            if (editorRef.current) {
              editorRef.current.innerHTML = normalized;
            }
          });
        } else {
          editorRef.current.innerHTML = normalized;
          if (exitedSourceMode && sourceToggleScrollRef.current && scrollContainerRef.current) {
            const savedScroll = sourceToggleScrollRef.current;
            sourceToggleScrollRef.current = null;
            setElementScrollInstant(scrollContainerRef.current, savedScroll.top, savedScroll.left);
          }
        }
        lastEmittedRef.current = normalized;
        isHydratedRef.current = true;
        setSelectedImg(null);
        setSelectedImgMeta(null);
      } else if (!isHydratedRef.current) {
        isHydratedRef.current = true;
      }
    }
  }, [value, sourceMode, preserveScrollPosition]);

  // Close popovers on outside click
  useEffect(() => {
    if (!openPopover) return;
    const handleOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [openPopover]);

  // Clear image selection if the node was detached (e.g. undo)
  useEffect(() => {
    if (selectedImg && !selectedImg.isConnected) {
      setSelectedImg(null);
      setSelectedImgMeta(null);
    }
  }, [value, selectedImg]);

  const findAncestor = useCallback(
    <T extends HTMLElement>(node: Node | null, predicate: (el: HTMLElement) => boolean): T | null => {
      let cur: Node | null = node;
      while (cur && cur !== editorRef.current) {
        if (cur instanceof HTMLElement && predicate(cur)) {
          return cur as T;
        }
        cur = cur.parentNode;
      }
      return null;
    },
    []
  );

  const refreshActiveFormats = useCallback(() => {
    if (typeof window === 'undefined' || sourceMode || !editorRef.current) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!editorRef.current.contains(range.commonAncestorContainer)) return;

    const anchorNode = sel.anchorNode;
    const blockEl = findAncestor<HTMLElement>(anchorNode, (el) =>
      /^(P|H1|H2|H3|H4|H5|H6|BLOCKQUOTE|PRE)$/i.test(el.tagName)
    );
    const blockTag = (blockEl?.tagName.toLowerCase() || 'p') as BlockStyleTag;
    const linkEl = findAncestor<HTMLAnchorElement>(anchorNode, (el) => el.tagName === 'A');
    const tableCell = findAncestor<HTMLTableCellElement>(
      anchorNode,
      (el) => el.tagName === 'TD' || el.tagName === 'TH'
    );

    const anchorEl = anchorNode instanceof HTMLElement ? anchorNode : anchorNode?.parentElement;
    if (anchorEl) {
      const computed = window.getComputedStyle(anchorEl);
      const px = Number.parseFloat(computed.fontSize);
      if (Number.isFinite(px) && px >= MIN_FONT_SIZE_PX && px <= MAX_FONT_SIZE_PX) {
        setFontSizeInput(String(Math.round(px)));
      }
    }

    let bold = false;
    let italic = false;
    let underline = false;
    let strikeThrough = false;
    try {
      bold = document.queryCommandState('bold');
      italic = document.queryCommandState('italic');
      underline = document.queryCommandState('underline');
      strikeThrough = document.queryCommandState('strikeThrough');
    } catch {
      // Ignore queryCommandState errors in detached selections
    }

    const nextFormats: ActiveFormats = {
      block: blockTag,
      bold,
      italic,
      underline,
      strikeThrough,
      inLink: Boolean(linkEl),
      inTable: Boolean(tableCell),
    };
    setActiveFormats((prev) => (areEditorFormatsEqual(prev, nextFormats) ? prev : nextFormats));
  }, [findAncestor, sourceMode]);

  const saveSelection = useCallback(
    (fromBlur = false) => {
      if (typeof window === 'undefined' || !editorRef.current || isRestoringSelectionRef.current) {
        return;
      }
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (!editorRef.current.contains(range.commonAncestorContainer)) return;

      if (fromBlur) {
        const prev = savedRangeRef.current;
        const prevValid = Boolean(prev && editorRef.current.contains(prev.commonAncestorContainer));
        const prevCollapsed = prev ? prev.collapsed : true;
        const prevAtRootStart = Boolean(
          prev && prev.startContainer === editorRef.current && prev.startOffset === 0
        );
        const nextAtRootStart = range.startContainer === editorRef.current && range.startOffset === 0;
        if (
          shouldIgnoreBlurSelection({
            prevValid,
            prevCollapsed,
            prevAtRootStart,
            nextCollapsed: range.collapsed,
            nextAtRootStart,
          })
        ) {
          return;
        }
      }

      savedRangeRef.current = range.cloneRange();
      refreshActiveFormats();
    },
    [refreshActiveFormats]
  );

  // Track selection changes while the editor is focused (covers drag-outside-edge and keyboard selections)
  useEffect(() => {
    if (typeof document === 'undefined' || sourceMode) return;
    const handleSelectionChange = () => {
      if (isRestoringSelectionRef.current) return;
      if (editorRef.current && document.activeElement === editorRef.current) {
        saveSelection(false);
      }
    };
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => document.removeEventListener('selectionchange', handleSelectionChange);
  }, [sourceMode, saveSelection]);

  const restoreSelection = useCallback((preferLive = false): Range | null => {
    if (typeof window === 'undefined' || !editorRef.current) return null;
    const sel = window.getSelection();
    if (!sel) return null;
    if (
      preferLive &&
      sel.rangeCount > 0 &&
      editorRef.current.contains(sel.getRangeAt(0).commonAncestorContainer)
    ) {
      return sel.getRangeAt(0);
    }
    const saved = savedRangeRef.current;
    if (saved && editorRef.current.contains(saved.commonAncestorContainer)) {
      const clone = saved.cloneRange();
      sel.removeAllRanges();
      sel.addRange(clone);
      return sel.rangeCount > 0 ? sel.getRangeAt(0) : clone;
    }
    if (sel.rangeCount > 0 && editorRef.current.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      return sel.getRangeAt(0);
    }
    return null;
  }, []);

  const focusAndRestoreSelection = useCallback((): Range | null => {
    isRestoringSelectionRef.current = true;
    try {
      const wasFocused = focusEditorWithoutScroll();
      return restoreSelection(wasFocused);
    } finally {
      isRestoringSelectionRef.current = false;
    }
  }, [focusEditorWithoutScroll, restoreSelection]);

  const clearImageSelection = useCallback(() => {
    setSelectedImg(null);
    setSelectedImgMeta(null);
  }, []);

  const selectImage = useCallback((img: HTMLImageElement) => {
    ensureOriginalSrc(img);
    setSelectedImg(img);
    setSelectedImgMeta(readImageMeta(img));
    setLinkOpen(false);
    setOpenPopover(null);
    setOverlayRevision((r) => r + 1);
  }, []);

  const exec = useCallback(
    (cmd: string, arg?: string) => {
      if (sourceMode || !editorRef.current) return;
      preserveScrollPosition(() => {
        if (!editorRef.current) return;
        focusAndRestoreSelection();
        try {
          document.execCommand(cmd, false, arg);
        } catch {
          // Ignore unsupported execCommand calls
        }
        saveSelection(false);
        emitChange(editorRef.current.innerHTML);
      });
    },
    [emitChange, focusAndRestoreSelection, preserveScrollPosition, saveSelection, sourceMode]
  );

  /**
   * Applies an inline CSS property strictly to the currently selected text without
   * breaking across block boundaries (or clears it when `cssValue` is null/empty).
   */
  const applyInlineStyleToSelection = useCallback(
    (cssProp: 'fontFamily' | 'fontSize' | 'color' | 'backgroundColor', cssValue: string | null) => {
      if (sourceMode || !editorRef.current) return;
      preserveScrollPosition(() => {
        if (!editorRef.current) return;
        const restored = focusAndRestoreSelection();
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        const range = restored || sel.getRangeAt(0);
        if (!editorRef.current.contains(range.commonAncestorContainer)) return;

        const clearNestedProp = (root: HTMLElement) => {
          const descendants = root.querySelectorAll<HTMLElement>('span, font');
          descendants.forEach((el) => {
            el.style[cssProp] = '';
            if (cssProp === 'fontFamily' && el.hasAttribute('face')) el.removeAttribute('face');
            if (cssProp === 'fontSize' && el.hasAttribute('size')) el.removeAttribute('size');
            if (cssProp === 'color' && el.hasAttribute('color')) el.removeAttribute('color');
            if (el.getAttribute('style') === '') el.removeAttribute('style');
          });
        };

        if (range.collapsed) {
          const hostSpan = findAncestor<HTMLSpanElement>(
            range.startContainer,
            (el) => el.tagName === 'SPAN'
          );
          if (hostSpan) {
            hostSpan.style[cssProp] = cssValue || '';
            if (!hostSpan.getAttribute('style')) hostSpan.removeAttribute('style');
            savedRangeRef.current = range.cloneRange();
            emitChange(editorRef.current.innerHTML);
            refreshActiveFormats();
          }
          return;
        }

        // Reuse enclosing <span> directly if selection covers its entire text content (keeps HTML clean)
        const enclosingSpan = findAncestor<HTMLSpanElement>(
          range.commonAncestorContainer,
          (el) => el.tagName === 'SPAN'
        );
        if (enclosingSpan && enclosingSpan.textContent === range.toString()) {
          clearNestedProp(enclosingSpan);
          enclosingSpan.style[cssProp] = cssValue || '';
          if (!enclosingSpan.getAttribute('style')) enclosingSpan.removeAttribute('style');
          const nextRange = document.createRange();
          nextRange.selectNodeContents(enclosingSpan);
          sel.removeAllRanges();
          sel.addRange(nextRange);
          savedRangeRef.current = nextRange.cloneRange();
          emitChange(editorRef.current.innerHTML);
          refreshActiveFormats();
          return;
        }

      // Fast path when selection sits inside a single text node
      if (range.startContainer === range.endContainer && range.startContainer.nodeType === Node.TEXT_NODE) {
        const span = document.createElement('span');
        if (cssValue) {
          span.style[cssProp] = cssValue;
        }
        const extracted = range.extractContents();
        span.appendChild(extracted);
        range.insertNode(span);
        const nextRange = document.createRange();
        nextRange.selectNodeContents(span);
        sel.removeAllRanges();
        sel.addRange(nextRange);
        savedRangeRef.current = nextRange.cloneRange();
        emitChange(editorRef.current.innerHTML);
        refreshActiveFormats();
        return;
      }

      // Multi-node / cross-block selection: mark with <font face=STYLE_MARKER> then replace safely with <span>
      try {
        document.execCommand('styleWithCSS', false, 'false');
        document.execCommand('fontName', false, STYLE_MARKER);
      } catch {
        // Fallback: single-range extract
        try {
          const span = document.createElement('span');
          if (cssValue) span.style[cssProp] = cssValue;
          span.appendChild(range.extractContents());
          clearNestedProp(span);
          range.insertNode(span);
        } catch {
          return;
        }
      }

      const markers = Array.from(
        editorRef.current.querySelectorAll<HTMLElement>(`font[face="${STYLE_MARKER}"]`)
      );

      let firstSpan: HTMLSpanElement | null = null;
      let lastSpan: HTMLSpanElement | null = null;

      for (const marker of markers) {
        const span = document.createElement('span');
        const existingStyle = marker.getAttribute('style');
        if (existingStyle) span.setAttribute('style', existingStyle);
        while (marker.firstChild) {
          span.appendChild(marker.firstChild);
        }
        clearNestedProp(span);
        span.style[cssProp] = cssValue || '';
        if (!span.getAttribute('style')) span.removeAttribute('style');
        marker.replaceWith(span);
        if (!firstSpan) firstSpan = span;
        lastSpan = span;
      }

      if (firstSpan && lastSpan) {
        const nextRange = document.createRange();
        nextRange.setStartBefore(firstSpan);
        nextRange.setEndAfter(lastSpan);
        sel.removeAllRanges();
        sel.addRange(nextRange);
        savedRangeRef.current = nextRange.cloneRange();
      }

        emitChange(editorRef.current.innerHTML);
        refreshActiveFormats();
      });
    },
    [
      emitChange,
      findAncestor,
      focusAndRestoreSelection,
      preserveScrollPosition,
      refreshActiveFormats,
      sourceMode,
    ]
  );

  const applyBlockTag = (targetTag: BlockStyleTag) => {
    if (sourceMode || !editorRef.current) return;
    preserveScrollPosition(() => {
      if (!editorRef.current) return;
      clearImageSelection();
      const restored = focusAndRestoreSelection();

    const sel = window.getSelection();
    if (!restored && sel && sel.rangeCount === 0) {
      const range = document.createRange();
      range.selectNodeContents(editorRef.current);
      range.collapse(false);
      sel.addRange(range);
    }

    try {
      document.execCommand('formatBlock', false, `<${targetTag}>`);
    } catch {
      try {
        document.execCommand('formatBlock', false, targetTag.toUpperCase());
      } catch {
        // Fallback below
      }
    }

    const activeSel = window.getSelection();
    const anchorNode = activeSel?.anchorNode || null;
    const enclosing = findAncestor<HTMLElement>(anchorNode, (el) =>
      /^(P|DIV|H1|H2|H3|H4|H5|H6|BLOCKQUOTE|PRE|LI)$/i.test(el.tagName)
    );

    if (
      enclosing &&
      enclosing.tagName.toLowerCase() !== targetTag &&
      enclosing.tagName !== 'LI' &&
      !enclosing.classList.contains('bb-table-wrap')
    ) {
      const replacement = document.createElement(targetTag);
      const existingAlign = enclosing.style.textAlign;
      if (existingAlign) replacement.style.textAlign = existingAlign;
      replacement.innerHTML = enclosing.innerHTML || '<br>';
      enclosing.replaceWith(replacement);

      const nextRange = document.createRange();
      nextRange.selectNodeContents(replacement);
      nextRange.collapse(false);
      activeSel?.removeAllRanges();
      activeSel?.addRange(nextRange);
    } else if (!enclosing && !editorRef.current.innerHTML.trim()) {
      const replacement = document.createElement(targetTag);
      replacement.innerHTML = '<br>';
      editorRef.current.appendChild(replacement);
      const nextRange = document.createRange();
      nextRange.selectNodeContents(replacement);
      nextRange.collapse(false);
      activeSel?.removeAllRanges();
      activeSel?.addRange(nextRange);
    }

      saveSelection(false);
      emitChange(editorRef.current.innerHTML);
    });
  };

  const handleOpenLinkBar = () => {
    if (sourceMode || !editorRef.current) return;
    saveSelection(false);
    preserveScrollPosition(() => {
      clearImageSelection();
      setOpenPopover(null);
      setLinkError(null);

      const sel = window.getSelection();
      const anchor = sel?.rangeCount
        ? findAncestor<HTMLAnchorElement>(sel.anchorNode, (el) => el.tagName === 'A')
        : null;

      if (anchor) {
        activeAnchorRef.current = anchor;
        setLinkUrl(anchor.getAttribute('href') || '');
        setLinkLabel(anchor.textContent || '');
        setLinkOpenNewTab(anchor.getAttribute('data-same-tab') !== 'true');
        setLinkEditingExisting(true);
      } else {
        activeAnchorRef.current = null;
        setLinkUrl('');
        setLinkLabel(sel?.toString() || savedRangeRef.current?.toString() || '');
        setLinkOpenNewTab(true);
        setLinkEditingExisting(false);
      }
      setLinkOpen(true);
    });
  };

  const configureAnchorAttributes = (anchor: HTMLAnchorElement, href: string, openNewTab: boolean) => {
    anchor.setAttribute('href', href);
    const external = isExternalHref(href, typeof window !== 'undefined' ? window.location.hostname : undefined);
    if (external) {
      if (openNewTab) {
        anchor.setAttribute('target', '_blank');
        anchor.setAttribute('rel', 'noopener noreferrer');
        anchor.removeAttribute('data-same-tab');
      } else {
        anchor.removeAttribute('target');
        anchor.removeAttribute('rel');
        anchor.setAttribute('data-same-tab', 'true');
      }
    } else {
      anchor.removeAttribute('target');
      anchor.removeAttribute('rel');
      anchor.removeAttribute('data-same-tab');
    }
  };

  const handleApplyLink = () => {
    if (!editorRef.current) return;
    const trimmed = linkUrl.trim();
    if (!isSafeUrl(trimmed)) {
      setLinkError('URL must start with https://, http://, /, #, mailto:, or tel:');
      return;
    }
    setLinkError(null);

    preserveScrollPosition(() => {
      if (!editorRef.current) return;
      const existing = activeAnchorRef.current;
      if (existing && existing.isConnected && editorRef.current.contains(existing)) {
        configureAnchorAttributes(existing, trimmed, linkOpenNewTab);
        if (linkLabel.trim()) {
          existing.textContent = linkLabel.trim();
        }
        emitChange(editorRef.current.innerHTML);
        activeAnchorRef.current = null;
        setLinkOpen(false);
        refreshActiveFormats();
        return;
      }

      const range = focusAndRestoreSelection();
      const sel = window.getSelection();
      const selectedText = sel?.toString() || '';

    if (range && !range.collapsed && (!linkLabel.trim() || linkLabel.trim() === selectedText.trim())) {
      const sentinel = `https://glow-link-sentinel.invalid/${Date.now()}`;
      document.execCommand('createLink', false, sentinel);
      const created = editorRef.current.querySelectorAll<HTMLAnchorElement>(`a[href="${sentinel}"]`);
      created.forEach((a) => configureAnchorAttributes(a, trimmed, linkOpenNewTab));
    } else {
      const anchor = document.createElement('a');
      configureAnchorAttributes(anchor, trimmed, linkOpenNewTab);
      anchor.textContent = linkLabel.trim() || trimmed;
      const targetRange = range || document.createRange();
      if (!range) {
        targetRange.selectNodeContents(editorRef.current);
        targetRange.collapse(false);
      } else {
        targetRange.deleteContents();
      }
      targetRange.insertNode(anchor);
      const space = document.createTextNode('\u00A0');
      anchor.after(space);
      targetRange.setStartAfter(space);
      targetRange.collapse(true);
      sel?.removeAllRanges();
      sel?.addRange(targetRange);
      savedRangeRef.current = targetRange.cloneRange();
    }

      saveSelection(false);
      emitChange(editorRef.current.innerHTML);
      setLinkOpen(false);
      setLinkUrl('');
      setLinkLabel('');
    });
  };

  const handleRemoveLink = () => {
    if (!editorRef.current) return;
    preserveScrollPosition(() => {
      if (!editorRef.current) return;
      const existing =
        activeAnchorRef.current && activeAnchorRef.current.isConnected
          ? activeAnchorRef.current
          : findAncestor<HTMLAnchorElement>(
              window.getSelection()?.anchorNode || null,
              (el) => el.tagName === 'A'
            );

      if (existing && existing.parentNode) {
        const parent = existing.parentNode;
        while (existing.firstChild) {
          parent.insertBefore(existing.firstChild, existing);
        }
        parent.removeChild(existing);
        emitChange(editorRef.current.innerHTML);
      } else {
        exec('unlink');
      }
      activeAnchorRef.current = null;
      setLinkOpen(false);
      refreshActiveFormats();
    });
  };

  const handleApplyAllLinksColor = (choice: AllLinksColorValue) => {
    const normalized = normalizeAllLinksColor(choice);
    const nextState: AllLinksColorValue =
      normalized.mode === 'reset'
        ? 'reset'
        : normalized.mode === 'inherit'
          ? 'inherit'
          : normalized.cssColor || 'reset';
    setCurrentAllLinksColor(nextState);

    if (sourceMode) {
      const { html: nextHtml, updatedCount } = applyLinkColorToHtml(value || '', choice);
      if (updatedCount > 0) emitChange(nextHtml);
      return;
    }

    if (!editorRef.current) return;
    preserveScrollPosition(() => {
      if (!editorRef.current) return;
      const anchors = editorRef.current.querySelectorAll<HTMLAnchorElement>('a');
      if (anchors.length === 0) return;

      anchors.forEach((anchor) => {
        if (normalized.cssColor) {
          anchor.style.setProperty('color', normalized.cssColor);
        } else {
          anchor.style.removeProperty('color');
          if (!anchor.getAttribute('style')?.trim()) {
            anchor.removeAttribute('style');
          }
        }
        anchor.querySelectorAll<HTMLElement>('*').forEach((child) => {
          child.style.removeProperty('color');
          if (child.tagName === 'FONT') {
            child.removeAttribute('color');
          }
          if (!child.getAttribute('style')?.trim() && child.hasAttribute('style')) {
            child.removeAttribute('style');
          }
        });
      });

      emitChange(editorRef.current.innerHTML);
    });
  };

  const insertHtmlNodeAtCaret = (node: Node, ensureTrailingParagraph = false) => {
    if (!editorRef.current) return;
    preserveScrollPosition(() => {
      if (!editorRef.current) return;
      const range = focusAndRestoreSelection();
      const sel = window.getSelection();

      if (range) {
        range.deleteContents();
        range.insertNode(node);
        if (ensureTrailingParagraph && node instanceof HTMLElement) {
          const after = document.createElement('p');
          after.innerHTML = '<br>';
          node.after(after);
          range.setStart(after, 0);
        } else {
          range.setStartAfter(node);
        }
        range.collapse(true);
        sel?.removeAllRanges();
        sel?.addRange(range);
        savedRangeRef.current = range.cloneRange();
      } else {
        editorRef.current.appendChild(node);
        if (ensureTrailingParagraph) {
          const after = document.createElement('p');
          after.innerHTML = '<br>';
          editorRef.current.appendChild(after);
        }
      }
      emitChange(editorRef.current.innerHTML);
    });
  };

  const handleInsertTable = (rows: number, cols: number, includeHeader: boolean) => {
    if (sourceMode || !editorRef.current) return;
    clearImageSelection();
    const wrap = document.createElement('div');
    wrap.className = 'bb-table-wrap';
    const table = document.createElement('table');

    if (includeHeader) {
      const thead = document.createElement('thead');
      const tr = document.createElement('tr');
      for (let c = 0; c < cols; c += 1) {
        const th = document.createElement('th');
        th.textContent = `Header ${c + 1}`;
        tr.appendChild(th);
      }
      thead.appendChild(tr);
      table.appendChild(thead);
    }

    const tbody = document.createElement('tbody');
    const bodyRows = includeHeader ? Math.max(1, rows - 1) : rows;
    for (let r = 0; r < bodyRows; r += 1) {
      const tr = document.createElement('tr');
      for (let c = 0; c < cols; c += 1) {
        const td = document.createElement('td');
        td.innerHTML = '<br>';
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);

    insertHtmlNodeAtCaret(wrap, true);
    refreshActiveFormats();
  };

  const getCurrentTableCell = (): HTMLTableCellElement | null => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    return findAncestor<HTMLTableCellElement>(sel.anchorNode, (el) => el.tagName === 'TD' || el.tagName === 'TH');
  };

  const handleTableRowAction = (action: 'before' | 'after' | 'delete') => {
    preserveScrollPosition(() => {
      const cell = getCurrentTableCell();
      const row = cell?.parentElement as HTMLTableRowElement | null;
      const table = row?.closest('table');
      if (!cell || !row || !table || !editorRef.current) return;

      if (action === 'delete') {
        const totalRows = table.querySelectorAll('tr').length;
        if (totalRows <= 1) {
          const wrap = table.closest('.bb-table-wrap');
          (wrap || table).remove();
        } else {
          row.remove();
        }
      } else {
        const colCount = row.cells.length;
        const newRow = document.createElement('tr');
        const cellTag = row.parentElement?.tagName === 'THEAD' && action === 'before' ? 'th' : 'td';
        for (let i = 0; i < colCount; i += 1) {
          const c = document.createElement(cellTag);
          c.innerHTML = '<br>';
          newRow.appendChild(c);
        }
        if (action === 'before') row.before(newRow);
        else if (row.parentElement?.tagName === 'THEAD') {
          const tbody = table.querySelector('tbody') || table.appendChild(document.createElement('tbody'));
          tbody.prepend(newRow);
        } else {
          row.after(newRow);
        }
      }
      emitChange(editorRef.current.innerHTML);
      refreshActiveFormats();
    });
  };

  const handleTableColAction = (action: 'before' | 'after' | 'delete') => {
    preserveScrollPosition(() => {
      const cell = getCurrentTableCell();
      const table = cell?.closest('table');
      if (!cell || !table || !editorRef.current) return;
      const colIdx = cell.cellIndex;
      const allRows = Array.from(table.querySelectorAll('tr'));

      if (action === 'delete') {
        const maxCols = Math.max(...allRows.map((r) => r.cells.length));
        if (maxCols <= 1) {
          const wrap = table.closest('.bb-table-wrap');
          (wrap || table).remove();
        } else {
          allRows.forEach((r) => {
            if (r.cells[colIdx]) r.deleteCell(colIdx);
          });
        }
      } else {
        const insertIdx = action === 'before' ? colIdx : colIdx + 1;
        allRows.forEach((r) => {
          const tag = r.parentElement?.tagName === 'THEAD' ? 'th' : 'td';
          const newCell = document.createElement(tag);
          newCell.innerHTML = tag === 'th' ? 'Header' : '<br>';
          const refCell = r.cells[insertIdx] || null;
          r.insertBefore(newCell, refCell);
        });
      }
      emitChange(editorRef.current.innerHTML);
      refreshActiveFormats();
    });
  };

  const handleDeleteTable = () => {
    preserveScrollPosition(() => {
      const cell = getCurrentTableCell();
      const table = cell?.closest('table');
      if (!table || !editorRef.current) return;
      const wrap = table.closest('.bb-table-wrap');
      (wrap || table).remove();
      emitChange(editorRef.current.innerHTML);
      refreshActiveFormats();
    });
  };

  const insertUploadedImageAtCaret = (uploadedUrl: string, altText: string) => {
    if (!editorRef.current) return;
    preserveScrollPosition(() => {
      if (!editorRef.current) return;
      const range = focusAndRestoreSelection();

      const img = document.createElement('img');
      img.setAttribute('src', uploadedUrl);
      img.setAttribute('data-original-src', uploadedUrl);
      img.setAttribute('data-align', 'center');
      img.alt = altText.replace(/\.[^.]+$/, '') || 'Editorial image';
      img.className = 'rounded-xl my-3 max-w-full h-auto';
      img.setAttribute(
        'style',
        'max-width: 100%; height: auto; display: block; margin-left: auto; margin-right: auto;'
      );

      if (range) {
        range.deleteContents();
        range.insertNode(img);
        const after = document.createElement('p');
        after.innerHTML = '<br>';
        const parentBlock = findAncestor<HTMLElement>(img.parentNode, (el) => el.tagName === 'P');
        if (parentBlock && parentBlock.parentNode === editorRef.current) {
          parentBlock.after(after);
        } else {
          img.after(after);
        }
        range.setStart(after, 0);
        range.collapse(true);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
        savedRangeRef.current = range.cloneRange();
      } else {
        editorRef.current.appendChild(img);
        const after = document.createElement('p');
        after.innerHTML = '<br>';
        editorRef.current.appendChild(after);
      }

      emitChange(editorRef.current.innerHTML);
      selectImage(img);
    });
  };

  const uploadAndInsertFile = async (file: File) => {
    setUploadError(null);
    setUploading(true);
    try {
      const uploadedUrl = onUploadImage
        ? await onUploadImage(file)
        : await uploadToCloudinary(file);
      if (!uploadedUrl) {
        setUploadError('Image upload did not return a URL. Please try again.');
        return;
      }
      if (sourceMode) {
        const cleanAlt = (file.name.replace(/\.[^.]+$/, '') || 'Editorial image').replace(/"/g, '&quot;');
        const imgTag = `\n<img src="${uploadedUrl}" data-original-src="${uploadedUrl}" data-align="center" alt="${cleanAlt}" style="max-width: 100%; height: auto; display: block; margin-left: auto; margin-right: auto;" />\n`;
        emitChange(`${value || ''}${imgTag}`);
      } else {
        insertUploadedImageAtCaret(uploadedUrl, file.name);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not upload image.');
    } finally {
      setUploading(false);
    }
  };

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadAndInsertFile(file);
    e.target.value = '';
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLDivElement>) => {
    const clipboardFiles = Array.from(e.clipboardData?.files || []).filter((f) =>
      f.type.startsWith('image/')
    );
    const itemFiles = Array.from(e.clipboardData?.items || [])
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((f): f is File => Boolean(f));

    const imageFile = clipboardFiles[0] || itemFiles[0];
    if (!imageFile) return;

    e.preventDefault();
    saveSelection();
    await uploadAndInsertFile(imageFile);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    setIsDraggingImage(false);
    const files = Array.from(e.dataTransfer?.files || []).filter((f) =>
      f.type.startsWith('image/')
    );
    if (files.length === 0) return;

    e.preventDefault();
    saveSelection();
    for (const file of files) {
      await uploadAndInsertFile(file);
    }
  };

  const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    setOpenPopover(null);
    const target = e.target as HTMLElement | null;
    if (target && target.tagName === 'IMG' && editorRef.current?.contains(target)) {
      selectImage(target as HTMLImageElement);
      return;
    }
    if (selectedImg) {
      clearImageSelection();
    }
    saveSelection();
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      handleOpenLinkBar();
      return;
    }
    if (e.key === 'Escape') {
      if (openPopover) {
        setOpenPopover(null);
      } else if (linkOpen) {
        setLinkOpen(false);
      } else if (selectedImg) {
        clearImageSelection();
      }
      return;
    }
    if (selectedImg && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      handleDeleteSelectedImage();
    }
  };

  const handleDeleteSelectedImage = () => {
    if (!selectedImg || !editorRef.current) return;
    preserveScrollPosition(() => {
      if (!selectedImg || !editorRef.current) return;
      const figure =
        selectedImg.parentElement?.tagName === 'FIGURE' ? selectedImg.parentElement : null;
      (figure || selectedImg).remove();
      clearImageSelection();
      emitChange(editorRef.current.innerHTML);
    });
  };

  const handleInspectorDimensions = (width: number, height: number) => {
    if (!selectedImg || !selectedImgMeta || !editorRef.current) return;
    preserveScrollPosition(() => {
      if (!selectedImg || !selectedImgMeta || !editorRef.current) return;
      applyImageLayout(selectedImg, { width, height, align: selectedImgMeta.align });
      setSelectedImgMeta(readImageMeta(selectedImg));
      setOverlayRevision((r) => r + 1);
      emitChange(editorRef.current.innerHTML);
    });
  };

  const handleInspectorAlign = (align: ImageAlignment) => {
    if (!selectedImg || !selectedImgMeta || !editorRef.current) return;
    preserveScrollPosition(() => {
      if (!selectedImg || !selectedImgMeta || !editorRef.current) return;
      applyImageLayout(selectedImg, {
        width: selectedImgMeta.width,
        height: selectedImgMeta.height,
        align,
      });
      setSelectedImgMeta(readImageMeta(selectedImg));
      setOverlayRevision((r) => r + 1);
      emitChange(editorRef.current.innerHTML);
    });
  };

  const handleInspectorAlt = (alt: string) => {
    if (!selectedImg || !selectedImgMeta || !editorRef.current) return;
    preserveScrollPosition(() => {
      if (!selectedImg || !selectedImgMeta || !editorRef.current) return;
      selectedImg.setAttribute('alt', alt);
      setSelectedImgMeta({ ...selectedImgMeta, alt });
      emitChange(editorRef.current.innerHTML);
    });
  };

  const handleInspectorCaption = (caption: string) => {
    if (!selectedImg || !selectedImgMeta || !editorRef.current) return;
    preserveScrollPosition(() => {
      if (!selectedImg || !selectedImgMeta || !editorRef.current) return;
      updateImageCaptionDom(selectedImg, caption, {
        width: selectedImgMeta.width,
        height: selectedImgMeta.height,
        align: selectedImgMeta.align,
      });
      setSelectedImgMeta({ ...selectedImgMeta, caption });
      setOverlayRevision((r) => r + 1);
      emitChange(editorRef.current.innerHTML);
    });
  };

  const handleResetImageSize = () => {
    if (!selectedImg || !selectedImgMeta || !editorRef.current) return;
    preserveScrollPosition(() => {
      if (!selectedImg || !selectedImgMeta || !editorRef.current) return;
      const maxW = Math.max(240, (editorRef.current.clientWidth || 680) - 32);
      const natW = selectedImgMeta.naturalWidth || 600;
      const natH = selectedImgMeta.naturalHeight || 400;
      const targetW = Math.min(natW, maxW);
      const targetH = Math.round((targetW * natH) / natW);
      applyImageLayout(selectedImg, { width: targetW, height: targetH, align: selectedImgMeta.align });
      setSelectedImgMeta(readImageMeta(selectedImg));
      setOverlayRevision((r) => r + 1);
      emitChange(editorRef.current.innerHTML);
    });
  };

  const toggleSourceMode = () => {
    cancelPendingScrollRestore();
    clearImageSelection();
    setOpenPopover(null);
    setLinkOpen(false);
    if (!sourceMode && scrollContainerRef.current) {
      sourceToggleScrollRef.current = {
        top: scrollContainerRef.current.scrollTop,
        left: scrollContainerRef.current.scrollLeft,
      };
    }
    if (!sourceMode && editorRef.current) {
      emitChange(editorRef.current.innerHTML);
    }
    setSourceMode((v) => !v);
  };

  const applyCustomFontSize = (raw: string) => {
    const px = clampFontSizePx(raw);
    setFontSizeInput(String(px));
    applyInlineStyleToSelection('fontSize', `${px}px`);
  };

  const toolBtn = (active = false) =>
    `p-1.5 rounded-lg text-xs cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
      active
        ? 'bg-[#2B2B2B] text-white'
        : 'text-[#2B2B2B] hover:bg-white'
    }`;

  const divider = <span className="h-4 w-px bg-[#2B2B2B]/14 mx-0.5 shrink-0" aria-hidden="true" />;

  return (
    <div
      ref={wrapperRef}
      data-testid="rich-text-editor"
      onPointerDownCapture={() => {
        lastInternalPointerDownRef.current = Date.now();
      }}
      onFocusCapture={cancelScheduledBlur}
      className="flex flex-col border border-[#2B2B2B]/15 rounded-xl bg-white w-full min-w-0 max-w-full relative"
    >
      {/* Sticky Responsive Toolbar */}
      <div
        role="toolbar"
        aria-label="Article formatting toolbar"
        className="flex flex-wrap items-center gap-1 px-2.5 py-2 bg-[#FFF0F5] border-b border-[#2B2B2B]/10 rounded-t-xl relative z-20"
      >
        {/* Undo / Redo */}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('undo')}
          disabled={sourceMode}
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          className={toolBtn()}
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('redo')}
          disabled={sourceMode}
          aria-label="Redo"
          title="Redo (Ctrl+Y)"
          className={toolBtn()}
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        {divider}

        {/* Paragraph / Heading Style */}
        <select
          aria-label="Paragraph and heading style"
          title={
            hasTocSetting
              ? tocEnabled
                ? 'Paragraph & Heading Style (H2 appears in top Table of Contents)'
                : 'Paragraph & Heading Style (Top Table of Contents is OFF)'
              : 'Paragraph & Heading Style (H2 adds to Table of Contents)'
          }
          disabled={sourceMode}
          value={activeFormats.block}
          onMouseDown={() => saveSelection()}
          onChange={(e) => applyBlockTag(e.target.value as BlockStyleTag)}
          className="h-7 px-2 rounded-lg border border-[#2B2B2B]/12 bg-white text-[11px] font-medium text-[#2B2B2B] outline-none focus:border-[#8A9A8B] cursor-pointer disabled:opacity-40"
        >
          <option value="p">Paragraph</option>
          <option value="h1">Heading 1</option>
          <option value="h2">
            {hasTocSetting ? (tocEnabled ? 'Heading 2 (TOC)' : 'Heading 2') : 'Heading 2 (TOC)'}
          </option>
          <option value="h3">Heading 3</option>
          <option value="h4">Heading 4</option>
          <option value="h5">Heading 5</option>
          <option value="h6">Heading 6</option>
          <option value="blockquote">Blockquote</option>
          <option value="pre">Preformatted</option>
        </select>

        {/* Font Family */}
        <select
          aria-label="Font family"
          title="Font Family (applies to selected text)"
          disabled={sourceMode}
          value={fontFamily}
          onMouseDown={() => saveSelection()}
          onChange={(e) => {
            const val = e.target.value;
            setFontFamily(val);
            applyInlineStyleToSelection('fontFamily', val || null);
          }}
          className="h-7 px-2 rounded-lg border border-[#2B2B2B]/12 bg-white text-[11px] text-[#2B2B2B] outline-none focus:border-[#8A9A8B] cursor-pointer max-w-[122px] disabled:opacity-40"
        >
          {FONT_FAMILY_OPTIONS.map((opt) => (
            <option key={opt.label} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        {/* Font Size preset + custom px */}
        <div className="flex items-center gap-0.5">
          <select
            aria-label="Font size preset"
            title="Font Size (applies to selected text)"
            disabled={sourceMode}
            value={FONT_SIZE_PRESETS.includes(Number(fontSizeInput)) ? fontSizeInput : ''}
            onMouseDown={() => saveSelection()}
            onChange={(e) => {
              if (e.target.value) applyCustomFontSize(e.target.value);
            }}
            className="h-7 px-1.5 rounded-l-lg border border-[#2B2B2B]/12 bg-white text-[11px] tabular-nums text-[#2B2B2B] outline-none focus:border-[#8A9A8B] cursor-pointer disabled:opacity-40"
          >
            <option value="" disabled>
              Size
            </option>
            {FONT_SIZE_PRESETS.map((sz) => (
              <option key={sz} value={String(sz)}>
                {sz}px
              </option>
            ))}
          </select>
          <input
            type="number"
            min={MIN_FONT_SIZE_PX}
            max={MAX_FONT_SIZE_PX}
            value={fontSizeInput}
            disabled={sourceMode}
            aria-label="Custom font size in pixels"
            title="Custom font size (8–96 px, press Enter to apply)"
            onMouseDown={() => saveSelection()}
            onChange={(e) => setFontSizeInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                applyCustomFontSize(fontSizeInput);
              }
            }}
            onBlur={() => {
              const num = Number.parseInt(fontSizeInput, 10);
              if (Number.isFinite(num) && num >= MIN_FONT_SIZE_PX && num <= MAX_FONT_SIZE_PX) {
                setFontSizeInput(String(num));
              }
            }}
            className="w-11 h-7 px-1 rounded-r-lg border border-l-0 border-[#2B2B2B]/12 bg-white text-[11px] tabular-nums text-center outline-none focus:border-[#8A9A8B] disabled:opacity-40"
          />
        </div>

        {divider}

        {/* Basic Inline Formatting */}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('bold')}
          disabled={sourceMode}
          aria-label="Bold"
          aria-pressed={activeFormats.bold}
          title="Bold (Ctrl+B)"
          className={toolBtn(activeFormats.bold)}
        >
          <Bold className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('italic')}
          disabled={sourceMode}
          aria-label="Italic"
          aria-pressed={activeFormats.italic}
          title="Italic (Ctrl+I)"
          className={toolBtn(activeFormats.italic)}
        >
          <Italic className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('underline')}
          disabled={sourceMode}
          aria-label="Underline"
          aria-pressed={activeFormats.underline}
          title="Underline (Ctrl+U)"
          className={toolBtn(activeFormats.underline)}
        >
          <Underline className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('strikeThrough')}
          disabled={sourceMode}
          aria-label="Strikethrough"
          aria-pressed={activeFormats.strikeThrough}
          title="Strikethrough"
          className={toolBtn(activeFormats.strikeThrough)}
        >
          <Strikethrough className="w-3.5 h-3.5" />
        </button>

        {/* Font Color & Highlight Popovers */}
        <div className="relative">
          <button
            type="button"
            disabled={sourceMode}
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelection();
            }}
            onClick={() => setOpenPopover((p) => (p === 'textColor' ? null : 'textColor'))}
            aria-label="Font color"
            aria-expanded={openPopover === 'textColor'}
            title="Font Color (picker or HEX)"
            className={`${toolBtn(openPopover === 'textColor')} flex flex-col items-center justify-center relative`}
          >
            <Baseline className="w-3.5 h-3.5" />
            <span
              className="block w-3.5 h-0.5 rounded-full -mt-0.5"
              style={{ backgroundColor: currentTextColor }}
            />
          </button>
          {openPopover === 'textColor' && !sourceMode && (
            <ColorPickerPopover
              title="Font Color"
              currentColor={currentTextColor}
              presets={TEXT_COLOR_PRESETS}
              clearLabel="Reset to Default Color"
              onApply={(hex) => {
                setCurrentTextColor(hex);
                applyInlineStyleToSelection('color', hex);
              }}
              onClear={() => applyInlineStyleToSelection('color', null)}
              onClose={() => setOpenPopover(null)}
            />
          )}
        </div>

        <div className="relative">
          <button
            type="button"
            disabled={sourceMode}
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelection();
            }}
            onClick={() => setOpenPopover((p) => (p === 'highlightColor' ? null : 'highlightColor'))}
            aria-label="Text highlight color"
            aria-expanded={openPopover === 'highlightColor'}
            title="Text Highlight / Background Color"
            className={`${toolBtn(openPopover === 'highlightColor')} flex flex-col items-center justify-center`}
          >
            <Highlighter className="w-3.5 h-3.5" />
            <span
              className="block w-3.5 h-0.5 rounded-full -mt-0.5 border border-[#2B2B2B]/15"
              style={{ backgroundColor: currentHighlightColor }}
            />
          </button>
          {openPopover === 'highlightColor' && !sourceMode && (
            <ColorPickerPopover
              title="Highlight Color"
              currentColor={currentHighlightColor}
              presets={HIGHLIGHT_COLOR_PRESETS}
              clearLabel="Clear Highlight"
              onApply={(hex) => {
                setCurrentHighlightColor(hex);
                applyInlineStyleToSelection('backgroundColor', hex);
              }}
              onClear={() => applyInlineStyleToSelection('backgroundColor', null)}
              onClose={() => setOpenPopover(null)}
            />
          )}
        </div>

        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => {
            preserveScrollPosition(() => {
              exec('removeFormat');
              applyInlineStyleToSelection('fontFamily', null);
              applyInlineStyleToSelection('fontSize', null);
              applyInlineStyleToSelection('color', null);
              applyInlineStyleToSelection('backgroundColor', null);
            });
          }}
          disabled={sourceMode}
          aria-label="Clear formatting"
          title="Remove Formatting"
          className={toolBtn()}
        >
          <RemoveFormatting className="w-3.5 h-3.5" />
        </button>

        {divider}

        {/* Text Alignment */}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('justifyLeft')}
          disabled={sourceMode}
          aria-label="Align text left"
          title="Align Left"
          className={toolBtn()}
        >
          <AlignLeft className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('justifyCenter')}
          disabled={sourceMode}
          aria-label="Align text center"
          title="Align Center"
          className={toolBtn()}
        >
          <AlignCenter className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('justifyRight')}
          disabled={sourceMode}
          aria-label="Align text right"
          title="Align Right"
          className={toolBtn()}
        >
          <AlignRight className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('justifyFull')}
          disabled={sourceMode}
          aria-label="Justify text"
          title="Justify"
          className={toolBtn()}
        >
          <AlignJustify className="w-3.5 h-3.5" />
        </button>

        {onChangeResponsiveAlignment && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => preserveScrollPosition(() => setAlignmentBarOpen((open) => !open))}
            disabled={sourceMode}
            aria-label="Responsive text alignment settings"
            aria-expanded={alignmentBarOpen}
            title="Desktop & Mobile Text Alignment"
            className={`px-2 py-1 rounded-lg text-[11px] font-medium cursor-pointer inline-flex items-center gap-1 disabled:opacity-40 transition-colors ${
              alignmentBarOpen || hasCustomResponsiveAlignment(responsiveAlignment)
                ? 'bg-[#FCE4EC] text-[#2B2B2B] border border-[#2B2B2B]/15'
                : 'text-[#2B2B2B] hover:bg-white'
            }`}
          >
            <MonitorSmartphone className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Responsive Align</span>
          </button>
        )}

        {divider}

        {/* Lists & Indentation */}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('insertUnorderedList')}
          disabled={sourceMode}
          aria-label="Bullet list"
          title="Bullet List"
          className={toolBtn()}
        >
          <List className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('insertOrderedList')}
          disabled={sourceMode}
          aria-label="Numbered list"
          title="Numbered List"
          className={toolBtn()}
        >
          <ListOrdered className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('outdent')}
          disabled={sourceMode}
          aria-label="Decrease indent"
          title="Decrease Indent"
          className={toolBtn()}
        >
          <IndentDecrease className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('indent')}
          disabled={sourceMode}
          aria-label="Increase indent"
          title="Increase Indent"
          className={toolBtn()}
        >
          <IndentIncrease className="w-3.5 h-3.5" />
        </button>

        {divider}

        {/* Links, Image, Table, HR, Special Characters */}
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={handleOpenLinkBar}
          disabled={sourceMode}
          aria-label={activeFormats.inLink ? 'Edit link' : 'Insert link'}
          title={activeFormats.inLink ? 'Edit Hyperlink (Ctrl+K)' : 'Insert Hyperlink (Ctrl+K)'}
          className={toolBtn(linkOpen || activeFormats.inLink)}
        >
          <Link2 className="w-3.5 h-3.5" />
        </button>
        {activeFormats.inLink && !sourceMode && (
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelection();
            }}
            onClick={handleRemoveLink}
            aria-label="Unlink"
            title="Remove Hyperlink"
            className={toolBtn()}
          >
            <Unlink className="w-3.5 h-3.5" />
          </button>
        )}

        <div className="relative">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelection();
            }}
            onClick={() => setOpenPopover((p) => (p === 'linksColor' ? null : 'linksColor'))}
            aria-label="All links color"
            aria-expanded={openPopover === 'linksColor'}
            title="Set Color for All Links in Post"
            className={`px-2 py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors flex flex-col items-center justify-center ${
              openPopover === 'linksColor'
                ? 'bg-[#2B2B2B] text-white'
                : 'text-[#2B2B2B] hover:bg-white'
            }`}
          >
            <span className="inline-flex items-center gap-1">
              <Palette className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Links Color</span>
            </span>
            <span
              className="block w-full h-0.5 rounded-full mt-0.5 border border-[#2B2B2B]/15"
              style={{
                backgroundColor:
                  currentAllLinksColor === 'reset'
                    ? '#5E6E5F'
                    : currentAllLinksColor === 'inherit'
                      ? '#2B2B2B'
                      : currentAllLinksColor,
              }}
              aria-hidden="true"
            />
          </button>
          {openPopover === 'linksColor' && (
            <AllLinksColorPopover
              linkCount={linkCount}
              currentColor={currentAllLinksColor}
              onApply={handleApplyAllLinksColor}
              onClose={() => setOpenPopover(null)}
            />
          )}
        </div>

        <button
          type="button"
          disabled={uploading}
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => {
            saveSelection();
            setUploadError(null);
            setOpenPopover(null);
            fileInputRef.current?.click();
          }}
          aria-label="Insert image"
          title="Upload Image to Cloudinary & Insert (supports paste & drag-drop)"
          className="px-2 py-1 rounded-lg text-[11px] font-medium hover:bg-white cursor-pointer flex items-center gap-1 disabled:opacity-40 text-[#2B2B2B]"
        >
          <ImagePlus className="w-3.5 h-3.5" />
          <span>{uploading ? 'Uploading...' : 'Image'}</span>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleImageFile}
          className="hidden"
        />

        <div className="relative">
          <button
            type="button"
            disabled={sourceMode}
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelection();
            }}
            onClick={() => setOpenPopover((p) => (p === 'table' ? null : 'table'))}
            aria-label="Insert table"
            aria-expanded={openPopover === 'table'}
            title="Insert Table"
            className={toolBtn(openPopover === 'table' || activeFormats.inTable)}
          >
            <Table2 className="w-3.5 h-3.5" />
          </button>
          {openPopover === 'table' && !sourceMode && (
            <TablePickerPopover
              onInsert={handleInsertTable}
              onClose={() => setOpenPopover(null)}
            />
          )}
        </div>

        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => {
            const hr = document.createElement('hr');
            insertHtmlNodeAtCaret(hr, true);
          }}
          disabled={sourceMode}
          aria-label="Insert horizontal divider"
          title="Insert Horizontal Divider"
          className={toolBtn()}
        >
          <Minus className="w-3.5 h-3.5" />
        </button>

        <div className="relative">
          <button
            type="button"
            disabled={sourceMode}
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelection();
            }}
            onClick={() => setOpenPopover((p) => (p === 'specialChars' ? null : 'specialChars'))}
            aria-label="Insert special character"
            aria-expanded={openPopover === 'specialChars'}
            title="Special Characters"
            className={toolBtn(openPopover === 'specialChars')}
          >
            <Omega className="w-3.5 h-3.5" />
          </button>
          {openPopover === 'specialChars' && !sourceMode && (
            <SpecialCharsPopover
              onSelect={(char) => insertHtmlNodeAtCaret(document.createTextNode(char), false)}
              onClose={() => setOpenPopover(null)}
            />
          )}
        </div>

        {/* Right Controls: Expand Height & HTML Source */}
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => preserveScrollPosition(() => setExpanded((v) => !v))}
            aria-label={expanded ? 'Compact editor height' : 'Expand editor height'}
            title={expanded ? 'Compact height' : 'Expand editor height'}
            className={toolBtn(expanded)}
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={toggleSourceMode}
            aria-pressed={sourceMode}
            className={`px-2 py-1 rounded-lg text-[11px] font-medium cursor-pointer flex items-center gap-1 ${
              sourceMode ? 'bg-[#2B2B2B] text-white' : 'text-[#2B2B2B] hover:bg-white'
            }`}
          >
            <Code className="w-3.5 h-3.5" />
            <span>{sourceMode ? 'Visual' : 'HTML'}</span>
          </button>
        </div>
      </div>

      {/* Contextual Error / Link / Table / Image Inspector Bars */}
      {uploadError && (
        <div className="px-3 py-2 bg-rose-50 border-b border-rose-200 text-[11px] text-rose-800">
          {uploadError}
        </div>
      )}

      {onChangeResponsiveAlignment && alignmentBarOpen && !sourceMode && (
        <ResponsiveAlignmentBar
          value={responsiveAlignment || {}}
          previewMode={alignmentPreview}
          inlineAlignCount={inlineAlignCount}
          onChange={(next) => preserveScrollPosition(() => onChangeResponsiveAlignment(next))}
          onChangePreview={(mode) => {
            preserveScrollPosition(() => {
              setAlignmentPreview(mode);
              setOverlayRevision((r) => r + 1);
            });
          }}
        />
      )}

      {linkOpen && !sourceMode && (
        <LinkBar
          url={linkUrl}
          label={linkLabel}
          openInNewTab={linkOpenNewTab}
          isEditingExisting={linkEditingExisting}
          error={linkError}
          onChangeUrl={setLinkUrl}
          onChangeLabel={setLinkLabel}
          onChangeOpenInNewTab={setLinkOpenNewTab}
          onApply={handleApplyLink}
          onRemove={handleRemoveLink}
          onCancel={() => {
            preserveScrollPosition(() => {
              setLinkOpen(false);
              setLinkError(null);
              activeAnchorRef.current = null;
            });
          }}
        />
      )}

      {!sourceMode && activeFormats.inTable && !selectedImg && (
        <TableActionsBar
          onAddRow={(where) => handleTableRowAction(where)}
          onDeleteRow={() => handleTableRowAction('delete')}
          onAddCol={(where) => handleTableColAction(where)}
          onDeleteCol={() => handleTableColAction('delete')}
          onDeleteTable={handleDeleteTable}
        />
      )}

      {!sourceMode && selectedImg && selectedImgMeta && (
        <ImageInspectorBar
          meta={selectedImgMeta}
          editorWidth={editorRef.current ? Math.round(editorRef.current.clientWidth - 32) : 680}
          lockAspect={lockAspect}
          onToggleLock={() => setLockAspect((v) => !v)}
          onChangeDimensions={handleInspectorDimensions}
          onChangeAlign={handleInspectorAlign}
          onChangeAlt={handleInspectorAlt}
          onChangeCaption={handleInspectorCaption}
          onResetSize={handleResetImageSize}
          onDelete={handleDeleteSelectedImage}
          onClose={clearImageSelection}
        />
      )}

      {/* Scrollable Screen-Aware Writing Area */}
      {sourceMode ? (
        <textarea
          aria-label="HTML source editor"
          value={value}
          onChange={(e) => emitChange(e.target.value)}
          onBlur={(e) => {
            scheduleEditorBlur(e.relatedTarget);
          }}
          className={`w-full min-w-0 p-4 font-mono text-xs outline-none bg-white overflow-y-auto resize-none ${
            expanded ? 'h-[76vh] max-h-[82vh]' : 'h-[clamp(340px,54vh,640px)] max-h-[72vh]'
          }`}
        />
      ) : (
        <div
          ref={scrollContainerRef}
          data-testid="editor-scroll-container"
          className={`bb-editor-scroll overflow-y-auto overflow-x-hidden w-full min-w-0 ${
            alignmentPreview === 'mobile' ? 'bg-[#FAF6F8] px-2 sm:px-4' : 'bg-white'
          } ${
            expanded ? 'h-[76vh] max-h-[82vh]' : 'h-[clamp(340px,54vh,640px)] max-h-[72vh]'
          }`}
        >
          <div
            ref={stageRef}
            data-testid="editor-stage"
            className={`relative min-h-full min-w-0 ${
              alignmentPreview === 'mobile'
                ? 'w-full max-w-[390px] mx-auto bg-white border-x border-[#2B2B2B]/12'
                : 'w-full'
            }`}
          >
            <div
              ref={editorRef}
              role="textbox"
              aria-multiline="true"
              aria-label="Article content editor"
              contentEditable
              suppressContentEditableWarning
              {...alignmentAttrs}
              onInput={(e) => {
                emitChange(e.currentTarget.innerHTML);
                if (selectedImg) setOverlayRevision((r) => r + 1);
              }}
              onClick={handleEditorClick}
              onKeyDown={handleEditorKeyDown}
              onPaste={handlePaste}
              onDragOver={(e) => {
                if (Array.from(e.dataTransfer?.types || []).includes('Files')) {
                  e.preventDefault();
                  setIsDraggingImage(true);
                }
              }}
              onDragLeave={() => setIsDraggingImage(false)}
              onDrop={handleDrop}
              onKeyUp={() => saveSelection(false)}
              onMouseUp={() => saveSelection(false)}
              onBlur={(e) => {
                saveSelection(true);
                scheduleEditorBlur(e.relatedTarget);
              }}
              className={`w-full min-w-0 max-w-none min-h-[320px] p-4 sm:p-5 pb-10 outline-none bb-prose bb-editor-content text-sm transition-colors ${
                isDraggingImage ? 'bg-[#FFF0F5]/70 ring-2 ring-inset ring-[#8A9A8B]' : ''
              }`}
            />
            <ImageResizeOverlay
              selectedImg={selectedImg}
              stageRef={stageRef}
              editorRef={editorRef}
              lockAspect={lockAspect}
              revision={overlayRevision}
              onResizePreview={(width, height) => {
                setSelectedImgMeta((prev) => (prev ? { ...prev, width, height } : prev));
              }}
              onResizeCommit={(nextMeta) => {
                setSelectedImgMeta(nextMeta);
                if (editorRef.current) emitChange(editorRef.current.innerHTML);
              }}
            />
          </div>
        </div>
      )}

      {/* Status Footer: Live Word Count, Character Count, H2 TOC Count */}
      <div className="rounded-b-xl border-t border-[#2B2B2B]/10 bg-[#FFF0F5]/55 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B6266]">
        <div className="flex flex-wrap items-center gap-2 tabular-nums">
          <span data-testid="editor-word-count">
            {stats.words.toLocaleString()} {stats.words === 1 ? 'word' : 'words'}
          </span>
          <span aria-hidden="true">·</span>
          <span data-testid="editor-char-count">
            {stats.chars.toLocaleString()} {stats.chars === 1 ? 'character' : 'characters'}
          </span>
          <span aria-hidden="true">·</span>
          <span
            data-testid="editor-toc-status"
            className={
              hasTocSetting && !tocEnabled ? 'text-[#6B6266]' : 'text-[#5E6E5F] font-medium'
            }
          >
            {hasTocSetting
              ? tocEnabled
                ? `${tocCount} H2 TOC ${tocCount === 1 ? 'section' : 'sections'} · ON`
                : `${tocCount} H2 ${tocCount === 1 ? 'heading' : 'headings'} · Top TOC OFF`
              : `${tocCount} H2 TOC ${tocCount === 1 ? 'section' : 'sections'}`}
          </span>
        </div>
        <div className="text-[11px] text-[#6B6266]">
          {draftNotice || 'Click any image to resize, align, or add a caption'}
        </div>
      </div>
    </div>
  );
}
