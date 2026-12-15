import { NextRequest, NextResponse } from 'next/server';
import firebaseConfig from '../../../firebase-applet-config.json';
import { validateNewsletterEmail } from '@/lib/validation';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { email?: string };
    const validated = validateNewsletterEmail(body.email || '');
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const docName = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/newsletterSubscribers/${validated.docId}`;
    const commitUrl = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents:commit?key=${encodeURIComponent(firebaseConfig.apiKey)}`;

    const res = await fetch(commitUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        writes: [
          {
            currentDocument: { exists: false },
            update: {
              name: docName,
              fields: {
                email: { stringValue: validated.email },
              },
            },
            updateTransforms: [
              {
                fieldPath: 'subscribedAt',
                setToServerValue: 'REQUEST_TIME',
              },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      if (res.status === 409 || errText.includes('ALREADY_EXISTS')) {
        return NextResponse.json(
          {
            ok: true,
            alreadySubscribed: true,
            id: validated.docId,
            message: "You're already subscribed to our weekly journal!",
          },
          { status: 200 }
        );
      }
      return NextResponse.json({ error: 'Failed to save subscription.' }, { status: 500 });
    }

    return NextResponse.json(
      {
        ok: true,
        alreadySubscribed: false,
        id: validated.docId,
        message: 'Thank you for subscribing! Watch your inbox for our next edit.',
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json({ error: 'Failed to subscribe.' }, { status: 500 });
  }
}
