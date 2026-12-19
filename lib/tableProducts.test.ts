import assert from 'node:assert/strict';
import test from 'node:test';
import { extractTableProducts } from './tableProducts';

test('extractTableProducts handles 2-column Amazon table with span wrappers', () => {
  const html = `
    <p>Some intro paragraph.</p>
    <table>
      <thead>
        <tr><th>Product Name</th><th>Amazon Affiliate Link</th></tr>
      </thead>
      <tbody>
        <tr>
          <td><span><span>BAYKA Floating Wall Shelves</span></span></td>
          <td><a href="https://link.amazon/A005G9RwH"><span>Explore</span></a></td>
        </tr>
        <tr>
          <td><span>Woven Rattan Storage Basket</span></td>
          <td><a href="https://www.amazon.com/dp/B09XYZ1234"><span>View</span></a></td>
        </tr>
      </tbody>
    </table>
  `;

  const items = extractTableProducts(html);
  assert.equal(items.length, 2);

  assert.equal(items[0].title, 'BAYKA Floating Wall Shelves');
  assert.equal(items[0].url, 'https://link.amazon/A005G9RwH');
  assert.equal(items[0].isAmazon, true);
  assert.equal(items[0].storeLabel, 'Amazon');
  assert.equal(items[0].ctaLabel, 'Explore');
  assert.equal(items[0].price, undefined);
  assert.equal(items[0].imageUrl, undefined);

  assert.equal(items[1].title, 'Woven Rattan Storage Basket');
  assert.equal(items[1].url, 'https://www.amazon.com/dp/B09XYZ1234');
  assert.equal(items[1].isAmazon, true);
  assert.equal(items[1].ctaLabel, 'View');
});

test('extractTableProducts preserves affiliate tracking query parameters verbatim', () => {
  const html = `
    <table>
      <tr>
        <th><p>Patio Find</p></th>
        <th><p>Link</p></th>
      </tr>
      <tr>
        <td><p>String Lights Outdoor 50ft</p></td>
        <td><p><a href="https://link.amazon/A0b2Xfhme?utm_source=chatgpt.com&amp;tag=glowdecor-20">Shop Now</a></p></td>
      </tr>
    </table>
  `;

  const items = extractTableProducts(html);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'String Lights Outdoor 50ft');
  assert.equal(items[0].url, 'https://link.amazon/A0b2Xfhme?utm_source=chatgpt.com&tag=glowdecor-20');
  assert.equal(items[0].ctaLabel, 'Shop Now');
});

test('extractTableProducts extracts description, image (preferring data-original-src), and price when available', () => {
  const html = `
    <table>
      <tr>
        <th>Image</th>
        <th>Bedroom Find</th>
        <th>How It Complements the Room</th>
        <th>Price</th>
        <th>Shop</th>
      </tr>
      <tr>
        <td>
          <img
            src="https://res.cloudinary.com/demo/image/upload/w_200/lamp.jpg"
            data-original-src="https://res.cloudinary.com/demo/image/upload/lamp.jpg"
            alt="Ceramic Lamp"
          />
        </td>
        <td><span>Warm Ceramic Table Lamp</span></td>
        <td><span>Adds soft ambient glow for evening reading.</span></td>
        <td>$49.99</td>
        <td><a href="https://link.amazon/B0eKvUEho">View Product</a></td>
      </tr>
      <tr>
        <td><img src="https://example.com/vase.jpg" alt="Vase" /></td>
        <td>Fluted Glass Vase</td>
        <td>Elevates neutral bedside styling.</td>
        <td>£24.50</td>
        <td><a href="https://example-shop.com/fluted-vase?ref=blog">Buy</a></td>
      </tr>
      <tr>
        <td></td>
        <td>Linen Throw Pillow</td>
        <td>Breathable textured accent.</td>
        <td></td>
        <td><a href="https://amzn.to/3AbCdEf">Shop</a></td>
      </tr>
    </table>
  `;

  const items = extractTableProducts(html);
  assert.equal(items.length, 3);

  assert.equal(items[0].title, 'Warm Ceramic Table Lamp');
  assert.equal(items[0].note, 'Adds soft ambient glow for evening reading.');
  assert.equal(items[0].price, '$49.99');
  assert.equal(items[0].imageUrl, 'https://res.cloudinary.com/demo/image/upload/lamp.jpg');
  assert.equal(items[0].isAmazon, true);

  assert.equal(items[1].title, 'Fluted Glass Vase');
  assert.equal(items[1].price, '£24.50');
  assert.equal(items[1].imageUrl, 'https://example.com/vase.jpg');
  assert.equal(items[1].isAmazon, false);
  assert.equal(items[1].storeLabel, 'example-shop.com');
  assert.equal(items[1].url, 'https://example-shop.com/fluted-vase?ref=blog');

  assert.equal(items[2].title, 'Linen Throw Pillow');
  assert.equal(items[2].price, undefined);
  assert.equal(items[2].imageUrl, undefined);
});

test('extractTableProducts handles price-only cell alongside link title without using price as title', () => {
  const html = `
    <table>
      <tr>
        <td><a href="https://amzn.to/lamp123">Minimalist Desk Lamp</a></td>
        <td>$34.00</td>
      </tr>
      <tr>
        <td><a href="https://amzn.to/rug456">Jute Area Rug</a></td>
        <td>From $89.99</td>
      </tr>
      <tr>
        <td><a href="https://amzn.to/mat789">Bath Mat Set</a></td>
        <td>Rs. 2,400</td>
      </tr>
    </table>
  `;

  const items = extractTableProducts(html);
  assert.equal(items.length, 3);
  assert.equal(items[0].title, 'Minimalist Desk Lamp');
  assert.equal(items[0].price, '$34.00');
  assert.equal(items[1].title, 'Jute Area Rug');
  assert.equal(items[1].price, 'From $89.99');
  assert.equal(items[2].title, 'Bath Mat Set');
  assert.equal(items[2].price, 'Rs. 2,400');
});

test('extractTableProducts deduplicates identical links across rows or trailing slashes', () => {
  const html = `
    <table>
      <tr>
        <td>Item A</td>
        <td><a href="https://link.amazon/dup123/">Shop</a></td>
      </tr>
      <tr>
        <td>Item A Duplicate</td>
        <td><a href="https://link.amazon/dup123">Shop</a></td>
      </tr>
      <tr>
        <td>Item A With Param</td>
        <td><a href="https://link.amazon/dup123?tag=alt-20">Shop</a></td>
      </tr>
    </table>
  `;

  const items = extractTableProducts(html);
  assert.equal(items.length, 2);
  assert.equal(items[0].title, 'Item A');
  assert.equal(items[1].title, 'Item A With Param');
  assert.equal(items[1].url, 'https://link.amazon/dup123?tag=alt-20');
});

test('extractTableProducts returns empty array when no tables or no valid http(s) links exist', () => {
  assert.deepEqual(extractTableProducts('<p>No table here <a href="https://amzn.to/x">Body link</a></p>'), []);

  const invalidHtml = `
    <table>
      <tr><th>Name</th><th>Link</th></tr>
      <tr><td>Bad JS</td><td><a href="javascript:alert(1)">Click</a></td></tr>
      <tr><td>Internal</td><td><a href="/post/other">Read</a></td></tr>
      <tr><td>Anchor</td><td><a href="#top">Top</a></td></tr>
      <tr><td>Mail</td><td><a href="mailto:test@example.com">Email</a></td></tr>
    </table>
  `;
  assert.deepEqual(extractTableProducts(invalidHtml), []);
});
