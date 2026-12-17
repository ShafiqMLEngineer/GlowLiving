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
  assert.ok(rules.includes("in ['left', 'center', 'right', 'justify']"));
  for (const slug of CORE_PAGE_SLUGS) {
    assert.ok(rules.includes(`'${slug}'`), `Missing core page protection for ${slug}`);
  }
});
