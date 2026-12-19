'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Monitor,
  RotateCcw,
  Smartphone,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import {
  AlignmentPreviewMode,
  AllLinksColorValue,
  hasCustomResponsiveAlignment,
  LINK_COLOR_PRESETS,
  LINK_COLOR_QUICK_OPTIONS,
  normalizeHexColor,
  ResponsiveTextAlignment,
  SPECIAL_CHARACTERS,
  TEXT_ALIGNMENT_OPTIONS,
  TextAlignmentValue,
} from '@/lib/editorUtils';

interface ColorPickerPopoverProps {
  title: string;
  currentColor: string;
  presets: string[];
  clearLabel: string;
  onApply: (hex: string) => void;
  onClear: () => void;
  onClose: () => void;
}

export function ColorPickerPopover({
  title,
  currentColor,
  presets,
  clearLabel,
  onApply,
  onClear,
  onClose,
}: ColorPickerPopoverProps) {
  const initialHex = normalizeHexColor(currentColor) || presets[0] || '#2B2B2B';
  const [hexInput, setHexInput] = useState(initialHex);
  const [pickerValue, setPickerValue] = useState(initialHex);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const normalized = normalizeHexColor(currentColor);
    if (normalized) {
      setHexInput(normalized);
      setPickerValue(normalized);
    }
  }, [currentColor]);

  const handleApplyHex = (e?: React.FormEvent) => {
    e?.preventDefault();
    const normalized = normalizeHexColor(hexInput);
    if (!normalized) {
      setError('Enter a valid HEX code (e.g. #FF5733)');
      return;
    }
    setError(null);
    onApply(normalized);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-label={title}
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed sm:absolute left-1/2 -translate-x-1/2 sm:left-0 sm:translate-x-0 top-28 sm:top-full sm:mt-1.5 z-40 w-[min(15.5rem,calc(100vw-2rem))] rounded-xl bg-white border border-[#2B2B2B]/15 shadow-[0_14px_34px_rgba(43,43,43,0.16)] p-3 space-y-2.5"
    >
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold text-[#2B2B2B]">{title}</span>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClose}
          aria-label={`Close ${title.toLowerCase()}`}
          className="p-0.5 rounded hover:bg-[#FFF0F5] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1.5">
        {presets.map((hex) => (
          <button
            key={hex}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onApply(hex);
              onClose();
            }}
            aria-label={`${title} ${hex}`}
            title={hex}
            style={{ backgroundColor: hex }}
            className="w-6 h-6 rounded border border-[#2B2B2B]/20 cursor-pointer hover:scale-110 transition-transform"
          />
        ))}
      </div>

      <div className="flex items-center gap-1.5 pt-1 border-t border-[#2B2B2B]/10">
        <input
          type="color"
          value={pickerValue}
          onChange={(e) => {
            const next = e.target.value.toUpperCase();
            setPickerValue(next);
            setHexInput(next);
            setError(null);
          }}
          aria-label={`${title} visual picker`}
          className="w-8 h-7 rounded border border-[#2B2B2B]/15 cursor-pointer bg-white p-0.5 shrink-0"
        />
        <input
          type="text"
          value={hexInput}
          onChange={(e) => {
            setHexInput(e.target.value);
            const norm = normalizeHexColor(e.target.value);
            if (norm) setPickerValue(norm);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleApplyHex();
            }
          }}
          placeholder="#FF5733"
          aria-label={`${title} HEX code`}
          className="flex-1 min-w-0 px-2 py-1 rounded border border-[#2B2B2B]/15 text-[11px] font-mono uppercase outline-none focus:border-[#8A9A8B]"
        />
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => handleApplyHex()}
          className="px-2 py-1 rounded bg-[#2B2B2B] text-white text-[11px] font-medium cursor-pointer hover:bg-[#8A9A8B]"
        >
          Apply
        </button>
      </div>

      {error && <div className="text-[10px] text-rose-700">{error}</div>}

      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          onClear();
          onClose();
        }}
        className="w-full py-1 rounded border border-[#2B2B2B]/15 text-[11px] text-[#2B2B2B] hover:bg-[#FFF0F5] cursor-pointer"
      >
        {clearLabel}
      </button>
    </div>
  );
}

