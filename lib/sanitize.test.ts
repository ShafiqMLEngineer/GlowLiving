import assert from 'node:assert/strict';
import test from 'node:test';
import { buildArticleToc, isSafeUrl, sanitizeEditorialHtml } from './sanitize';

test('buildArticleToc injects deterministic toc IDs into h2 headings and splits before second section', () => {
  const sample = `
    <p>Intro paragraph.</p>
    <h2>First &amp; Foremost&nbsp;Notes</h2>
    <p>Body one.</p>
    <h2 id="legacy-id">Second Section</h2>
    <p>Body two.</p>
  `;

  const toc = buildArticleToc(sample);

  assert.deepEqual(toc.headings, [
    { id: 'toc-1', text: 'First & Foremost Notes' },
    { id: 'toc-2', text: 'Second Section' },
  ]);
  assert.match(toc.firstSectionHtml, /<h2 id="toc-1">First &amp; Foremost&nbsp;Notes<\/h2>/);
  assert.doesNotMatch(toc.firstSectionHtml, /toc-2/);
  assert.match(toc.remainingHtml, /<h2 id="toc-2">Second Section<\/h2>/);
  assert.doesNotMatch(toc.html, /legacy-id/);
});

test('sanitizeEditorialHtml removes scripts and javascript URLs while preserving safe markup', () => {
  const dirty = '<p onclick="alert(1)">Hello</p><script>evil()</script><a href="javascript:alert(2)">Link</a><img src="https://res.cloudinary.com/aooyxc3d/image/upload/v1/blogs/a.jpg">';
  const clean = sanitizeEditorialHtml(dirty);

  assert.doesNotMatch(clean, /<script/i);
  assert.doesNotMatch(clean, /onclick/i);
  assert.doesNotMatch(clean, /javascript:/i);
  assert.match(clean, /<img src="https:\/\/res\.cloudinary\.com\/aooyxc3d\/image\/upload\/v1\/blogs\/a\.jpg">/);
  assert.equal(isSafeUrl('https://example.com/image.png'), true);
  assert.equal(isSafeUrl('javascript:alert(1)'), false);
});
