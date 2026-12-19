import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, verifyOrigin } from '@/lib/auth';
import { lookupAmazonProducts } from '@/lib/amazonPaapi';
import { MAX_AFFILIATE_URL_LENGTH } from '@/lib/affiliateProducts';

const MAX_URLS_PER_REQUEST = 20;

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!verifyOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as { urls?: unknown };
    if (!Array.isArray(body?.urls)) {
      return NextResponse.json({ error: 'Expected a urls array.' }, { status: 400 });
    }

    const urls = body.urls
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter((item) => item.length > 0 && item.length <= MAX_AFFILIATE_URL_LENGTH)
      .slice(0, MAX_URLS_PER_REQUEST);

    if (urls.length === 0) {
      return NextResponse.json({ error: 'Provide at least one valid affiliate URL.' }, { status: 400 });
    }

    const payload = await lookupAmazonProducts(urls);
    return NextResponse.json({
      ok: true,
      apiConfigured: payload.apiConfigured,
      results: payload.results,
    });
  } catch {
    return NextResponse.json(
      { error: 'Unable to retrieve product information right now.' },
      { status: 500 }
    );
  }
}
