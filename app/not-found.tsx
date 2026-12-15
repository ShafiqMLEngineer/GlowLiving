import React from 'react';
import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="max-w-xl mx-auto px-5 py-20 text-center">
      <div className="bg-white rounded-xl p-8 sm:p-10 shadow-[0_10px_28px_rgba(43,43,43,0.06)]">
        <p className="text-xs font-semibold uppercase tracking-wider text-[#8A9A8B] mb-2">
          404 · Page Not Found
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold mb-3">
          We couldn&apos;t find that page
        </h1>
        <p className="text-sm text-[#6B6266] mb-6 leading-relaxed">
          The article or page you are looking for may have been moved or unpublished.
        </p>
        <Link
          href="/"
          className="inline-block px-6 py-2.5 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold hover:bg-[#8A9A8B] transition-colors"
        >
          Back to Home
        </Link>
      </div>
    </main>
  );
}