interface AllLinksColorPopoverProps {
  linkCount: number;
  currentColor: AllLinksColorValue;
  onApply: (color: AllLinksColorValue) => void;
  onClose: () => void;
}

export function AllLinksColorPopover({
  linkCount,
  currentColor,
  onApply,
  onClose,
}: AllLinksColorPopoverProps) {
  const initialHex = normalizeHexColor(currentColor) || '#1D4ED8';
  const [hexInput, setHexInput] = useState(initialHex);
  const [pickerValue, setPickerValue] = useState(initialHex);
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  useEffect(() => {
    const normalized = normalizeHexColor(currentColor);
    if (normalized) {
      setHexInput(normalized);
      setPickerValue(normalized);
    }
  }, [currentColor]);

  const applyChoice = (choice: AllLinksColorValue, label: string) => {
    onApply(choice);
    setError(null);
    if (linkCount > 0) {
      setStatusNote(`Applied ${label} to ${linkCount} ${linkCount === 1 ? 'link' : 'links'}`);
    } else {
      setStatusNote('No links found in this post yet');
    }
  };

  const handleApplyHex = () => {
    const normalized = normalizeHexColor(hexInput);
    if (!normalized) {
      setError('Enter a valid HEX code (e.g. #1D4ED8)');
      return;
    }
    setPickerValue(normalized);
    setHexInput(normalized);
    applyChoice(normalized, normalized);
  };

  const isSelected = (val: AllLinksColorValue) => {
    const normA = normalizeHexColor(currentColor);
    const normB = normalizeHexColor(val);
    if (normA && normB) return normA === normB;
    return currentColor === val;
  };

  return (
    <div
      role="dialog"
      aria-label="All Links Color"
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed sm:absolute left-1/2 -translate-x-1/2 sm:left-0 sm:translate-x-0 top-28 sm:top-full sm:mt-1.5 z-40 w-[min(17.5rem,calc(100vw-2rem))] rounded-xl bg-white border border-[#2B2B2B]/15 shadow-[0_14px_34px_rgba(43,43,43,0.16)] p-3 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-semibold text-[#2B2B2B]">All Links Color</span>
          <span className="text-[10px] text-[#6B6266] tabular-nums">
            ({linkCount} {linkCount === 1 ? 'link' : 'links'})
          </span>
        </div>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClose}
          aria-label="Close all links color dialog"
          className="p-0.5 rounded hover:bg-[#FFF0F5] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {LINK_COLOR_QUICK_OPTIONS.map((opt) => {
          const active = isSelected(opt.value);
          return (
            <button
              key={opt.label}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyChoice(opt.value, opt.label)}
              aria-pressed={active}
              title={opt.description}
              className={`px-1.5 py-1.5 rounded-lg border text-[11px] font-medium flex flex-col items-center gap-1 cursor-pointer transition-colors ${
                active
                  ? 'border-[#2B2B2B] bg-[#FFF0F5] text-[#2B2B2B]'
                  : 'border-[#2B2B2B]/15 bg-white text-[#2B2B2B] hover:bg-[#FAF6F8]'
              }`}
            >
              {opt.swatch ? (
                <span
                  className="w-4 h-4 rounded-full border border-[#2B2B2B]/20"
                  style={{ backgroundColor: opt.swatch }}
                  aria-hidden="true"
                />
              ) : (
                <span
                  className="w-4 h-4 rounded-full border border-dashed border-[#2B2B2B]/50 flex items-center justify-center text-[9px] font-semibold text-[#2B2B2B]"
                  aria-hidden="true"
                >
                  A
                </span>
              )}
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-7 gap-1.5">
        {LINK_COLOR_PRESETS.map((hex) => (
          <button
            key={hex}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyChoice(hex, hex)}
            aria-label={`All links color ${hex}`}
            title={hex}
            style={{ backgroundColor: hex }}
            className={`w-6 h-6 rounded border cursor-pointer hover:scale-110 transition-transform ${
              isSelected(hex) ? 'ring-2 ring-[#2B2B2B] ring-offset-1 border-white' : 'border-[#2B2B2B]/20'
            }`}
          />
        ))}
      </div>

      <div className="flex items-center gap-1.5 pt-1 border-t border-[#2B2B2B]/10">
        <input
          type="color"
          value={pickerValue}
          onChange={(e) => {
            const next = e.target.value.toUpperCase();
            setPickerValue(next);
            setHexInput(next);
            setError(null);
          }}
          aria-label="All links color visual picker"
          className="w-8 h-7 rounded border border-[#2B2B2B]/15 cursor-pointer bg-white p-0.5 shrink-0"
        />
        <input
          type="text"
          value={hexInput}
          onChange={(e) => {
            setHexInput(e.target.value);
            const norm = normalizeHexColor(e.target.value);
            if (norm) setPickerValue(norm);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleApplyHex();
            }
          }}
          placeholder="#1D4ED8"
          aria-label="All links color HEX code"
          className="flex-1 min-w-0 px-2 py-1 rounded border border-[#2B2B2B]/15 text-[11px] font-mono uppercase outline-none focus:border-[#8A9A8B]"
        />
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleApplyHex}
          className="px-2 py-1 rounded bg-[#2B2B2B] text-white text-[11px] font-medium cursor-pointer hover:bg-[#8A9A8B]"
        >
          Apply
        </button>
      </div>

      {error && <div className="text-[10px] text-rose-700">{error}</div>}
      {!error && statusNote && (
        <div data-testid="links-color-status" className="text-[10px] text-[#5E6E5F] font-medium">
          {statusNote}
        </div>
      )}

      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => applyChoice('reset', 'default theme color')}
        className="w-full py-1 rounded border border-[#2B2B2B]/15 text-[11px] text-[#2B2B2B] hover:bg-[#FFF0F5] cursor-pointer"
      >
        Reset to Default Theme
      </button>
    </div>
  );
}

