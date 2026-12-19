import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyLinkColorToHtml,
  areEditorFormatsEqual,
  buildFigureStyle,
  buildResponsiveImageStyle,
  clampFontSizePx,
  clampImageDimension,
  computeResizedDimensions,
  countInlineTextAlignments,
  countLinksInHtml,
  countWordsAndChars,
  getResponsiveAlignmentAttrs,
  hasCustomResponsiveAlignment,
  isValidHexColor,
  normalizeHexColor,
  normalizeTextAlignment,
  reconcileEditorHtmlSync,
  shouldIgnoreBlurSelection,
} from './editorUtils';

test('normalizeHexColor and isValidHexColor handle short, full, and invalid values', () => {
  assert.equal(normalizeHexColor('#f5a'), '#FF55AA');
  assert.equal(normalizeHexColor('8a9a8b'), '#8A9A8B');
  assert.equal(normalizeHexColor('  #2B2B2B '), '#2B2B2B');
  assert.equal(normalizeHexColor('not-a-hex'), null);
  assert.equal(normalizeHexColor('#12345'), null);
  assert.equal(isValidHexColor('#FFF'), true);
  assert.equal(isValidHexColor('#FF5733'), true);
  assert.equal(isValidHexColor('red'), false);
});

test('clampFontSizePx and clampImageDimension keep values within safe bounds', () => {
  assert.equal(clampFontSizePx(4), 8);
  assert.equal(clampFontSizePx(24), 24);
  assert.equal(clampFontSizePx(200), 96);
  assert.equal(clampFontSizePx('abc'), 16);

  assert.equal(clampImageDimension(20), 60);
  assert.equal(clampImageDimension(640), 640);
  assert.equal(clampImageDimension(9999), 1600);
  assert.equal(clampImageDimension('bad', 320), 320);
});

test('computeResizedDimensions preserves aspect ratio when locked and obeys bounds', () => {
  const grown = computeResizedDimensions({
    startW: 400,
    startH: 200,
    dx: 100,
    dy: 20,
    corner: 'se',
    lockAspect: true,
    maxW: 700,
  });
  assert.deepEqual(grown, { width: 500, height: 250 });

  const shrunkLeft = computeResizedDimensions({
    startW: 400,
    startH: 200,
    dx: 100, // dragging NW handle rightwards shrinks width
    dy: 0,
    corner: 'nw',
    lockAspect: true,
  });
  assert.deepEqual(shrunkLeft, { width: 300, height: 150 });

  const clampedMax = computeResizedDimensions({
    startW: 400,
    startH: 200,
    dx: 900,
    dy: 0,
    corner: 'ne',
    lockAspect: true,
    maxW: 600,
  });
  assert.deepEqual(clampedMax, { width: 600, height: 300 });

  const free = computeResizedDimensions({
    startW: 400,
    startH: 200,
    dx: 50,
    dy: 120,
    corner: 'se',
    lockAspect: false,
  });
  assert.deepEqual(free, { width: 450, height: 320 });
});

test('countWordsAndChars counts plain text accurately across tags and entities', () => {
  assert.deepEqual(countWordsAndChars(''), { words: 0, chars: 0 });
  assert.deepEqual(countWordsAndChars('<p><br></p>'), { words: 0, chars: 0 });
  const res = countWordsAndChars('<h2>Warm &amp; Cozy</h2><p>Hello&nbsp;world!</p>');
  assert.equal(res.words, 5); // Warm, &, Cozy, Hello, world!
  assert.equal(res.chars, 'Warm & Cozy Hello world!'.length);
});

test('buildResponsiveImageStyle and buildFigureStyle enforce max-width 100% and aspect ratio', () => {
  const imgStyle = buildResponsiveImageStyle({ width: 520, height: 340, align: 'right' });
  assert.match(imgStyle, /width: 520px/);
  assert.match(imgStyle, /max-width: 100%/);
  assert.match(imgStyle, /height: auto/);
  assert.match(imgStyle, /aspect-ratio: 520 \/ 340/);
  assert.match(imgStyle, /margin-left: auto; margin-right: 0/);

  const figImgStyle = buildResponsiveImageStyle({ width: 520, height: 340, insideFigure: true });
  assert.match(figImgStyle, /width: 100%/);

  const figStyle = buildFigureStyle(520, 'center');
  assert.match(figStyle, /width: 520px; max-width: 100%/);
  assert.match(figStyle, /margin-left: auto; margin-right: auto/);
});

