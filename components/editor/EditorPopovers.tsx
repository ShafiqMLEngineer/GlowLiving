'use client';

import React, { useEffect, useState } from 'react';
import { Trash2, Unlink, X } from 'lucide-react';
import {
  normalizeHexColor,
  SPECIAL_CHARACTERS,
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
          onClick={() => handleApplyHex()}
          className="px-2 py-1 rounded bg-[#2B2B2B] text-white text-[11px] font-medium cursor-pointer hover:bg-[#8A9A8B]"
        >
          Apply
        </button>
      </div>

      {error && <div className="text-[10px] text-rose-700">{error}</div>}

      <button
        type="button"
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
  return (
    <div className="px-3 py-2 bg-[#FFF0F5]/75 border-b border-[#2B2B2B]/12 space-y-2 relative z-10">
      <div className="flex flex-wrap items-center gap-2">
        <input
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
          autoFocus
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