interface TablePickerPopoverProps {
  onInsert: (rows: number, cols: number, includeHeader: boolean) => void;
  onClose: () => void;
}

export function TablePickerPopover({ onInsert, onClose }: TablePickerPopoverProps) {
  const [rows, setRows] = useState(3);
  const [cols, setCols] = useState(3);
  const [includeHeader, setIncludeHeader] = useState(true);

  const clampRows = (n: number) => Math.max(1, Math.min(12, Math.round(n || 1)));
  const clampCols = (n: number) => Math.max(1, Math.min(8, Math.round(n || 1)));

  return (
    <div
      role="dialog"
      aria-label="Insert Table"
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed sm:absolute left-1/2 -translate-x-1/2 sm:left-0 sm:translate-x-0 top-28 sm:top-full sm:mt-1.5 z-40 w-[min(14.5rem,calc(100vw-2rem))] rounded-xl bg-white border border-[#2B2B2B]/15 shadow-[0_14px_34px_rgba(43,43,43,0.16)] p-3 space-y-2.5"
    >
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold text-[#2B2B2B]">Insert Table</span>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClose}
          aria-label="Close insert table dialog"
          className="p-0.5 rounded hover:bg-[#FFF0F5] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor="rte-table-rows" className="block text-[10px] text-[#6B6266] mb-0.5">
            Rows
          </label>
          <input
            id="rte-table-rows"
            type="number"
            min={1}
            max={12}
            value={rows}
            onChange={(e) => setRows(clampRows(Number.parseInt(e.target.value, 10)))}
            className="w-full px-2 py-1 rounded border border-[#2B2B2B]/15 text-xs tabular-nums outline-none focus:border-[#8A9A8B]"
          />
        </div>
        <div>
          <label htmlFor="rte-table-cols" className="block text-[10px] text-[#6B6266] mb-0.5">
            Columns
          </label>
          <input
            id="rte-table-cols"
            type="number"
            min={1}
            max={8}
            value={cols}
            onChange={(e) => setCols(clampCols(Number.parseInt(e.target.value, 10)))}
            className="w-full px-2 py-1 rounded border border-[#2B2B2B]/15 text-xs tabular-nums outline-none focus:border-[#8A9A8B]"
          />
        </div>
      </div>

      <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
        <input
          type="checkbox"
          checked={includeHeader}
          onChange={(e) => setIncludeHeader(e.target.checked)}
        />
        <span>Include header row</span>
      </label>

      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          onInsert(clampRows(rows), clampCols(cols), includeHeader);
          onClose();
        }}
        className="w-full py-1.5 rounded-lg bg-[#2B2B2B] text-white text-xs font-medium cursor-pointer hover:bg-[#8A9A8B]"
      >
        Insert {rows} × {cols} Table
      </button>
    </div>
  );
}

interface SpecialCharsPopoverProps {
  onSelect: (char: string) => void;
  onClose: () => void;
}

export function SpecialCharsPopover({ onSelect, onClose }: SpecialCharsPopoverProps) {
  return (
    <div
      role="dialog"
      aria-label="Special Characters"
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed sm:absolute left-1/2 -translate-x-1/2 sm:left-auto sm:right-0 sm:translate-x-0 top-28 sm:top-full sm:mt-1.5 z-40 w-[min(16.5rem,calc(100vw-2rem))] rounded-xl bg-white border border-[#2B2B2B]/15 shadow-[0_14px_34px_rgba(43,43,43,0.16)] p-3 space-y-2"
    >
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold text-[#2B2B2B]">Special Characters</span>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClose}
          aria-label="Close special characters"
          className="p-0.5 rounded hover:bg-[#FFF0F5] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {SPECIAL_CHARACTERS.map((item) => (
          <button
            key={item.char}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onSelect(item.char);
              onClose();
            }}
            aria-label={`Insert ${item.label}`}
            title={item.label}
            className="h-7 rounded border border-[#2B2B2B]/10 text-sm hover:bg-[#FFF0F5] cursor-pointer flex items-center justify-center"
          >
            {item.char}
          </button>
        ))}
      </div>
    </div>
  );
}

