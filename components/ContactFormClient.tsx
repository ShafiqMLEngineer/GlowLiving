'use client';

import React, { useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestoreErrors';
import { validateContactPayload } from '@/lib/validation';

interface ContactFormClientProps {
  blushBg: string;
  charcoalInk: string;
}

export default function ContactFormClient({
  blushBg,
  charcoalInk,
}: ContactFormClientProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<'idle' | 'submitting' | 'sent' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const validated = validateContactPayload({ name, email, subject, message });
    if (!validated.ok) {
      setStatus('error');
      setErrorMsg(validated.error);
      return;
    }

    setStatus('submitting');
    const id = `msg-${Date.now()}`;
    try {
      try {
        await setDoc(doc(db, 'contactMessages', id), {
          id,
          name: validated.data.name,
          email: validated.data.email,
          subject: validated.data.subject,
          message: validated.data.message,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `contactMessages/${id}`);
      }
      setStatus('sent');
      setName('');
      setEmail('');
      setSubject('');
      setMessage('');
    } catch {
      setStatus('error');
      setErrorMsg('Could not send message. Please try again.');
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 mt-6 pt-6 border-t border-[#2B2B2B]/10">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="contact-name" className="block text-xs font-medium mb-1">
            Your Name *
          </label>
          <input
            id="contact-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Clara Bennett"
            style={{ backgroundColor: blushBg }}
            className="w-full px-4 py-2.5 rounded-xl border border-[#2B2B2B]/10 text-sm outline-none focus:border-[#8A9A8B]"
          />
        </div>
        <div>
          <label htmlFor="contact-email" className="block text-xs font-medium mb-1">
            Email Address *
          </label>
          <input
            id="contact-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            style={{ backgroundColor: blushBg }}
            className="w-full px-4 py-2.5 rounded-xl border border-[#2B2B2B]/10 text-sm outline-none focus:border-[#8A9A8B]"
          />
        </div>
      </div>

      <div>
        <label htmlFor="contact-subject" className="block text-xs font-medium mb-1">
          Subject
        </label>
        <input
          id="contact-subject"
          type="text"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Partnership, editorial question, or feedback"
          style={{ backgroundColor: blushBg }}
          className="w-full px-4 py-2.5 rounded-xl border border-[#2B2B2B]/10 text-sm outline-none focus:border-[#8A9A8B]"
        />
      </div>

      <div>
        <label htmlFor="contact-message" className="block text-xs font-medium mb-1">
          Message *
        </label>
        <textarea
          id="contact-message"
          rows={5}
          required
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Tell us about your project or question..."
          style={{ backgroundColor: blushBg }}
          className="w-full px-4 py-2.5 rounded-xl border border-[#2B2B2B]/10 text-sm outline-none focus:border-[#8A9A8B]"
        />
      </div>

      <button
        type="submit"
        disabled={status === 'submitting'}
        style={{ backgroundColor: charcoalInk }}
        className="px-6 py-2.5 rounded-xl text-xs font-medium text-white hover:bg-[#8A9A8B] transition-colors cursor-pointer disabled:opacity-60"
      >
        {status === 'submitting' ? 'Sending...' : 'Send Message'}
      </button>

      {status === 'error' && <p className="text-xs text-rose-700">{errorMsg}</p>}
      {status === 'sent' && (
        <p className="text-xs text-[#5E6E5F] font-medium">
          Thank you! Your message has been saved and our editorial team will reply shortly.
        </p>
      )}
    </form>
  );
}
