'use client';

import React, { useId } from 'react';

interface TocToggleControlProps {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}

export default function TocToggleControl({ enabled, onChange }: TocToggleControlProps) {
  const labelId = useId();

  return (
    <div
      data-testid="toc-toggle-control"
      title="Show or hide the 'In This Guide' Table of Contents box at the top of the blog post"
      className="inline-flex flex-wrap items-center gap-2 text-xs"
    >
      <span id={labelId} className="font-medium text-[#2B2B2B]">
        Table of Contents (H2)
      </span>
      <div
        role="group"
        aria-labelledby={labelId}
        className="inline-flex items-center border border-[#2B2B2B]/15 rounded-lg p-0.5 bg-[#FAF6F8]"
      >
        <button
          type="button"
          aria-pressed={!enabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (enabled) onChange(false);
          }}
          className={`px-2.5 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
            !enabled ? 'bg-[#2B2B2B] text-white' : 'text-[#5A5255] hover:text-[#2B2B2B]'
          }`}
        >
          OFF
        </button>
        <button
          type="button"
          aria-pressed={enabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (!enabled) onChange(true);
          }}
          className={`px-2.5 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
            enabled ? 'bg-[#5E6E5F] text-white' : 'text-[#5A5255] hover:text-[#2B2B2B]'
          }`}
        >
          ON
        </button>
      </div>
      <span
        className={`hidden sm:inline text-[11px] ${
          enabled ? 'text-[#5E6E5F] font-medium' : 'text-[#6B6266]'
        }`}
      >
        {enabled ? 'Shown at top of blog' : 'Hidden at top of blog'}
      </span>
    </div>
  );
}