interface LinkBarProps {
  url: string;
  label: string;
  openInNewTab: boolean;
  isEditingExisting: boolean;
  error: string | null;
  onChangeUrl: (val: string) => void;
  onChangeLabel: (val: string) => void;
  onChangeOpenInNewTab: (val: boolean) => void;
  onApply: () => void;
  onRemove: () => void;
  onCancel: () => void;
}

export function LinkBar({
  url,
  label,
  openInNewTab,
  isEditingExisting,
  error,
  onChangeUrl,
  onChangeLabel,
  onChangeOpenInNewTab,
  onApply,
  onRemove,
  onCancel,
}: LinkBarProps) {
  const urlInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const input = urlInputRef.current;
    if (!input) return;
    try {
      input.focus({ preventScroll: true });
    } catch {
      input.focus();
    }
  }, []);

  return (
    <div className="px-3 py-2 bg-[#FFF0F5]/75 border-b border-[#2B2B2B]/12 space-y-2 relative z-10">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={urlInputRef}
          type="url"
          value={url}
          onChange={(e) => onChangeUrl(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onApply();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onCancel();
            }
          }}
          placeholder="https://example.com or /post/slug"
          aria-label="Link URL"
          className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg border border-[#2B2B2B]/15 text-xs bg-white outline-none focus:border-[#8A9A8B]"
        />
        <input
          type="text"
          value={label}
          onChange={(e) => onChangeLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onApply();
            }
          }}
          placeholder="Link text (optional)"
          aria-label="Link display text"
          className="w-44 min-w-[140px] px-2.5 py-1.5 rounded-lg border border-[#2B2B2B]/15 text-xs bg-white outline-none focus:border-[#8A9A8B]"
        />
        <button
          type="button"
          onClick={onApply}
          className="px-3 py-1.5 rounded-lg bg-[#2B2B2B] text-white text-xs font-medium cursor-pointer hover:bg-[#8A9A8B]"
        >
          {isEditingExisting ? 'Update Link' : 'Apply Link'}
        </button>
        {isEditingExisting && (
          <button
            type="button"
            onClick={onRemove}
            aria-label="Remove hyperlink"
            className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 text-xs bg-white hover:bg-rose-50 inline-flex items-center gap-1 cursor-pointer"
          >
            <Unlink className="w-3.5 h-3.5" />
            <span>Remove</span>
          </button>
        )}
        <button
          type="button"
          onClick={onCancel}
          className="px-2.5 py-1.5 rounded-lg border border-[#2B2B2B]/15 text-xs bg-white cursor-pointer hover:bg-[#FFF0F5]"
        >
          Cancel
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex items-center gap-1.5 text-[11px] text-[#2B2B2B] cursor-pointer">
          <input
            type="checkbox"
            checked={openInNewTab}
            onChange={(e) => onChangeOpenInNewTab(e.target.checked)}
          />
          <span>Open external links in a new tab</span>
        </label>
        {error && <span className="text-[11px] text-rose-700">{error}</span>}
      </div>
    </div>
  );
}

