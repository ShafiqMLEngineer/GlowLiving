import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDownloadFilename,
  getOriginalImageUrl,
  isPrivateOrLoopbackHost,
  validateProxyImageUrl,
} from './imageProxyPolicy';

test('validateProxyImageUrl allows local /images/ paths and blocks traversal', () => {
  assert.deepEqual(validateProxyImageUrl('/images/hero.jpg'), {
    ok: true,
    kind: 'local',
    relativePath: 'hero.jpg',
  });
  assert.equal(validateProxyImageUrl('/images/../secret.txt').ok, false);
  assert.equal(validateProxyImageUrl('/images/%2e%2e/secret.txt').ok, false);
  assert.equal(validateProxyImageUrl('/etc/passwd').ok, false);
  assert.equal(validateProxyImageUrl('//res.cloudinary.com/aooyxc3d/image/upload/a.jpg').ok, false);
  assert.equal(validateProxyImageUrl('/images/').ok, false);
});

test('validateProxyImageUrl allows only configured HTTPS storage hosts and blocks SSRF targets', () => {
  assert.equal(
    validateProxyImageUrl('https://res.cloudinary.com/aooyxc3d/image/upload/v1700/blog/a.jpg').ok,
    true
  );
  assert.equal(
    validateProxyImageUrl('https://res.cloudinary.com/othercloud/image/upload/v1/a.jpg').ok,
    false
  );
  assert.equal(
    validateProxyImageUrl(
      'https://firebasestorage.googleapis.com/v0/b/gen-lang-client-0177027013.firebasestorage.app/o/img.png?alt=media'
    ).ok,
    true
  );
  assert.equal(
    validateProxyImageUrl('https://firebasestorage.googleapis.com/v0/b/evil-bucket/o/img.png').ok,
    false
  );
  assert.equal(validateProxyImageUrl('http://169.254.169.254/latest/meta-data/').ok, false);
  assert.equal(validateProxyImageUrl('https://169.254.169.254/latest/meta-data/').ok, false);
  assert.equal(validateProxyImageUrl('https://127.0.0.1/admin').ok, false);
  assert.equal(validateProxyImageUrl('https://localhost:3000/images/a.jpg').ok, false);
  assert.equal(validateProxyImageUrl('https://10.0.0.1/a.jpg').ok, false);
  assert.equal(validateProxyImageUrl('https://192.168.1.5/a.jpg').ok, false);
  assert.equal(validateProxyImageUrl('https://[::1]/a.jpg').ok, false);
  assert.equal(validateProxyImageUrl('https://evil.example.com/a.jpg').ok, false);
  assert.equal(validateProxyImageUrl('http://res.cloudinary.com/aooyxc3d/image/upload/a.jpg').ok, false);
  assert.equal(validateProxyImageUrl('javascript:alert(1)').ok, false);
});

test('isPrivateOrLoopbackHost detects private IPv4/IPv6 and local domains', () => {
  assert.equal(isPrivateOrLoopbackHost('172.16.0.1'), true);
  assert.equal(isPrivateOrLoopbackHost('172.32.0.1'), false);
  assert.equal(isPrivateOrLoopbackHost('metadata.google.internal'), true);
  assert.equal(isPrivateOrLoopbackHost('2130706433'), true);
  assert.equal(isPrivateOrLoopbackHost('res.cloudinary.com'), false);
});

test('getOriginalImageUrl prefers data-original-src and strips Cloudinary resize transforms', () => {
  assert.equal(
    getOriginalImageUrl(
      'https://res.cloudinary.com/aooyxc3d/image/upload/w_300/v1/a.jpg',
      'https://res.cloudinary.com/aooyxc3d/image/upload/v1/orig.jpg'
    ),
    'https://res.cloudinary.com/aooyxc3d/image/upload/v1/orig.jpg'
  );
  assert.equal(
    getOriginalImageUrl('https://res.cloudinary.com/aooyxc3d/image/upload/w_400,h_300,c_fill/v123/blogs/vase.jpg'),
    'https://res.cloudinary.com/aooyxc3d/image/upload/v123/blogs/vase.jpg'
  );
  assert.equal(getOriginalImageUrl('javascript:alert(1)'), '');
});

test('buildDownloadFilename produces readable branded filenames', () => {
  assert.equal(
    buildDownloadFilename({
      caption: 'Sage Ceramic Vase on Oak Table!',
      alt: 'editorial image',
      postTitle: 'Warm Minimalism',
      mimeType: 'image/jpeg',
    }),
    'glowlivingdecor-sage-ceramic-vase-on-oak-table.jpg'
  );
  assert.equal(
    buildDownloadFilename({
      alt: 'Editorial image',
      postTitle: 'Warm Minimalism Guide',
      index: 1,
      mimeType: 'image/png',
    }),
    'glowlivingdecor-warm-minimalism-guide-2.png'
  );
  assert.equal(
    buildDownloadFilename({ url: 'https://res.cloudinary.com/aooyxc3d/image/upload/v1/pic.webp' }),
    'glowlivingdecor-image.webp'
  );
});
