import { describe, expect, it } from 'vitest';
import { Product } from '@/shared/interfaces/Iproduct.interface';
import { buildProductSchema, getProductAvailability } from '../productSchema';

const base = {
  id: 7,
  name: 'Chapeau Rif',
  price: 59,
  images: ['/a.webp'],
  category: 'Chapeaux',
  artisan: '',
  description: '',
} as unknown as Product;

const SITE = 'https://example.test';

describe('buildProductSchema', () => {
  it('omits material, artisan, availability, shipping and rating when unknown', () => {
    const schema = buildProductSchema(base, SITE) as Record<string, any>;
    expect(schema).not.toHaveProperty('material');
    expect(schema).not.toHaveProperty('manufacturer');
    expect(schema).not.toHaveProperty('aggregateRating');
    expect(schema).not.toHaveProperty('description');
    expect(schema.offers).not.toHaveProperty('availability');
    expect(schema.offers).not.toHaveProperty('shippingDetails');
  });

  it('publishes the facts recorded on the product', () => {
    const schema = buildProductSchema(
      {
        ...base,
        material: 'Paille de doum',
        artisan: 'Coopérative du Rif',
        stock_quantity: 4,
        rating_average: 4.5,
        rating_count: 3,
      } as Product,
      SITE
    ) as Record<string, any>;
    expect(schema.material).toBe('Paille de doum');
    expect(schema.manufacturer.name).toBe('Coopérative du Rif');
    expect(schema.sku).toBe('7');
    expect(schema.offers.price).toBe(59);
    expect(schema.offers.availability).toBe('https://schema.org/InStock');
    expect(schema.aggregateRating).toMatchObject({
      ratingValue: '4.5',
      reviewCount: 3,
    });
    expect(schema.image).toEqual(['https://example.test/a.webp']);
  });
});

describe('getProductAvailability', () => {
  it('is out of stock at zero stock or when marked unavailable', () => {
    expect(getProductAvailability({ stock_quantity: 0 })).toBe('OutOfStock');
    expect(
      getProductAvailability({ stock_quantity: 9, is_available: false })
    ).toBe('OutOfStock');
  });

  it('is unknown without a stock figure', () => {
    expect(getProductAvailability({})).toBeUndefined();
  });
});
