/**
 * Caller address for rate limiting.
 * `cf-connecting-ip` is set by the platform edge and cannot be chosen by the
 * caller (a request that tries is rejected). `x-forwarded-for` is only a
 * fallback, and `x-real-ip` is never read. Why: a caller-chosen address would
 * let someone use up another visitor's rate limit.
 */
const IP_SHAPE = /^[0-9a-fA-F:.]{3,45}$/;

export function trustedClientIp(req: Request): string {
  const edge = req.headers.get('cf-connecting-ip')?.trim();
  if (edge && IP_SHAPE.test(edge)) return edge;
  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded && IP_SHAPE.test(forwarded)) return forwarded;
  return 'unknown';
}
