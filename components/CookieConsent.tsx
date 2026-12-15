'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';

const CONSENT_KEY = 'bb_cookie_consent_v1';

export default function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CONSENT_KEY);
      if (!saved) {
        setVisible(true);
      }
    } catch {
      setVisible(false);
    }
  }, []);

  const handleChoice = (choice: 'accepted' | 'essential') => {
    try {
      window.localStorage.setItem(CONSENT_KEY, choice);
    } catch {
      // Ignore storage failures in private browsing
    }
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-label="Cookie Consent"
      className="fixed bottom-3 left-3 right-3 sm:left-auto sm:right-5 sm:bottom-5 sm:max-w-md z-50 bg-white border border-[#2B2B2B]/10 rounded-xl shadow-[0_14px_40px_rgba(43,43,43,0.14)] p-4"
    >
      <div className="flex flex-col gap-3">
        <p className="text-xs text-[#2B2B2B]/85 leading-relaxed">
          We use cookies for essential site preferences, traffic analytics, and relevant ads. Read our{' '}
          <Link href="/privacy-policy" className="underline text-[#5E6E5F] font-medium">
            Privacy Policy
          </Link>
          .
        </p>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => handleChoice('essential')}
            className="px-3.5 py-1.5 rounded-xl text-xs font-medium border border-[#2B2B2B]/15 text-[#2B2B2B] hover:bg-[#FFF0F5] transition-colors cursor-pointer whitespace-nowrap"
          >
            Essential Only
          </button>
          <button
            type="button"
            onClick={() => handleChoice('accepted')}
            className="px-4 py-1.5 rounded-xl text-xs font-medium bg-[#2B2B2B] text-white hover:bg-[#8A9A8B] transition-colors cursor-pointer whitespace-nowrap"
          >
            Accept Cookies
          </button>
        </div>
      </div>
    </div>
  );
}
