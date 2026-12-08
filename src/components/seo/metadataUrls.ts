import shareImage from '@/assets/boutique-share.jpg.asset.json';

export const STOREFRONT_ORIGIN = 'https://www.rifelegance.com';
export const DEFAULT_SOCIAL_IMAGE = `${STOREFRONT_ORIGIN}${shareImage.url}`;

/** Resolve images without concatenating a host and an unprefixed path. */
export function resolveSocialImage(image?: string): string {
  if (!image?.trim()) return DEFAULT_SOCIAL_IMAGE;
  try {
    const resolved = new URL(image.trim(), `${STOREFRONT_ORIGIN}/`);
    if (resolved.protocol === 'http:') resolved.protocol = 'https:';
    if (
      resolved.protocol !== 'https:' ||
      resolved.username ||
      resolved.password
    ) {
      return DEFAULT_SOCIAL_IMAGE;
    }
    return resolved.href;
  } catch {
    return DEFAULT_SOCIAL_IMAGE;
  }
}

/** Canonicals identify this storefront, even when a caller supplies an old host. */
export function resolvePageUrl(path?: string): string {
  try {
    const resolved = new URL(path || '/', `${STOREFRONT_ORIGIN}/`);
    return `${STOREFRONT_ORIGIN}${resolved.pathname}${resolved.search}`;
  } catch {
    return `${STOREFRONT_ORIGIN}/`;
  }
}
