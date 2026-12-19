import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  CORE_PAGE_SLUGS,
  SCHEMA_LIMITS,
  VALID_ID_REGEX,
  VALID_SLUG_REGEX,
  emailToSubscriberDocId,
  isValidFirestoreId,
  normalizeTagList,
  slugifyText,
  validateContactPayload,
  validateNewsletterEmail,
  validatePostPayload,
} from './lib/validation';

test('Dirty Dozen / Blueprint constraints: ID poisoning & slug validation', () => {
  assert.equal(isValidFirestoreId('post-1'), true);
  assert.equal(isValidFirestoreId('a'.repeat(129)), false);
  assert.equal(isValidFirestoreId('bad/id'), false);
  assert.equal(isValidFirestoreId('bad@id'), false);
  assert.equal(VALID_ID_REGEX.test('cat_home-decor'), true);
  assert.equal(VALID_SLUG_REGEX.test(slugifyText('Warm Minimalism: 2026!')), true);
});

test('Subscriber ID mapping produces valid Firestore IDs and rejects invalid emails', () => {
  const ok = validateNewsletterEmail('Reader.Test+1@Example.COM');
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.email, 'reader.test+1@example.com');
    assert.equal(isValidFirestoreId(ok.docId), true);
    assert.equal(emailToSubscriberDocId(ok.email), ok.docId);
  }
  const bad = validateNewsletterEmail('not-an-email');
  assert.equal(bad.ok, false);
});

test('Contact payload validation rejects empty or invalid email and enforces schema limits', () => {
  const bad = validateContactPayload({ name: 'Clara', email: 'bad', message: 'Hi' });
  assert.equal(bad.ok, false);

  const ok = validateContactPayload({
    name: 'Clara',
    email: 'clara@example.com',
    message: 'Hello world',
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.data.subject, 'General Inquiry');
    assert.ok(ok.data.message.length <= SCHEMA_LIMITS.messageMax);
  }
});

test('Post payload validation enforces content, title, status, and tag bounds', () => {
  const noContent = validatePostPayload({ title: 'Hello', content: '<p>   </p>' });
  assert.equal(noContent.ok, false);

  const imgOnlyContent = validatePostPayload({
    title: 'Photo Essay',
    content: '<p><img src="https://res.cloudinary.com/aooyxc3d/image/upload/v1/sample.jpg" /></p>',
  });
  assert.equal(imgOnlyContent.ok, true);

  const tags = normalizeTagList(Array.from({ length: 30 }, (_, i) => `Tag-${i}`));
  assert.equal(tags.length, SCHEMA_LIMITS.tagsMaxCount);
});

