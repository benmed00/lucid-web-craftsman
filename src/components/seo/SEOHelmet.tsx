import { Helmet } from 'react-helmet-async';
import { Product } from '@/shared/interfaces/Iproduct.interface';
import { buildProductSchema, getProductAvailability } from './productSchema';
import {
  DEFAULT_SOCIAL_IMAGE,
  resolvePageUrl,
  resolveSocialImage,
  STOREFRONT_ORIGIN,
} from './metadataUrls';

interface SEOProps {
  title?: string;
  description?: string;
  keywords?: string[] | string;
  image?: string;
  url?: string;
  type?: 'website' | 'product' | 'article';
  product?: Product;
  article?: {
    author?: string;
    publishedTime?: string;
    modifiedTime?: string;
    section?: string;
    tags?: string[];
  };
  pagination?: {
    currentPage: number;
    totalPages: number;
    baseUrl: string;
  };
  noindex?: boolean;
}

const SEOHelmet = ({
  title = 'Rif Raw Straw - Artisanat Marocain Authentique',
  description = 'Découvrez notre collection de sacs et chapeaux fabriqués à la main dans les montagnes du Rif. Artisanat durable et savoir-faire traditionnel marocain.',
  keywords: keywordsProp = [
    'artisanat marocain',
    'sacs fait main',
    'chapeaux paille',
    'rif',
    'artisan',
    'durable',
    'traditionnel',
  ],
  image = DEFAULT_SOCIAL_IMAGE,
  url,
  type = 'website',
  product,
  article,
  pagination,
  noindex = false,
}: SEOProps) => {
  // Ensure keywords is always an array
  const keywords = Array.isArray(keywordsProp)
    ? keywordsProp
    : typeof keywordsProp === 'string' && keywordsProp.length > 0
      ? keywordsProp.split(',').map((k) => k.trim())
      : [
          'artisanat marocain',
          'sacs fait main',
          'chapeaux paille',
          'rif',
          'artisan',
          'durable',
          'traditionnel',
        ];
  const siteUrl = STOREFRONT_ORIGIN;
  const fullUrl = resolvePageUrl(url);
  const fullImageUrl = resolveSocialImage(image);

  const productAvailability = product
    ? getProductAvailability(product)
    : undefined;

  // Generate structured data
  const generateStructuredData = () => {
    const baseData = {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'Rif Raw Straw',
      url: siteUrl,
      logo: `${siteUrl}/favicon.png`,
      description: description,
      address: {
        '@type': 'PostalAddress',
        addressCountry: 'MA',
        addressRegion: 'Rif Mountains',
      },
      sameAs: ['https://instagram.com/artisan_maroc'],
    };

    if (type === 'product' && product) {
      return buildProductSchema(product, siteUrl);
    }

    if (type === 'article' && article) {
      return {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: title,
        description: description,
        image: fullImageUrl,
        author: {
          '@type': 'Person',
          name: article.author || 'Rif Raw Straw',
        },
        publisher: {
          '@type': 'Organization',
          name: 'Rif Raw Straw',
          logo: {
            '@type': 'ImageObject',
            url: `${siteUrl}/favicon.png`,
          },
        },
        datePublished: article.publishedTime,
        dateModified: article.modifiedTime || article.publishedTime,
        articleSection: article.section,
        keywords: article.tags?.join(', ') || keywords.join(', '),
      };
    }

    return baseData;
  };

  return (
    <Helmet>
      {/* Basic Meta Tags */}
      <title>{title}</title>
      <meta name="description" content={description} />
      <meta name="keywords" content={keywords.join(', ')} />
      <link rel="canonical" href={fullUrl} />

      {/* Pagination Meta */}
      {pagination && pagination.currentPage > 1 && (
        <link
          rel="prev"
          href={`${siteUrl}${pagination.baseUrl}?page=${pagination.currentPage - 1}`}
        />
      )}
      {pagination && pagination.currentPage < pagination.totalPages && (
        <link
          rel="next"
          href={`${siteUrl}${pagination.baseUrl}?page=${pagination.currentPage + 1}`}
        />
      )}
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:image" content={fullImageUrl} />
      <meta property="og:url" content={fullUrl} />
      <meta
        property="og:type"
        content={type === 'article' ? 'article' : 'website'}
      />
      <meta property="og:site_name" content="Rif Raw Straw" />
      <meta property="og:locale" content="fr_FR" />

      {product && (
        <>
          <meta property="product:brand" content="Rif Raw Straw" />
          {productAvailability && (
            <meta
              property="product:availability"
              content={
                productAvailability === 'InStock' ? 'in stock' : 'out of stock'
              }
            />
          )}
          <meta property="product:condition" content="new" />
          <meta
            property="product:price:amount"
            content={product.price.toString()}
          />
          <meta property="product:price:currency" content="EUR" />
        </>
      )}

      {/* Twitter Card */}
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={fullImageUrl} />

      {/* Additional SEO Meta Tags */}
      <meta
        name="robots"
        content={
          noindex
            ? 'noindex, nofollow, noarchive, nosnippet'
            : 'index, follow, max-image-preview:large'
        }
      />
      <meta
        name="googlebot"
        content={
          noindex
            ? 'noindex, nofollow, noarchive, nosnippet'
            : 'index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1'
        }
      />
      <meta name="language" content="French" />
      <meta name="revisit-after" content="7 days" />
      <meta name="author" content="Rif Raw Straw" />

      {/* Structured Data */}
      <script type="application/ld+json">
        {JSON.stringify(generateStructuredData())}
      </script>

      {/* Performance and Mobile Optimization */}
      <meta
        name="viewport"
        content="width=device-width, initial-scale=1.0, viewport-fit=cover"
      />
      <meta name="theme-color" content="#84724B" />
      <meta name="msapplication-TileColor" content="#84724B" />

      {/* Preconnect to external domains for performance */}
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link
        rel="preconnect"
        href="https://fonts.gstatic.com"
        crossOrigin="anonymous"
      />

      {/* DNS Prefetch for external resources */}
      <link rel="dns-prefetch" href="//fonts.googleapis.com" />
      <link rel="dns-prefetch" href="//fonts.gstatic.com" />
    </Helmet>
  );
};

export default SEOHelmet;
