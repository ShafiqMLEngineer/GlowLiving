import test from 'node:test';
import assert from 'node:assert/strict';
import { getOptimizedCloudinaryUrl, isOwnedCloudinaryUrl } from './cloudinaryUrl';

const SAMPLE = 'https://res.cloudinary.com/aooyxc3d/image/upload/v1797446977/celc1scsrh9qy8jd3ubb.png';

test('injects f_auto, q_auto, c_limit, w_ into owned Cloudinary URLs', () => {
  assert.equal(
    getOptimizedCloudinaryUrl(SAMPLE, { width: 640 }),
    'https://res.cloudinary.com/aooyxc3d/image/upload/f_auto,q_auto,c_limit,w_640/v1797446977/celc1scsrh9qy8jd3ubb.png'
  );
  assert.equal(
    getOptimizedCloudinaryUrl(SAMPLE),
    'https://res.cloudinary.com/aooyxc3d/image/upload/f_auto,q_auto/v1797446977/celc1scsrh9qy8jd3ubb.png'
  );
});

test('clamps requested widths to safe bounds', () => {
  assert.equal(
    getOptimizedCloudinaryUrl(SAMPLE, { width: 10 }),
    'https://res.cloudinary.com/aooyxc3d/image/upload/f_auto,q_auto,c_limit,w_40/v1797446977/celc1scsrh9qy8jd3ubb.png'
  );
  assert.equal(
    getOptimizedCloudinaryUrl(SAMPLE, { width: 9000 }),
    'https://res.cloudinary.com/aooyxc3d/image/upload/f_auto,q_auto,c_limit,w_2400/v1797446977/celc1scsrh9qy8jd3ubb.png'
  );
});

test('does not double-transform already optimized Cloudinary URLs', () => {
  const already =
    'https://res.cloudinary.com/aooyxc3d/image/upload/f_auto,q_auto,w_300/v1797446977/logo.png';
  assert.equal(getOptimizedCloudinaryUrl(already, { width: 640 }), already);
});

test('leaves non-Cloudinary, local, and empty URLs unchanged', () => {
  assert.equal(getOptimizedCloudinaryUrl('/images/test.jpg', { width: 640 }), '/images/test.jpg');
  assert.equal(
    getOptimizedCloudinaryUrl('https://example.com/photo.jpg', { width: 640 }),
    'https://example.com/photo.jpg'
  );
  assert.equal(getOptimizedCloudinaryUrl(''), '');
  assert.equal(getOptimizedCloudinaryUrl(null), '');
});

test('isOwnedCloudinaryUrl checks cloud prefix', () => {
  assert.equal(isOwnedCloudinaryUrl(SAMPLE), true);
  assert.equal(isOwnedCloudinaryUrl('https://res.cloudinary.com/other/image/upload/x.png'), false);
});
