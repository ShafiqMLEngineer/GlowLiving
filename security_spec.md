# Security Specification — Glow Living Decor Firestore Rules

## 1. Data Invariants
1. **Admin Authority (`users/{uid}` RBAC + Verified Email)**: Only verified Firebase-authenticated administrators whose `users/{uid}` document has `role == "admin"` (or legacy `/admins/{uid}` or verified bootstrap admin emails) may create, update, or delete site settings, categories, posts, pages, and banner ads, or read/delete private inbox items (`contactMessages`, `newsletterSubscribers`).
2. **Self-Assigned Role Prevention**: Non-admin users can never assign themselves `role == "admin"` or mutate `role` on `/users/{uid}`; only verified bootstrap admin emails or existing admins can create or update an admin profile in `/users/{uid}`, and `uid` / `createdAt` remain immutable.
3. **Draft Isolation**: Posts with `status == "draft"` are never readable (`get` or `list`) by non-admin visitors.
4. **Comment Integrity**: Reader comments in `/posts/{postId}/comments/{commentId}` can only be created when the parent post exists and is `published`, with `createdAt == request.time` and bounded fields.
5. **PII Isolation**: `users/{uid}`, `contactMessages`, and `newsletterSubscribers` contain user/visitor emails and are restricted from public reads; `contactMessages` and `newsletterSubscribers` are write-once (`create` only) for visitors and readable/deletable exclusively by admins.
6. **Core Page Protection**: Core editorial/legal pages (`about`, `contact`, `privacy-policy`, `disclaimer`) cannot be deleted even by admins.
7. **Temporal & Structural Integrity**: Timestamps (`createdAt`, `updatedAt`, `lastSavedAt`, `subscribedAt`) must equal `request.time`; all IDs must match `^[a-zA-Z0-9_\-]+$`; all strings and arrays have explicit upper bounds; optional post alignment fields (`textAlignDesktop`, `textAlignMobile`) are enum-bounded (`left | center | right | justify`) and `textAlignHeadings`/`textAlignOverride`/`tocEnabled` are booleans; shadow fields are rejected via `keys().hasOnly(...)`.
8. **Private Autosave Drafts (`/postDrafts/{draftId}`)**: Temporary drafts are readable, listable, writable, and deletable exclusively by the verified admin whose `request.auth.uid == ownerUid`. `id`, `blogId`, `ownerUid`, and `createdAt` are immutable after creation; `blogId` is either `null` (new post) or references an existing `/posts/{blogId}` document; `version` must strictly increase on every update (`incoming().version > existing().version`) so stale autosave requests can never overwrite newer edits; `createdAt`, `updatedAt`, and `lastSavedAt` must equal `request.time`.

## 2. The "Dirty Dozen" (+ Draft) Adversarial Payloads
1. **Unauthenticated Settings Tamper**: `settings/site` update by anonymous user -> `PERMISSION_DENIED`.
2. **Email Spoofing Admin Bypass**: Write to `posts/p1` with admin email claim where `email_verified == false` -> `PERMISSION_DENIED`.
3. **Self-Assigned Role Escalation**: Non-admin user creates/updates `/users/{uid}` with `role: "admin"` -> `PERMISSION_DENIED`.
4. **Draft Leakage List Query**: Unauthenticated `list` on `/posts` without `where('status', '==', 'published')`, or any non-owner `list`/`get` on `/postDrafts` -> `PERMISSION_DENIED`.
5. **Shadow Field Injection on Post / Draft**: Admin create/update on `/posts/p1` or `/postDrafts/d1` including ghost field `isVerified: true` -> `PERMISSION_DENIED`.
6. **ID Poisoning Attack**: Create document with 1.5KB or slash-containing ID -> `PERMISSION_DENIED`.
7. **PII Blanket Read on Contact Messages & Users**: Non-admin `get` or `list` on `/contactMessages` or `/users` -> `PERMISSION_DENIED`.
8. **PII Blanket Read on Newsletter**: Non-admin `get` or `list` on `/newsletterSubscribers` -> `PERMISSION_DENIED`.
9. **Spoofed Timestamp on Contact Message or Draft**: Create/update with `createdAt`/`updatedAt`/`lastSavedAt != request.time` -> `PERMISSION_DENIED`.
10. **Orphaned Comment or Draft Reference**: Visitor `create` on `/posts/missing-or-draft/comments/c1`, or admin `create` on `/postDrafts/d1` with non-existent `blogId` -> `PERMISSION_DENIED`.
11. **Value Poisoning on Newsletter Email**: Visitor `create` on `/newsletterSubscribers/sub1` with invalid email or >120 chars -> `PERMISSION_DENIED`.
12. **Core Legal Page Deletion**: Admin `delete` on `/pages/page-privacy` (`slug == 'privacy-policy'`) -> `PERMISSION_DENIED`.
13. **Stale Autosave Version Overwrite**: Admin updates `/postDrafts/d1` with `version <= existing().version` -> `PERMISSION_DENIED`.
14. **Draft Ownership / Parent Mutation**: Admin updates `/postDrafts/d1` attempting to mutate `ownerUid`, `blogId`, `id`, or `createdAt`, or sets `ownerUid != request.auth.uid` on create -> `PERMISSION_DENIED`.

## 3. Test Runner
See `firestore.rules.test.ts` and `lib/draftAutosave.test.ts` for schema, security-rule, autosave, race-condition, retry, session-expiry, and transactional publish invariant tests aligned with `firebase-blueprint.json` and `firestore.rules`.
