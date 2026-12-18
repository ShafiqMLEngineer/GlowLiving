import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildArticleToc,
  enforceExternalLinks,
  isExternalHref,
  isSafeUrl,
  resolveArticleToc,
  sanitizeEditorialHtml,
  splitEditorialHtmlForAds,
} from './sanitize';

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

test('resolveArticleToc defaults to OFF without adding toc IDs, and generates TOC only when enabled', () => {
  const sample = '<p>Intro.</p><h2>First Heading</h2><p>Body.</p><h2 style="color: #2B2B2B;">Second Heading</h2>';

  const byDefault = resolveArticleToc(sample);
  assert.deepEqual(byDefault.headings, []);
  assert.doesNotMatch(byDefault.html, /id="toc-/);
  assert.match(byDefault.html, /<h2>First Heading<\/h2>/);
  assert.match(byDefault.html, /<h2 style="color: #2B2B2B;?">Second Heading<\/h2>/);

  const disabled = resolveArticleToc(sample, false);
  assert.deepEqual(disabled.headings, []);
  assert.equal(disabled.html, sanitizeEditorialHtml(sample));

  const enabled = resolveArticleToc(sample, true);
  assert.deepEqual(enabled.headings, [
    { id: 'toc-1', text: 'First Heading' },
    { id: 'toc-2', text: 'Second Heading' },
  ]);
  assert.match(enabled.html, /<h2 id="toc-1">First Heading<\/h2>/);
  assert.match(enabled.html, /<h2 id="toc-2" style="color: #2B2B2B;?">Second Heading<\/h2>/);
});

test('sanitizeEditorialHtml removes scripts and javascript URLs while preserving safe markup', () => {
  const dirty =
    '<p onclick="alert(1)">Hello</p><script>evil()</script><a href="javascript:alert(2)">Link</a><img src="https://res.cloudinary.com/aooyxc3d/image/upload/v1/blogs/a.jpg">';
  const clean = sanitizeEditorialHtml(dirty);

  assert.doesNotMatch(clean, /<script/i);
  assert.doesNotMatch(clean, /onclick/i);
  assert.doesNotMatch(clean, /javascript:/i);
  assert.match(clean, /<img src="https:\/\/res\.cloudinary\.com\/aooyxc3d\/image\/upload\/v1\/blogs\/a\.jpg">/);
  assert.equal(isSafeUrl('https://example.com/image.png'), true);
  assert.equal(isSafeUrl('javascript:alert(1)'), false);
});

test('enforceExternalLinks adds target="_blank" and rel="noopener noreferrer" to external links only', () => {
  const html = [
    '<p>',
    '<a href="https://pinterest.com/glowliving" class="ext">Pinterest</a>',
    '<a href="http://example.org/decor" target="_self" rel="nofollow">Partner</a>',
    '<a href="//cdn.external.test/guide">Protocol Relative</a>',
    '<a href="/post/warm-minimalism">Internal Post</a>',
    '<a href="#toc-1">Anchor Jump</a>',
    '<a href="https://glowlivingdecor.com/about">Same Site</a>',
    '<a href="mailto:hello@glowlivingdecor.com">Email</a>',
    '</p>',
  ].join(' ');

  const out = enforceExternalLinks(html);

  assert.match(
    out,
    /<a href="https:\/\/pinterest\.com\/glowliving" class="ext" target="_blank" rel="noopener noreferrer">Pinterest<\/a>/
  );
  assert.match(
    out,
    /<a href="http:\/\/example\.org\/decor" target="_blank" rel="nofollow noopener noreferrer">Partner<\/a>/
  );
  assert.match(
    out,
    /<a href="\/\/cdn\.external\.test\/guide" target="_blank" rel="noopener noreferrer">Protocol Relative<\/a>/
  );
  assert.match(out, /<a href="\/post\/warm-minimalism">Internal Post<\/a>/);
  assert.match(out, /<a href="#toc-1">Anchor Jump<\/a>/);
  assert.match(out, /<a href="https:\/\/glowlivingdecor\.com\/about">Same Site<\/a>/);
  assert.match(out, /<a href="mailto:hello@glowlivingdecor\.com">Email<\/a>/);

  assert.equal(isExternalHref('https://google.com'), true);
  assert.equal(isExternalHref('/category/home-living'), false);
  assert.equal(isExternalHref('#section-2'), false);
});

test('splitEditorialHtmlForAds splits cleanly at paragraph boundaries and middle without breaking nested tags', () => {
  const sample =
    '<p>Para 1</p><blockquote><p>Quoted nested para</p></blockquote><p>Para 2</p><p>Para 3</p><p>Para 4</p>';

  const segments = splitEditorialHtmlForAds(sample, {
    hasMiddleAd: true,
    paragraphIndices: [1, 3],
  });

  // Top-level paragraphs are Para 1 (idx 1), Para 2 (idx 2), Para 3 (idx 3), Para 4 (idx 4)
  // Middle of 4 top-level paragraphs is after Para 2 (idx 2)
  assert.equal(segments.length, 4);
  assert.equal(segments[0].afterParagraph, 1);
  assert.equal(segments[0].html, '<p>Para 1</p>');
  assert.equal(segments[1].isMiddleMarker, true);
  assert.match(segments[1].html, /<blockquote><p>Quoted nested para<\/p><\/blockquote><p>Para 2<\/p>/);
  assert.equal(segments[2].afterParagraph, 3);
  assert.equal(segments[2].html, '<p>Para 3</p>');
  assert.equal(segments[3].html, '<p>Para 4</p>');
});

test('sanitizeEditorialHtml preserves allowed rich-text styles and strips unsafe CSS and tags', () => {
  const input =
    '<p style="color: #FF5733; font-size: 20px; font-family: Georgia, serif; position: fixed; background-image: url(https://evil.test/x.png); background: url(javascript:alert(1))">Styled</p>' +
    '<style>body{display:none}</style><svg onload="alert(1)"></svg>' +
    '<figure data-align="center" style="width: 480px; max-width: 100%;"><img src="/images/a.jpg" data-original-src="https://res.cloudinary.com/aooyxc3d/image/upload/v1/a.jpg" contenteditable="false" /><figcaption>Caption</figcaption></figure>' +
    '<img src="data:text/html,<script>alert(1)</script>" data-original-src="javascript:evil()" />' +
    '<a href="https://partner.example" data-same-tab="true">Same tab</a>';

  const out = sanitizeEditorialHtml(input);
  assert.match(out, /color: #FF5733/);
  assert.match(out, /font-size: 20px/);
  assert.match(out, /font-family: Georgia, serif/);
  assert.doesNotMatch(out, /position:/i);
  assert.doesNotMatch(out, /url\(/i);
  assert.doesNotMatch(out, /<style/i);
  assert.doesNotMatch(out, /<svg/i);
  assert.doesNotMatch(out, /contenteditable/i);
  assert.doesNotMatch(out, /data:text\/html/i);
  assert.doesNotMatch(out, /javascript:/i);
  assert.match(out, /data-original-src="https:\/\/res\.cloudinary\.com\/aooyxc3d\/image\/upload\/v1\/a\.jpg"/);
  assert.match(out, /<figcaption>Caption<\/figcaption>/);
  assert.doesNotMatch(out, /partner\.example"[^>]*target="_blank"/);
});

