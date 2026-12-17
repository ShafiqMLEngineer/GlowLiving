import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultFlatNavLinks,
  getPageHref,
  isNavItemActive,
  isValidNavUrl,
  normalizeNavUrl,
  resolveEffectiveNavLinks,
  validateNavLinks,
} from './navUtils';
import type { CategoryItem, NavLinkItem, PageItem, SiteSettings } from '../types/blog';

const sampleCategories: CategoryItem[] = [
  { id: 'c2', name: 'Room Decor', slug: 'room', group: 'Home Living', description: '' },
  { id: 'c1', name: 'Home Decor', slug: 'home-decor', group: 'Home Living', description: '' },
  { id: 'c3', name: 'Garden Decor', slug: 'garden-decor', group: 'Home Living', description: '' },
];

const samplePages: PageItem[] = [
  { id: 'p-contact', slug: 'contact', title: 'Contact Us', subtitle: '', content: '', seoTitle: '', seoDescription: '', showInNav: true, showInFooter: true, updatedAt: '' },
  { id: 'p-disclaimer', slug: 'disclaimer', title: 'Disclaimer', subtitle: '', content: '', seoTitle: '', seoDescription: '', showInNav: false, showInFooter: true, updatedAt: '' },
  { id: 'p-about', slug: 'about', title: 'About Glow Living Decor', subtitle: '', content: '', seoTitle: '', seoDescription: '', showInNav: true, showInFooter: true, updatedAt: '' },
  { id: 'p-privacy', slug: 'privacy-policy', title: 'Privacy Policy', subtitle: '', content: '', seoTitle: '', seoDescription: '', showInNav: true, showInFooter: true, updatedAt: '' },
  { id: 'p-guide', slug: 'style-guide', title: 'Style Guide', subtitle: '', content: '', seoTitle: '', seoDescription: '', showInNav: true, showInFooter: false, updatedAt: '' },
];

test('buildDefaultFlatNavLinks returns flat deduplicated deterministic items without empty groups', () => {
  const links = buildDefaultFlatNavLinks(
    { navLinks: [{ id: 'nav-home', label: 'Home', url: '/', openInNewTab: false, enabled: true }] },
    sampleCategories,
    samplePages
  );
  assert.deepEqual(
    links.map((l) => [l.label, l.url]),
    [
      ['Home', '/'],
      ['Garden Decor', '/category/garden-decor'],
      ['Home Decor', '/category/home-decor'],
      ['Room Decor', '/category/room'],
      ['About', '/about'],
      ['Contact', '/contact'],
      ['Privacy Policy', '/privacy-policy'],
      ['Style Guide', '/p/style-guide'],
    ]
  );
});

test('buildDefaultFlatNavLinks deduplicates overlapping URLs from settings.navLinks', () => {
  const links = buildDefaultFlatNavLinks(
    {
      navLinks: [
        { id: 'n1', label: 'Home', url: '/', openInNewTab: false, enabled: true },
        { id: 'n2', label: 'Interiors', url: '/category/home-decor/', openInNewTab: false, enabled: true },
      ],
    },
    sampleCategories,
    []
  );
  assert.equal(links.filter((l) => normalizeNavUrl(l.url) === '/category/home-decor').length, 1);
  assert.equal(links[1].label, 'Interiors');
});

test('resolveEffectiveNavLinks honors explicit deletions when layout.navManaged is true', () => {
  const managedSettings = {
    navLinks: [{ id: 'nav-home', label: 'Home', url: '/', openInNewTab: false, enabled: true }],
    layout: { navManaged: true },
  } as unknown as SiteSettings;
  const resolved = resolveEffectiveNavLinks(managedSettings, sampleCategories, samplePages);
  assert.deepEqual(resolved.map((l) => l.label), ['Home']);

  const emptyManaged = { navLinks: [], layout: { navManaged: true } } as unknown as SiteSettings;
  assert.deepEqual(resolveEffectiveNavLinks(emptyManaged, sampleCategories, samplePages), []);
});

test('isValidNavUrl accepts safe internal and external URLs and rejects unsafe schemes', () => {
  assert.equal(isValidNavUrl('/'), true);
  assert.equal(isValidNavUrl('/category/home-decor'), true);
  assert.equal(isValidNavUrl('https://pinterest.com/glow'), true);
  assert.equal(isValidNavUrl('http://example.com'), true);
  assert.equal(isValidNavUrl('mailto:hello@example.com'), true);
  assert.equal(isValidNavUrl('#footer'), true);

  assert.equal(isValidNavUrl(''), false);
  assert.equal(isValidNavUrl('   '), false);
  assert.equal(isValidNavUrl('javascript:alert(1)'), false);
  assert.equal(isValidNavUrl('JAVASCRIPT:alert(1)'), false);
  assert.equal(isValidNavUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isValidNavUrl('//evil.com'), false);
  assert.equal(isValidNavUrl('not-a-url'), false);
  assert.equal(isValidNavUrl('/has space'), false);
});

test('validateNavLinks catches empty labels, invalid URLs, duplicate URLs, and duplicate labels', () => {
  const items: NavLinkItem[] = [
    { id: '1', label: 'Home', url: '/', openInNewTab: false, enabled: true },
    { id: '2', label: '  ', url: '/about', openInNewTab: false, enabled: true },
    { id: '3', label: 'Bad', url: 'javascript:void(0)', openInNewTab: false, enabled: true },
    { id: '4', label: 'Start', url: '//', openInNewTab: false, enabled: true },
    { id: '5', label: 'About', url: '/about/', openInNewTab: false, enabled: true },
    { id: '6', label: 'Our Story', url: '/about', openInNewTab: false, enabled: true },
    { id: '7', label: 'home', url: '/landing', openInNewTab: false, enabled: true },
  ];
  const res = validateNavLinks(items);
  assert.equal(res.valid, false);
  assert.ok(res.errorsById['2']);
  assert.ok(res.errorsById['3']);
  assert.ok(res.errorsById['4']);
  assert.ok(res.errorsById['6']);
  assert.ok(res.errorsById['7']);
  assert.equal(res.errorsById['1'], undefined);
  assert.equal(res.errorsById['5'], undefined);
});

test('getPageHref and isNavItemActive resolve core and custom routes accurately', () => {
  assert.equal(getPageHref('about'), '/about');
  assert.equal(getPageHref('custom-page'), '/p/custom-page');
  assert.equal(isNavItemActive('/', '/'), true);
  assert.equal(isNavItemActive('/about', '/'), false);
  assert.equal(isNavItemActive('/category/room', '/category/room'), true);
  assert.equal(isNavItemActive('/category/room-decor', '/category/room'), false);
  assert.equal(isNavItemActive('/about', 'https://example.com'), false);
});