test('normalizeTextAlignment accepts valid values only and normalizes casing/whitespace', () => {
  assert.equal(normalizeTextAlignment('left'), 'left');
  assert.equal(normalizeTextAlignment('  CENTER '), 'center');
  assert.equal(normalizeTextAlignment('Right'), 'right');
  assert.equal(normalizeTextAlignment('justify'), 'justify');
  assert.equal(normalizeTextAlignment('start'), undefined);
  assert.equal(normalizeTextAlignment(''), undefined);
  assert.equal(normalizeTextAlignment(null), undefined);
  assert.equal(normalizeTextAlignment(123), undefined);
});

test('hasCustomResponsiveAlignment and getResponsiveAlignmentAttrs preserve unset defaults and independence', () => {
  assert.equal(hasCustomResponsiveAlignment(undefined), false);
  assert.equal(hasCustomResponsiveAlignment(null), false);
  assert.equal(hasCustomResponsiveAlignment({}), false);
  assert.equal(hasCustomResponsiveAlignment({ includeHeadings: true, overrideInline: false }), false);
  assert.equal(hasCustomResponsiveAlignment({ desktop: 'left' }), true);
  assert.equal(hasCustomResponsiveAlignment({ mobile: 'justify' }), true);
  assert.equal(hasCustomResponsiveAlignment({ includeHeadings: false }), true);
  assert.equal(hasCustomResponsiveAlignment({ overrideInline: true }), true);

  // Unset emits no data-align-* attributes
  assert.deepEqual(getResponsiveAlignmentAttrs({}), {});
  assert.deepEqual(
    getResponsiveAlignmentAttrs({ includeHeadings: false, overrideInline: true }),
    {}
  );

  // Desktop-only does not emit mobile attribute
  assert.deepEqual(getResponsiveAlignmentAttrs({ desktop: 'right' }), {
    'data-align-desktop': 'right',
  });

  // Mobile-only does not emit desktop attribute
  assert.deepEqual(getResponsiveAlignmentAttrs({ mobile: 'justify' }), {
    'data-align-mobile': 'justify',
  });

  // Independent values + optional flags + previewMode
  assert.deepEqual(
    getResponsiveAlignmentAttrs(
      { desktop: 'left', mobile: 'justify', includeHeadings: false, overrideInline: true },
      'mobile'
    ),
    {
      'data-align-desktop': 'left',
      'data-align-mobile': 'justify',
      'data-align-headings': 'false',
      'data-align-override': 'true',
      'data-align-preview': 'mobile',
    }
  );
});

test('countInlineTextAlignments counts block elements with inline text-align styles', () => {
  assert.equal(countInlineTextAlignments(''), 0);
  assert.equal(countInlineTextAlignments('<p>Plain text</p><h2>Heading</h2>'), 0);
  assert.equal(
    countInlineTextAlignments(
      '<h1 style="text-align: left;">Title</h1><p style="color: red; text-align:center">One</p><blockquote style=\'text-align: right\'>Two</blockquote><span style="text-align: center">Ignored inline</span>'
    ),
    3
  );
});

test('reconcileEditorHtmlSync prevents stale intermediate emits from clobbering editor DOM', () => {
  // Latest emitted value matches prop
  assert.deepEqual(
    reconcileEditorHtmlSync({
      value: '<p>B</p>',
      lastEmitted: '<p>B</p>',
      pendingEmits: ['<p>A</p>', '<p>B</p>'],
      domHtml: '<p>B</p>',
      exitedSourceMode: false,
    }),
    { shouldWriteDom: false, nextPendingEmits: [] }
  );

  // Rapid edits B -> C where parent renders stale intermediate B first
  assert.deepEqual(
    reconcileEditorHtmlSync({
      value: '<p>B</p>',
      lastEmitted: '<p>C</p>',
      pendingEmits: ['<p>B</p>', '<p>C</p>'],
      domHtml: '<p>C</p>',
      exitedSourceMode: false,
    }),
    { shouldWriteDom: false, nextPendingEmits: ['<p>C</p>'] }
  );

  // Genuine external change (e.g., draft restore or switching posts) writes DOM
  assert.deepEqual(
    reconcileEditorHtmlSync({
      value: '<p>External</p>',
      lastEmitted: '<p>C</p>',
      pendingEmits: ['<p>C</p>'],
      domHtml: '<p>C</p>',
      exitedSourceMode: false,
    }),
    { shouldWriteDom: true, nextPendingEmits: [] }
  );

  // Exiting HTML source mode always restores DOM
  assert.deepEqual(
    reconcileEditorHtmlSync({
      value: '<p>Same</p>',
      lastEmitted: '<p>Same</p>',
      pendingEmits: [],
      domHtml: '<p>Same</p>',
      exitedSourceMode: true,
    }),
    { shouldWriteDom: true, nextPendingEmits: [] }
  );
});

