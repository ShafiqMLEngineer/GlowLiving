'use client';

import React from 'react';
import { AlertTriangle, CheckCircle2, Cloud, Loader2, Lock, RotateCw } from 'lucide-react';
import { DraftSaveState, formatDraftSavedTime } from '@/lib/draftAutosave';

interface DraftStatusBadgeProps {
  state: DraftSaveState;
  editingPublished?: boolean;
  onRetry?: () => void;
}

export default function DraftStatusBadge({
  state,
  editingPublished = false,
  onRetry,
}: DraftStatusBadgeProps) {
  const savedTime = formatDraftSavedTime(state.lastSavedAt);

  let content: React.ReactNode;
  if (state.status === 'session_expired') {
    content = (
      <span
        data-testid="draft-status-text"
        className="inline-flex items-center gap-1.5 text-amber-800 font-medium"
      >
        <Lock className="w-3.5 h-3.5 shrink-0" />
        <span>Session expired — saved locally</span>
      </span>
    );
  } else if (state.status === 'permission_denied') {
    content = (
      <span
        data-testid="draft-status-text"
        title={state.errorMessage || undefined}
        className="inline-flex items-center gap-1.5 text-amber-800 font-medium"
      >
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span>Draft sync blocked — saved locally</span>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="ml-1 inline-flex items-center gap-1 underline text-[#2B2B2B] hover:text-amber-900 cursor-pointer"
          >
            <RotateCw className="w-3 h-3" />
            <span>Retry now</span>
          </button>
        )}
      </span>
    );
  } else if (state.status === 'retrying') {
    content = (
      <span
        data-testid="draft-status-text"
        className="inline-flex items-center gap-1.5 text-rose-700 font-medium"
      >
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span>Save failed - Retrying...</span>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="ml-1 inline-flex items-center gap-1 underline text-[#2B2B2B] hover:text-rose-800 cursor-pointer"
          >
            <RotateCw className="w-3 h-3" />
            <span>Retry now</span>
          </button>
        )}
      </span>
    );
  } else if (state.status === 'saving') {
    content = (
      <span
        data-testid="draft-status-text"
        className="inline-flex items-center gap-1.5 text-[#5E6E5F] font-medium"
      >
        <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
        <span>Saving...</span>
      </span>
    );
  } else if (state.hasPendingChanges) {
    content = (
      <span
        data-testid="draft-status-text"
        className="inline-flex items-center gap-1.5 text-[#6B6266] font-medium"
      >
        <Cloud className="w-3.5 h-3.5 shrink-0" />
        <span>Unsaved changes · Autosaving...</span>
      </span>
    );
  } else if (state.status === 'saved' && savedTime) {
    content = (
      <span
        data-testid="draft-status-text"
        className="inline-flex items-center gap-1.5 text-[#5E6E5F] font-medium"
      >
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>All changes saved · {savedTime}</span>
      </span>
    );
  } else {
    content = (
      <span
        data-testid="draft-status-text"
        className="inline-flex items-center gap-1.5 text-[#6B6266]"
      >
        <Cloud className="w-3.5 h-3.5 shrink-0" />
        <span>Autosave enabled</span>
      </span>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="min-h-[20px] flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] leading-[20px]"
    >
      {content}
      {editingPublished && (
        <span className="text-[#6B6266] sm:whitespace-nowrap">
          · Draft only — live post unchanged until published
        </span>
      )}
    </div>
  );
}
