'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  Code,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  Pilcrow,
  Quote,
} from 'lucide-react';
import { uploadToCloudinary } from '@/lib/cloudinary';
import { isExternalHref } from '@/lib/sanitize';

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  onUploadImage?: (file: File) => Promise<string | null>;
}

export default function RichTextEditor({
  value,
  onChange,
  onUploadImage,
}: RichTextEditorProps) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const lastEmittedRef = useRef<string>('');
  const prevSourceModeRef = useRef<boolean>(false);

  const [sourceMode, setSourceMode] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDraggingImage, setIsDraggingImage] = useState(false);

  const tocCount = useMemo(() => {
    const matches = (value || '').match(/<h2\b[^>]*>[\s\S]*?<\/h2>/gi);
    return matches ? matches.length : 0;
  }, [value]);

  // Sync external prop changes or returning from HTML source mode without clobbering active typing cursor
  useEffect(() => {
    const exitedSourceMode = prevSourceModeRef.current && !sourceMode;
    prevSourceModeRef.current = sourceMode;

    if (!sourceMode && editorRef.current) {
      const normalized = value || '';
      if (
        exitedSourceMode ||
        (normalized !== lastEmittedRef.current && editorRef.current.innerHTML !== normalized)
      ) {
        editorRef.current.innerHTML = normalized;
        lastEmittedRef.current = normalized;
      }
    }
  }, [value, sourceMode]);

  const emitChange = (html: string) => {
    lastEmittedRef.current = html;
    onChange(html);
  };

  const saveSelection = () => {
    if (typeof window === 'undefined' || !editorRef.current) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (editorRef.current.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  };

  const restoreSelection = (): Range | null => {
    if (typeof window === 'undefined' || !editorRef.current) return null;
    const sel = window.getSelection();
    const saved = savedRangeRef.current;
    if (saved && editorRef.current.contains(saved.commonAncestorContainer)) {
      sel?.removeAllRanges();
      sel?.addRange(saved);
      return saved;
    }
    return null;
  };

  const findEnclosingBlock = (node: Node | null): HTMLElement | null => {
    let cur: Node | null = node;
    while (cur && cur !== editorRef.current) {
      if (
        cur instanceof HTMLElement &&
        /^(P|DIV|H1|H2|H3|H4|BLOCKQUOTE|LI)$/i.test(cur.tagName)
      ) {
        return cur;
      }
      cur = cur.parentNode;
    }
    return null;
  };

  const applyBlockTag = (targetTag: 'h2' | 'h3' | 'p' | 'blockquote') => {
    if (sourceMode || !editorRef.current) return;
    editorRef.current.focus();
    const restored = restoreSelection();

    const sel = window.getSelection();
    if (!restored && sel && sel.rangeCount === 0) {
      const range = document.createRange();
      range.selectNodeContents(editorRef.current);
      range.collapse(false);
      sel.addRange(range);
    }

    // Try standard execCommand first, then guarantee DOM tag conversion if browser ignores or wraps oddly
    try {
      document.execCommand('formatBlock', false, `<${targetTag}>`);
    } catch {
      try {
        document.execCommand('formatBlock', false, targetTag.toUpperCase());
      } catch {
        // Fallback below handles block replacement directly
      }
    }

    const activeSel = window.getSelection();
    const anchorNode = activeSel?.anchorNode || null;
    const enclosing = findEnclosingBlock(anchorNode);

    if (enclosing && enclosing.tagName.toLowerCase() !== targetTag && enclosing.tagName !== 'LI') {
      const replacement = document.createElement(targetTag);
      replacement.innerHTML = enclosing.innerHTML || '<br>';
      enclosing.replaceWith(replacement);

      const nextRange = document.createRange();
      nextRange.selectNodeContents(replacement);
      nextRange.collapse(false);
      activeSel?.removeAllRanges();
      activeSel?.addRange(nextRange);
    } else if (!enclosing && editorRef.current) {
      if (anchorNode && anchorNode !== editorRef.current && anchorNode.parentNode === editorRef.current) {
        const replacement = document.createElement(targetTag);
        if (anchorNode.nodeType === Node.TEXT_NODE) {
          replacement.textContent = anchorNode.textContent || 'Section Heading';
          editorRef.current.replaceChild(replacement, anchorNode);
        } else {
          replacement.innerHTML = (anchorNode as HTMLElement).innerHTML || 'Section Heading';
          editorRef.current.replaceChild(replacement, anchorNode);
        }
        const nextRange = document.createRange();
        nextRange.selectNodeContents(replacement);
        nextRange.collapse(false);
        activeSel?.removeAllRanges();
        activeSel?.addRange(nextRange);
      } else if (!editorRef.current.innerHTML.trim()) {
        const replacement = document.createElement(targetTag);
        replacement.textContent =
          targetTag === 'h2' ? 'Section Heading' : targetTag === 'h3' ? 'Subheading' : '';
        if (!replacement.textContent) replacement.innerHTML = '<br>';
        editorRef.current.appendChild(replacement);
        const nextRange = document.createRange();
        nextRange.selectNodeContents(replacement);
        activeSel?.removeAllRanges();
        activeSel?.addRange(nextRange);
      }
    }

    saveSelection();
    emitChange(editorRef.current.innerHTML);
  };

  const exec = (cmd: string, arg?: string) => {
    if (sourceMode) return;
    editorRef.current?.focus();
    restoreSelection();
    document.execCommand(cmd, false, arg);
    if (editorRef.current) {
      saveSelection();
      emitChange(editorRef.current.innerHTML);
    }
  };

  const handleApplyLink = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = linkUrl.trim();
    if (!/^(\/|#|https?:\/\/)/i.test(trimmed)) {
      setLinkError('URL must start with https://, http://, /, or #');
      return;
    }
    setLinkError(null);
    exec('createLink', trimmed);
    if (editorRef.current && isExternalHref(trimmed, window.location.hostname)) {
      const anchors = Array.from(editorRef.current.querySelectorAll('a'));
      for (const anchor of anchors) {
        const rawHref = anchor.getAttribute('href') || '';
        if (rawHref === trimmed || anchor.href === trimmed) {
          anchor.setAttribute('target', '_blank');
          anchor.setAttribute('rel', 'noopener noreferrer');
        }
      }
      emitChange(editorRef.current.innerHTML);
    }
    setLinkUrl('');
    setLinkOpen(false);
  };

  const insertUploadedImageAtCaret = (uploadedUrl: string, altText: string) => {
    if (!editorRef.current) return;
    editorRef.current.focus();

    const img = document.createElement('img');
    img.src = uploadedUrl;
    img.alt = altText.replace(/\.[^.]+$/, '') || 'Editorial image';
    img.className = 'rounded-xl my-3 max-w-full h-auto';

    const range = restoreSelection();
    if (range) {
      range.deleteContents();
      const spacer = document.createTextNode('\u00A0');
      range.insertNode(spacer);
      range.insertNode(img);
      range.setStartAfter(spacer);
      range.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      savedRangeRef.current = range.cloneRange();
    } else {
      const wrapper = document.createElement('p');
      wrapper.appendChild(img);
      editorRef.current.appendChild(wrapper);
      const after = document.createElement('p');
      after.innerHTML = '<br>';
      editorRef.current.appendChild(after);
    }

    emitChange(editorRef.current.innerHTML);
  };

  const uploadAndInsertFile = async (file: File) => {
    setUploadError(null);
    setUploading(true);
    try {
      const uploadedUrl = onUploadImage
        ? await onUploadImage(file)
        : await uploadToCloudinary(file);
      if (!uploadedUrl) {
        setUploadError('Image upload did not return a Cloudinary URL. Please try again.');
        return;
      }
      if (sourceMode) {
        const imgTag = `\n<p><img src="${uploadedUrl}" alt="${file.name.replace(/\.[^.]+$/, '') || 'Editorial image'}" /></p>\n`;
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

  const toggleSourceMode = () => {
    if (!sourceMode && editorRef.current) {
      emitChange(editorRef.current.innerHTML);
    }
    setSourceMode((v) => !v);
  };

  return (
    <div className="border border-[#2B2B2B]/15 rounded-xl overflow-hidden bg-white">
      <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 bg-[#FFF0F5] border-b border-[#2B2B2B]/10">
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => applyBlockTag('h2')}
          disabled={sourceMode}
          title="Section Heading (H2 — adds to Auto Table of Contents)"
          className="px-2 py-1.5 rounded-lg text-xs font-medium hover:bg-white cursor-pointer flex items-center gap-1 disabled:opacity-40"
        >
          <Heading2 className="w-3.5 h-3.5" />
          <span>H2</span>
        </button>
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => applyBlockTag('h3')}
          disabled={sourceMode}
          title="Subheading (H3)"
          className="px-2 py-1.5 rounded-lg text-xs font-medium hover:bg-white cursor-pointer flex items-center gap-1 disabled:opacity-40"
        >
          <Heading3 className="w-3.5 h-3.5" />
          <span>H3</span>
        </button>
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => applyBlockTag('p')}
          disabled={sourceMode}
          title="Normal Paragraph"
          className="p-1.5 rounded-lg hover:bg-white cursor-pointer disabled:opacity-40"
        >
          <Pilcrow className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('bold')}
          disabled={sourceMode}
          title="Bold"
          className="p-1.5 rounded-lg hover:bg-white cursor-pointer disabled:opacity-40"
        >
          <Bold className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('italic')}
          disabled={sourceMode}
          title="Italic"
          className="p-1.5 rounded-lg hover:bg-white cursor-pointer disabled:opacity-40"
        >
          <Italic className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('insertUnorderedList')}
          disabled={sourceMode}
          title="Bullet List"
          className="p-1.5 rounded-lg hover:bg-white cursor-pointer disabled:opacity-40"
        >
          <List className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => applyBlockTag('blockquote')}
          disabled={sourceMode}
          title="Quote"
          className="p-1.5 rounded-lg hover:bg-white cursor-pointer disabled:opacity-40"
        >
          <Quote className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => {
            saveSelection();
            setLinkError(null);
            setLinkOpen((v) => !v);
          }}
          disabled={sourceMode}
          title="Insert Link"
          className={`p-1.5 rounded-lg hover:bg-white cursor-pointer disabled:opacity-40 ${
            linkOpen ? 'bg-white' : ''
          }`}
        >
          <Link2 className="w-3.5 h-3.5" />
        </button>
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
            fileInputRef.current?.click();
          }}
          title="Upload Image to Cloudinary & Insert (also supports paste & drag-drop)"
          className="px-2 py-1.5 rounded-lg text-xs font-medium hover:bg-white cursor-pointer flex items-center gap-1 disabled:opacity-40"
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

        <div className="ml-auto flex items-center gap-2">
          <span className="text-[11px] text-[#5E6E5F] font-medium hidden sm:inline">
            {tocCount} H2 TOC {tocCount === 1 ? 'section' : 'sections'}
          </span>
          <button
            type="button"
            onClick={toggleSourceMode}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer flex items-center gap-1 ${
              sourceMode ? 'bg-[#2B2B2B] text-white' : 'hover:bg-white'
            }`}
          >
            <Code className="w-3.5 h-3.5" />
            <span>{sourceMode ? 'Visual Editor' : 'HTML Source'}</span>
          </button>
        </div>
      </div>

      {uploadError && (
        <div className="px-3 py-2 bg-rose-50 border-b border-rose-200 text-[11px] text-rose-800">
          {uploadError}
        </div>
      )}

      {linkOpen && !sourceMode && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-[#FFF0F5]/60 border-b border-[#2B2B2B]/10">
          <input
            type="url"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleApplyLink(e);
              }
            }}
            placeholder="https://example.com or /post/slug"
            className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-[#2B2B2B]/15 text-xs bg-white outline-none focus:border-[#8A9A8B]"
          />
          <button
            type="button"
            onClick={handleApplyLink}
            className="px-3 py-1.5 rounded-lg bg-[#2B2B2B] text-white text-xs font-medium cursor-pointer"
          >
            Apply Link
          </button>
          <button
            type="button"
            onClick={() => {
              setLinkOpen(false);
              setLinkError(null);
            }}
            className="px-2.5 py-1.5 rounded-lg border border-[#2B2B2B]/15 text-xs bg-white cursor-pointer"
          >
            Cancel
          </button>
          {linkError && <span className="w-full text-[11px] text-rose-700">{linkError}</span>}
        </div>
      )}

      {sourceMode ? (
        <textarea
          rows={12}
          value={value}
          onChange={(e) => emitChange(e.target.value)}
          className="w-full p-4 font-mono text-xs outline-none bg-white"
        />
      ) : (
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={(e) => emitChange(e.currentTarget.innerHTML)}
          onPaste={handlePaste}
          onDragOver={(e) => {
            if (Array.from(e.dataTransfer?.types || []).includes('Files')) {
              e.preventDefault();
              setIsDraggingImage(true);
            }
          }}
          onDragLeave={() => setIsDraggingImage(false)}
          onDrop={handleDrop}
          onKeyUp={saveSelection}
          onMouseUp={saveSelection}
          onBlur={saveSelection}
          className={`min-h-[260px] p-4 outline-none bb-prose text-sm transition-colors ${
            isDraggingImage ? 'bg-[#FFF0F5]/70 ring-2 ring-inset ring-[#8A9A8B]' : ''
          }`}
        />
      )}
    </div>
  );
}