test('shouldIgnoreBlurSelection guards against blur collapsing or resetting selection to top', () => {
  assert.equal(
    shouldIgnoreBlurSelection({
      prevValid: false,
      prevCollapsed: false,
      prevAtRootStart: false,
      nextCollapsed: true,
      nextAtRootStart: true,
    }),
    false
  );
  assert.equal(
    shouldIgnoreBlurSelection({
      prevValid: true,
      prevCollapsed: false,
      prevAtRootStart: false,
      nextCollapsed: true,
      nextAtRootStart: false,
    }),
    true
  );
  assert.equal(
    shouldIgnoreBlurSelection({
      prevValid: true,
      prevCollapsed: true,
      prevAtRootStart: false,
      nextCollapsed: true,
      nextAtRootStart: true,
    }),
    true
  );
  assert.equal(
    shouldIgnoreBlurSelection({
      prevValid: true,
      prevCollapsed: false,
      prevAtRootStart: false,
      nextCollapsed: false,
      nextAtRootStart: false,
    }),
    false
  );
});

test('areEditorFormatsEqual performs shallow comparison without false positives', () => {
  const base = { block: 'p', bold: true, italic: false };
  assert.equal(areEditorFormatsEqual(base, base), true);
  assert.equal(areEditorFormatsEqual(base, { block: 'p', bold: true, italic: false }), true);
  assert.equal(areEditorFormatsEqual(base, { block: 'h2', bold: true, italic: false }), false);
  assert.equal(areEditorFormatsEqual(base, { block: 'p', bold: false, italic: false }), false);
});

test('countLinksInHtml and applyLinkColorToHtml recolor all links including nested spans while preserving non-color styles', () => {
  const sample =
    '<p style="color: #333;">Read <a href="https://a.example" style="font-weight: 600; color: #999;"><span style="color: #222; font-size: 16px;">Link One</span></a> ' +
    'and <a href="/b"><font color="red">Link Two</font></a> plus plain text.</p>';

  assert.equal(countLinksInHtml(''), 0);
  assert.equal(countLinksInHtml('<p>No links</p>'), 0);
  assert.equal(countLinksInHtml(sample), 2);

  // Blue (also handles nested span color & font color attr)
  const blue = applyLinkColorToHtml(sample, '#1d4ed8');
  assert.equal(blue.updatedCount, 2);
  assert.match(blue.html, /style="font-weight: 600; color: #1D4ED8"/);
  assert.match(blue.html, /<span style="font-size: 16px">Link One<\/span>/);
  assert.match(blue.html, /<a href="\/b" style="color: #1D4ED8"><font>Link Two<\/font><\/a>/);
  assert.match(blue.html, /<p style="color: #333;">/);

  // Same as surrounding text (inherit)
  const same = applyLinkColorToHtml(blue.html, 'inherit');
  assert.equal(same.updatedCount, 2);
  assert.match(same.html, /style="font-weight: 600; color: inherit"/);
  assert.match(same.html, /<a href="\/b" style="color: inherit">/);

  // Reset removes inline link color while keeping font-weight
  const reset = applyLinkColorToHtml(same.html, 'reset');
  assert.equal(reset.updatedCount, 2);
  assert.match(reset.html, /<a href="https:\/\/a\.example" style="font-weight: 600">/);
  assert.match(reset.html, /<a href="\/b">/);
  assert.doesNotMatch(reset.html, /<a[^>]*color:/);

  // Safe no-op when there are no links
  const none = applyLinkColorToHtml('<p>Only text</p>', '#15803D');
  assert.equal(none.updatedCount, 0);
  assert.equal(none.html, '<p>Only text</p>');
});
