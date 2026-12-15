import { NextRequest, NextResponse } from 'next/server';
import firebaseConfig from '../../../firebase-applet-config.json';
import { validateContactPayload } from '@/lib/validation';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      name?: string;
      email?: string;
      subject?: string;
      message?: string;
    };

    const validated = validateContactPayload({
      name: body.name,
      email: body.email,
      subject: body.subject,
      message: body.message,
    });
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const id = `msg-${Date.now()}`;
    const docName = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/contactMessages/${id}`;
    const commitUrl = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents:commit?key=${encodeURIComponent(firebaseConfig.apiKey)}`;

    const res = await fetch(commitUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docName,
              fields: {
                id: { stringValue: id },
                name: { stringValue: validated.data.name },
                email: { stringValue: validated.data.email },
                subject: { stringValue: validated.data.subject },
                message: { stringValue: validated.data.message },
              },
            },
            updateTransforms: [
              {
                fieldPath: 'createdAt',
                setToServerValue: 'REQUEST_TIME',
              },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      return NextResponse.json({ error: 'Failed to save message.' }, { status: 500 });
    }

    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Failed to save message.' }, { status: 500 });
  }
}
