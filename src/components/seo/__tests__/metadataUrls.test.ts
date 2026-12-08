import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SOCIAL_IMAGE,
  resolvePageUrl,
  resolveSocialImage,
} from '../metadataUrls';

describe('social image URLs', () => {
  it.each([
    ['/assets/hat.webp', 'https://www.rifelegance.com/assets/hat.webp'],
    ['assets/hat.webp', 'https://www.rifelegance.com/assets/hat.webp'],
    [
      'https://images.example.com/hat.webp?w=1200',
      'https://images.example.com/hat.webp?w=1200',
    ],
    ['//images.example.com/hat.webp', 'https://images.example.com/hat.webp'],
    [
      'http://images.example.com/hat.webp',
      'https://images.example.com/hat.webp',
    ],
    ['', DEFAULT_SOCIAL_IMAGE],
    ['data:image/png;base64,abc', DEFAULT_SOCIAL_IMAGE],
    ['javascript:alert(1)', DEFAULT_SOCIAL_IMAGE],
    ['https://user:password@example.com/hat.webp', DEFAULT_SOCIAL_IMAGE],
  ])('resolves %s to an absolute HTTPS image', (input, expected) => {
    expect(resolveSocialImage(input)).toBe(expected);
  });
  it('uses an absolute default when no image is supplied', () => {
    expect(resolveSocialImage()).toBe(DEFAULT_SOCIAL_IMAGE);
  });
});

describe('page URLs', () => {
  it.each([
    [undefined, 'https://www.rifelegance.com/'],
    ['/products/2', 'https://www.rifelegance.com/products/2'],
    ['blog/7', 'https://www.rifelegance.com/blog/7'],
    [
      'https://rif-raw-straw.lovable.app/products?page=2',
      'https://www.rifelegance.com/products?page=2',
    ],
  ])('keeps the page on the primary host: %s', (input, expected) => {
    expect(resolvePageUrl(input)).toBe(expected);
  });
});
