import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractDynamicSlug,
  findSavedPublicOriginalUrl,
  isLikelyShortUrl,
  isPrivateOrLocalHost,
} from './shortUrlLogic';

test('extractDynamicSlug parses /r/<slug> across any host', () => {
  assert.equal(extractDynamicSlug('https://komas.my/r/menu-2026'), 'menu-2026');
  assert.equal(extractDynamicSlug('http://localhost:5001/r/dewan_hall/'), 'dewan_hall');
  assert.equal(extractDynamicSlug('https://example.com/about'), null);
  assert.equal(extractDynamicSlug('not-a-url'), null);
});

test('isLikelyShortUrl detects both /r/slug and public shortener domains', () => {
  assert.equal(isLikelyShortUrl('http://localhost:3000/r/promo1'), true);
  assert.equal(isLikelyShortUrl('https://is.gd/abc123'), true);
  assert.equal(isLikelyShortUrl('https://bit.ly/3xyz'), true);
  assert.equal(isLikelyShortUrl('https://masjidputranilai.my/gallery'), false);
});

test('findSavedPublicOriginalUrl resolves stored public short links case-insensitively', () => {
  const found = findSavedPublicOriginalUrl('https://IS.GD/MySlug/', [
    {
      id: 'pub-1',
      shortUrl: 'https://is.gd/MySlug',
      originalUrl: 'https://example.com/wedding-package?pax=600',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ]);
  assert.equal(found, 'https://example.com/wedding-package?pax=600');
  assert.equal(findSavedPublicOriginalUrl('https://is.gd/other', []), null);
});

test('isPrivateOrLocalHost blocks loopback and RFC1918 addresses', () => {
  assert.equal(isPrivateOrLocalHost('localhost'), true);
  assert.equal(isPrivateOrLocalHost('127.0.0.1'), true);
  assert.equal(isPrivateOrLocalHost('192.168.1.50'), true);
  assert.equal(isPrivateOrLocalHost('10.0.0.5'), true);
  assert.equal(isPrivateOrLocalHost('172.16.4.2'), true);
  assert.equal(isPrivateOrLocalHost('169.254.169.254'), true);
  assert.equal(isPrivateOrLocalHost('is.gd'), false);
  assert.equal(isPrivateOrLocalHost('google.com'), false);
});
