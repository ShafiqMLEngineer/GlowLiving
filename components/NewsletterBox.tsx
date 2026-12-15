'use client';

import React, { useState } from 'react';
import { Mail } from 'lucide-react';

interface NewsletterBoxProps {
  title?: string;
  subtitle?: string;
  surfaceWhite?: string;
  blushBg?: string;
  charcoalInk?: string;
}

export default function NewsletterBox({
  title,
  subtitle,
  surfaceWhite = '#FFFFFF',
  blushBg = '#FFF0F5',
  charcoalInk = '#2B2B2B',
}: NewsletterBoxProps) {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const clean = email.trim();
    if (!clean || !clean.includes('@')) {
      setIsError(true);
      setStatusMessage('Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    setStatusMessage(null);
    setIsError(false);

    try {
      const res = await fetch('/api/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: clean }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        alreadySubscribed?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setIsError(true);
        setStatusMessage(payload.error || 'Could not subscribe right now.');
        return;
      }
      setIsError(false);
      setStatusMessage(
        payload.message ||
          (payload.alreadySubscribed
            ? "You're already subscribed to our weekly journal."
            : 'Thank you for subscribing! Watch your inbox for our next edit.')
      );
      setEmail('');
    } catch {
      setIsError(true);
      setStatusMessage('Network error while subscribing.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{ backgroundColor: surfaceWhite, color: charcoalInk }}
      className="rounded-xl p-6 shadow-[0_8px_22px_rgba(43,43,43,0.05)]"
    >
      <div className="flex items-center gap-2 text-xs font-semibold text-[#5E6E5F] mb-1.5">
        <Mail className="w-3.5 h-3.5" />
        <span>Weekly Journal</span>
      </div>
      <h3 className="font-display text-lg font-semibold mb-1.5">
        {title || 'Join the Glow Letter'}
      </h3>
      <p className="text-xs text-[#6B6266] leading-relaxed mb-4">
        {subtitle ||
          'Get new sunlit home decor edits, DIY guides, and gentle beauty rituals straight to your inbox.'}
      </p>

      <form onSubmit={handleSubmit} className="space-y-2.5" noValidate>
        <input
          type="email"
          name="email"
          required
          aria-label="Email address for newsletter"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          style={{ backgroundColor: blushBg }}
          className="w-full px-3.5 py-2.5 rounded-xl border border-[#2B2B2B]/10 text-xs text-[#2B2B2B] outline-none focus:border-[#8A9A8B]"
        />
        <button
          type="submit"
          disabled={submitting}
          style={{ backgroundColor: charcoalInk }}
          className="w-full py-2.5 px-4 rounded-xl text-white text-xs font-semibold hover:bg-[#8A9A8B] transition-colors cursor-pointer disabled:opacity-50"
        >
          {submitting ? 'Subscribing...' : 'Subscribe'}
        </button>
      </form>

      {statusMessage && (
        <p
          role="status"
          className={`mt-2.5 text-[11px] leading-relaxed ${
            isError ? 'text-rose-700' : 'text-[#5E6E5F] font-medium'
          }`}
        >
          {statusMessage}
        </p>
      )}
    </div>
  );
}