test('firestore.rules includes default-deny, email_verified check, users RBAC, PII isolation, and core page protection', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.ok(rules.includes('allow read, write: if false;'));
  assert.ok(rules.includes('request.auth.token.email_verified == true'));
  assert.ok(rules.includes('match /users/{uid}'));
  assert.ok(rules.includes('isUserDocAdmin()'));
  assert.ok(!rules.includes('sfq433@gmail.com'));
  assert.ok(rules.includes('zsham433@gmail.com'));
  assert.ok(rules.includes('isAdmin() || parentPostPublished(postId)'));
  assert.ok(rules.includes("incoming().role == 'user'"));
  assert.ok(rules.includes('match /contactMessages/{messageId}'));
  assert.ok(rules.includes('match /newsletterSubscribers/{subscriberId}'));
  assert.ok(rules.includes("resource.data.status == 'published' || isAdmin()"));
  assert.ok(rules.includes("'before-content'"));
  assert.ok(rules.includes("'middle-content'"));
  assert.ok(rules.includes("'between-paragraphs'"));
  assert.ok(rules.includes("'after-content'"));
  assert.ok(rules.includes("'targetType'"));
  assert.ok(rules.includes("'targetIds'"));
  assert.ok(rules.includes("'adsEnabled'"));
  assert.ok(rules.includes("'textAlignDesktop'"));
  assert.ok(rules.includes("'textAlignMobile'"));
  assert.ok(rules.includes("'textAlignHeadings'"));
  assert.ok(rules.includes("'textAlignOverride'"));
  assert.ok(rules.includes("'tocEnabled'"));
  assert.ok(rules.includes("(!('tocEnabled' in data) || data.tocEnabled is bool)"));
  assert.ok(rules.includes("'affiliateProducts'"));
  assert.ok(rules.includes('function isValidAffiliateProducts(data)'));
  assert.ok(rules.includes('data.affiliateProducts.size() <= 30'));
  assert.ok(rules.includes("in ['left', 'center', 'right', 'justify']"));
  for (const slug of CORE_PAGE_SLUGS) {
    assert.ok(rules.includes(`'${slug}'`), `Missing core page protection for ${slug}`);
  }
  assert.ok(
    rules.includes("((resource != null && existing().status == 'published') || isAdmin())"),
    'posts allow get must guard existing().status with resource != null for admin transactions on new posts'
  );
  assert.ok(rules.includes('match /postDrafts/{draftId}'));
  assert.ok(rules.includes('function isValidPostDraft(data, draftId)'));
  assert.ok(rules.includes('(resource == null || existing().ownerUid == request.auth.uid)'));
  assert.ok(rules.includes('resource.data.ownerUid == request.auth.uid'));
  assert.ok(rules.includes('incoming().version > existing().version'));
  assert.ok(rules.includes('incoming().createdAt == existing().createdAt'));
  assert.ok(rules.includes('incoming().updatedAt == request.time'));
  assert.ok(rules.includes('incoming().lastSavedAt == request.time'));
  assert.ok(rules.includes('incoming().blogId == existing().blogId'));
  assert.ok(rules.includes('data.version is number'));
  assert.ok(rules.includes('data.clientUpdatedAt is number'));
  assert.ok(rules.includes('existing().version is number'));
  assert.ok(
    rules.includes('exists(/databases/$(database)/documents/posts/$(incoming().blogId))'),
    'postDrafts create must verify parent post exists when blogId is non-null'
  );
});

test('firebase-blueprint.json defines PostDraft entity and /postDrafts/{draftId} collection', () => {
  const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8')) as {
    entities?: Record<string, { required?: string[]; properties?: Record<string, unknown> }>;
    firestore?: Record<string, { schema?: unknown }>;
  };
  const entity = blueprint.entities?.PostDraft;
  assert.ok(entity, 'Missing PostDraft entity in firebase-blueprint.json');
  assert.ok(entity.required?.includes('ownerUid'));
  assert.ok(entity.required?.includes('version'));
  assert.ok(entity.required?.includes('clientUpdatedAt'));
  assert.ok(entity.required?.includes('blogId'));
  assert.ok(entity.properties?.tocEnabled, 'Missing optional tocEnabled on PostDraft');
  assert.ok(!entity.required?.includes('tocEnabled'), 'tocEnabled must remain optional on PostDraft');
  assert.ok(blueprint.entities?.Post?.properties?.tocEnabled, 'Missing optional tocEnabled on Post');
  assert.ok(!blueprint.entities?.Post?.required?.includes('tocEnabled'), 'tocEnabled must remain optional on Post');
  assert.ok(entity.properties?.affiliateProducts, 'Missing optional affiliateProducts on PostDraft');
  assert.ok(!entity.required?.includes('affiliateProducts'), 'affiliateProducts must remain optional on PostDraft');
  assert.ok(blueprint.entities?.Post?.properties?.affiliateProducts, 'Missing optional affiliateProducts on Post');
  assert.ok(!blueprint.entities?.Post?.required?.includes('affiliateProducts'), 'affiliateProducts must remain optional on Post');
  assert.ok(blueprint.firestore?.['/postDrafts/{draftId}'], 'Missing /postDrafts/{draftId} collection');
});
