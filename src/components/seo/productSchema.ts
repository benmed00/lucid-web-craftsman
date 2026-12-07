import { Product } from '@/shared/interfaces/Iproduct.interface';

export type ProductAvailability = 'InStock' | 'OutOfStock';

/**
 * Availability from the product record only. Returns undefined when the stock
 * is unknown, so nothing unverified is published.
 */
export const getProductAvailability = (
  product: Pick<Product, 'stock_quantity' | 'is_available'>
): ProductAvailability | undefined => {
  if (product.is_available === false) return 'OutOfStock';
  if (typeof product.stock_quantity !== 'number') return undefined;
  return product.stock_quantity > 0 ? 'InStock' : 'OutOfStock';
};

const nonEmpty = (value?: string | null) => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};

/**
 * Product JSON-LD built only from facts on the product record: unknown values
 * are omitted rather than replaced with defaults.
 */
export const buildProductSchema = (product: Product, siteUrl: string) => {
  const availability = getProductAvailability(product);
  const material = nonEmpty(product.material);
  const artisan = nonEmpty(product.artisan);
  const description = nonEmpty(product.description)?.substring(0, 500);
  const reviewCount = product.rating_count ?? 0;
  const ratingValue = product.rating_average;
  const hasRating =
    reviewCount > 0 && typeof ratingValue === 'number' && ratingValue > 0;

  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    ...(description && { description }),
    image: (product.images ?? []).map((img) =>
      img.startsWith('http') ? img : `${siteUrl}${img}`
    ),
    sku: product.id.toString(),
    ...(nonEmpty(product.category) && { category: product.category }),
    ...(material && { material }),
    brand: { '@type': 'Brand', name: 'Rif Raw Straw' },
    ...(artisan && {
      manufacturer: { '@type': 'Organization', name: artisan },
    }),
    offers: {
      '@type': 'Offer',
      price: product.price,
      priceCurrency: 'EUR',
      ...(availability && {
        availability: `https://schema.org/${availability}`,
      }),
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@type': 'Organization', name: 'Rif Raw Straw' },
    },
    ...(hasRating && {
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: ratingValue.toFixed(1),
        reviewCount,
        bestRating: '5',
        worstRating: '1',
      },
    }),
  };
};