interface TableActionsBarProps {
  onAddRow: (where: 'before' | 'after') => void;
  onDeleteRow: () => void;
  onAddCol: (where: 'before' | 'after') => void;
  onDeleteCol: () => void;
  onDeleteTable: () => void;
}

export function TableActionsBar({
  onAddRow,
  onDeleteRow,
  onAddCol,
  onDeleteCol,
  onDeleteTable,
}: TableActionsBarProps) {
  const btnCls =
    'px-2 py-1 rounded border border-[#2B2B2B]/12 bg-white text-[11px] hover:bg-[#FCE4EC]/60 cursor-pointer';
  return (
    <div
      data-testid="table-actions-bar"
      className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 bg-[#FFF0F5]/60 border-b border-[#2B2B2B]/10 text-[11px]"
    >
      <span className="font-semibold text-[#2B2B2B] mr-1">Table:</span>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => onAddRow('before')} className={btnCls}>
        + Row Above
      </button>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => onAddRow('after')} className={btnCls}>
        + Row Below
      </button>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={onDeleteRow} className={btnCls}>
        − Row
      </button>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => onAddCol('before')} className={btnCls}>
        + Col Left
      </button>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => onAddCol('after')} className={btnCls}>
        + Col Right
      </button>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={onDeleteCol} className={btnCls}>
        − Col
      </button>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onDeleteTable}
        aria-label="Delete table"
        className="ml-auto px-2 py-1 rounded border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 inline-flex items-center gap-1 cursor-pointer"
      >
        <Trash2 className="w-3 h-3" />
        <span>Delete Table</span>
      </button>
    </div>
  );
}

const ALIGNMENT_META: Record<
  TextAlignmentValue,
  { label: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  left: { label: 'Left', Icon: AlignLeft },
  center: { label: 'Center', Icon: AlignCenter },
  right: { label: 'Right', Icon: AlignRight },
  justify: { label: 'Justify', Icon: AlignJustify },
};

interface ResponsiveAlignmentBarProps {
  value: ResponsiveTextAlignment;
  previewMode?: AlignmentPreviewMode;
  inlineAlignCount: number;
  onChange: (next: ResponsiveTextAlignment) => void;
  onChangePreview: (mode: AlignmentPreviewMode | undefined) => void;
}

