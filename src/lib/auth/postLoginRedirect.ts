/**
 * Where to send a customer after sign-in. Only same-site paths are accepted,
 * so a crafted link can never bounce a shopper to another website.
 */
export function getPostLoginRedirect(search: string, fallback = '/'): string {
  const target = new URLSearchParams(search).get('redirect');
  if (!target) return fallback;
  if (!target.startsWith('/') || target.startsWith('//')) return fallback;
  if (target.includes('\\') || target.includes('://')) return fallback;
  if (target === '/auth' || target.startsWith('/auth?')) return fallback;
  return target;
}
