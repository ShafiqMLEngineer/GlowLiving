import { NextRequest, NextResponse } from 'next/server';
import firebaseConfig from '../../../../firebase-applet-config.json';
import { extractAdminTokenFromRequest, verifyAdminRequest, verifyOrigin } from '@/lib/auth';

export const dynamic = 'force-dynamic';

interface NotifyBody {
  post?: {
    title?: string;
    slug?: string;
    excerpt?: string;
    category?: string;
    imageUrl?: string;
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function POST(req: NextRequest) {
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  const adminCheck = await verifyAdminRequest(req);
  if (!adminCheck.ok) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const token = extractAdminTokenFromRequest(req);
  if (!token) {
    return NextResponse.json({ error: 'Missing admin token.' }, { status: 401 });
  }

  try {
    const body = (await req.json()) as NotifyBody;
    const title = (body.post?.title || '').trim();
    const slug = (body.post?.slug || '').trim();
    const excerpt = (body.post?.excerpt || '').trim();
    const category = (body.post?.category || 'Journal').trim();

    if (!title || !slug) {
      return NextResponse.json({ error: 'Post title and slug are required.' }, { status: 400 });
    }

    const queryUrl = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents:runQuery?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const queryRes = await fetch(queryUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'newsletterSubscribers' }],
          limit: 500,
        },
      }),
      cache: 'no-store',
    });

    if (!queryRes.ok) {
      return NextResponse.json(
        { error: 'Could not read newsletter subscribers from Firestore.' },
        { status: 502 }
      );
    }

    const rows = (await queryRes.json()) as Array<{
      document?: { fields?: { email?: { stringValue?: string } } };
    }>;
    const emails = Array.from(
      new Set(
        rows
          .map((r) => r.document?.fields?.email?.stringValue?.trim().toLowerCase() || '')
          .filter((e) => e.includes('@'))
      )
    );

    if (emails.length === 0) {
      return NextResponse.json({
        ok: true,
        subscriberCount: 0,
        sentCount: 0,
        providerConfigured: Boolean(process.env.RESEND_API_KEY),
        message: 'Post published! No newsletter subscribers in list yet.',
      });
    }

    const resendKey = (process.env.RESEND_API_KEY || '').trim();
    if (!resendKey) {
      return NextResponse.json({
        ok: true,
        subscriberCount: emails.length,
        sentCount: 0,
        providerConfigured: false,
        message: `Post published! Ready to notify ${emails.length} subscriber(s) — set RESEND_API_KEY in server environment variables to send live emails.`,
      });
    }

    const baseUrl = (
      process.env.NEXT_PUBLIC_SITE_URL ||
      process.env.APP_URL ||
      'http://localhost:3000'
    ).replace(/\/$/, '');
    const postUrl = `${baseUrl}/post/${encodeURIComponent(slug)}`;
    const fromEmail = (
      process.env.NEWSLETTER_FROM_EMAIL || 'Glow Living Decor <onboarding@resend.dev>'
    ).trim();

    const html = `
      <div style="font-family: Georgia, serif; max-width: 580px; margin: 0 auto; padding: 28px; background: #FFF0F5; color: #2B2B2B; border-radius: 12px;">
        <div style="font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: #5E6E5F; font-weight: 600; margin-bottom: 8px;">
          Glow Living Decor · ${escapeHtml(category)}
        </div>
        <h1 style="font-size: 24px; line-height: 1.3; margin: 0 0 12px;">${escapeHtml(title)}</h1>
        ${excerpt ? `<p style="font-family: sans-serif; font-size: 14px; line-height: 1.6; color: #555; margin: 0 0 20px;">${escapeHtml(excerpt)}</p>` : ''}
        <a href="${postUrl}" style="display: inline-block; padding: 12px 20px; background: #2B2B2B; color: #FFFFFF; text-decoration: none; border-radius: 10px; font-family: sans-serif; font-size: 13px; font-weight: 600;">
          Read the Full Story
        </a>
      </div>
    `;

    let sentCount = 0;
    for (const recipient of emails) {
      const sendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [recipient],
          subject: `New on Glow Living Decor: ${title}`,
          html,
        }),
      });
      if (sendRes.ok) {
        sentCount += 1;
      }
    }

    return NextResponse.json({
      ok: true,
      subscriberCount: emails.length,
      sentCount,
      providerConfigured: true,
      message: `Notified ${sentCount} of ${emails.length} subscriber(s).`,
    });
  } catch {
    return NextResponse.json({ error: 'Failed to process newsletter notification.' }, { status: 500 });
  }
}