export function ResponsiveAlignmentBar({
  value,
  previewMode,
  inlineAlignCount,
  onChange,
  onChangePreview,
}: ResponsiveAlignmentBarProps) {
  const isCustom = hasCustomResponsiveAlignment(value);
  const includeHeadings = value.includeHeadings !== false;
  const overrideInline = value.overrideInline === true;
  const hasAnyAlignment = Boolean(value.desktop || value.mobile);
  const showInlineHint = inlineAlignCount > 0 && !overrideInline && hasAnyAlignment;

  const toggleDesktop = (opt: TextAlignmentValue) => {
    onChange({
      ...value,
      desktop: value.desktop === opt ? undefined : opt,
    });
  };

  const toggleMobile = (opt: TextAlignmentValue) => {
    onChange({
      ...value,
      mobile: value.mobile === opt ? undefined : opt,
    });
  };

  const optionBtnCls = (active: boolean) =>
    `px-2 py-1 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors border ${
      active
        ? 'bg-[#2B2B2B] text-white border-[#2B2B2B]'
        : 'bg-white text-[#2B2B2B] border-[#2B2B2B]/15 hover:bg-[#FCE4EC]/70'
    }`;

  return (
    <div
      data-testid="responsive-alignment-bar"
      className="px-3 py-2 bg-[#FFF0F5]/65 border-b border-[#2B2B2B]/10 space-y-1.5"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px]">
        {/* Desktop Alignment */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 font-semibold text-[#2B2B2B]">
            <Monitor className="w-3.5 h-3.5 text-[#5E6E5F]" />
            <span>Desktop</span>
          </span>
          <div role="group" aria-label="Desktop text alignment" className="inline-flex items-center gap-1">
            {TEXT_ALIGNMENT_OPTIONS.map((opt) => {
              const { label, Icon } = ALIGNMENT_META[opt];
              const active = value.desktop === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => toggleDesktop(opt)}
                  aria-label={`Desktop align ${opt}`}
                  aria-pressed={active}
                  title={`Desktop: ${label}${active ? ' (click to clear)' : ''}`}
                  className={optionBtnCls(active)}
                >
                  <Icon className="w-3 h-3" />
                  <span className="hidden xl:inline">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Mobile Alignment */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 font-semibold text-[#2B2B2B]">
            <Smartphone className="w-3.5 h-3.5 text-[#5E6E5F]" />
            <span>Mobile</span>
          </span>
          <div role="group" aria-label="Mobile text alignment" className="inline-flex items-center gap-1">
            {TEXT_ALIGNMENT_OPTIONS.map((opt) => {
              const { label, Icon } = ALIGNMENT_META[opt];
              const active = value.mobile === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => toggleMobile(opt)}
                  aria-label={`Mobile align ${opt}`}
                  aria-pressed={active}
                  title={`Mobile: ${label}${active ? ' (click to clear)' : ''}`}
                  className={optionBtnCls(active)}
                >
                  <Icon className="w-3 h-3" />
                  <span className="hidden xl:inline">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional Scope Checkboxes */}
        <div className="flex flex-wrap items-center gap-3 text-[#2B2B2B]">
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeHeadings}
              onChange={(e) =>
                onChange({
                  ...value,
                  includeHeadings: e.target.checked ? undefined : false,
                })
              }
              className="accent-[#2B2B2B] cursor-pointer"
            />
            <span>Headings (H1–H6)</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={overrideInline}
              onChange={(e) =>
                onChange({
                  ...value,
                  overrideInline: e.target.checked ? true : undefined,
                })
              }
              className="accent-[#2B2B2B] cursor-pointer"
            />
            <span>Override inline</span>
          </label>
        </div>

        {/* Preview & Reset */}
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <div
            role="group"
            aria-label="Editor alignment preview"
            className="inline-flex items-center rounded-lg border border-[#2B2B2B]/15 bg-white p-0.5"
          >
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onChangePreview('desktop')}
              aria-label="Preview desktop"
              aria-pressed={previewMode === 'desktop'}
              title="Preview desktop alignment at full width"
              className={`px-2 py-0.5 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                previewMode === 'desktop'
                  ? 'bg-[#8A9A8B] text-white'
                  : 'text-[#5A5255] hover:text-[#2B2B2B]'
              }`}
            >
              <Monitor className="w-3 h-3" />
              <span>Desktop</span>
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onChangePreview('mobile')}
              aria-label="Preview mobile"
              aria-pressed={previewMode === 'mobile'}
              title="Preview mobile alignment in a 390px frame"
              className={`px-2 py-0.5 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                previewMode === 'mobile'
                  ? 'bg-[#8A9A8B] text-white'
                  : 'text-[#5A5255] hover:text-[#2B2B2B]'
              }`}
            >
              <Smartphone className="w-3 h-3" />
              <span>Mobile</span>
            </button>
          </div>

          {isCustom && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange({});
                onChangePreview(undefined);
              }}
              aria-label="Reset responsive alignment"
              className="px-2 py-1 rounded-md border border-[#2B2B2B]/15 bg-white text-[#2B2B2B] hover:bg-[#FCE4EC]/70 inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {showInlineHint && (
        <div
          data-testid="inline-alignment-hint"
          className="flex flex-wrap items-center gap-2 text-[11px] text-[#5A5255] pt-1 border-t border-[#2B2B2B]/10"
        >
          <span>
            {inlineAlignCount} {inlineAlignCount === 1 ? 'block has' : 'blocks have'} inline text
            alignment and will keep it.
          </span>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onChange({ ...value, overrideInline: true })}
            className="text-[#2B2B2B] font-medium underline underline-offset-2 hover:text-[#5E6E5F] cursor-pointer"
          >
            Override all inline alignment
          </button>
        </div>
      )}
    </div>
  );
}
