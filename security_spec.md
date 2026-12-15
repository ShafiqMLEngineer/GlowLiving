# Security Specification — Glow Living Decor Firestore Rules

## 1. Data Invariants
1. **Admin Authority**: Only verified Google-authenticated administrators (bootstrapped admin emails with `email_verified == true` or documents in `/admins/{uid}`) may create, update, or delete site settings, categories, posts, pages, and banner ads, or read/delete private inbox items (`contactMessages`, `newsletterSubscribers`).
2. **Draft Isolation**: Posts with `status == "draft"` are never readable (`get` or `list`) by non-admin visitors.
3. **Comment Integrity**: Reader comments in `/posts/{postId}/comments/{commentId}` can only be created when the parent post exists and is `published`, with `createdAt == request.time` and bounded fields.
4. **PII Isolation**: `contactMessages` and `newsletterSubscribers` contain visitor emails and are strictly write-once (`create` only) for visitors and readable/deletable exclusively by admins.
5. **Core Page Protection**: Core editorial/legal pages (`about`, `contact`, `privacy-policy`, `disclaimer`) cannot be deleted even by admins.
6. **Temporal & Structural Integrity**: Timestamps (`createdAt`, `subscribedAt`) must equal `request.time`; all IDs must match `^[a-zA-Z0-9_\-]+$`; all strings and arrays have explicit upper bounds; shadow fields are rejected via `keys().hasOnly(...)`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Settings Tamper**: `settings/site` update by anonymous user -> `PERMISSION_DENIED`.
2. **Email Spoofing Admin Bypass**: Write to `posts/p1` with admin email claim where `email_verified == false` -> `PERMISSION_DENIED`.
3. **Self-Assigned Admin Escalation**: Non-admin user writes `/admins/{uid}` -> `PERMISSION_DENIED`.
4. **Draft Leakage List Query**: Unauthenticated `list` on `/posts` without `where('status', '==', 'published')` -> `PERMISSION_DENIED`.
5. **Shadow Field Injection on Post**: Admin create/update on `/posts/p1` including ghost field `isVerified: true` -> `PERMISSION_DENIED`.
6. **ID Poisoning Attack**: Create document with 1.5KB or slash-containing ID -> `PERMISSION_DENIED`.
7. **PII Blanket Read on Contact Messages**: Non-admin `get` or `list` on `/contactMessages` -> `PERMISSION_DENIED`.
8. **PII Blanket Read on Newsletter**: Non-admin `get` or `list` on `/newsletterSubscribers` -> `PERMISSION_DENIED`.
9. **Spoofed Timestamp on Contact Message**: Visitor `create` on `/contactMessages/m1` with backdated `createdAt` (`!= request.time`) -> `PERMISSION_DENIED`.
10. **Orphaned Comment on Draft/Missing Post**: Visitor `create` on `/posts/missing-or-draft/comments/c1` -> `PERMISSION_DENIED`.
11. **Value Poisoning on Newsletter Email**: Visitor `create` on `/newsletterSubscribers/sub1` with invalid email or >120 chars -> `PERMISSION_DENIED`.
12. **Core Legal Page Deletion**: Admin `delete` on `/pages/page-privacy` (`slug == 'privacy-policy'`) -> `PERMISSION_DENIED`.

## 3. Test Runner
See `firestore.rules.test.ts` for schema/validation invariant tests aligned with `firebase-blueprint.json` and `firestore.rules`.
