import { assertEquals } from 'jsr:@std/assert@1';

import { trustedClientIp } from './client-ip.ts';

const req = (headers: Record<string, string>) =>
  new Request('https://example.test', { headers });

Deno.test('the platform-set address wins over caller-supplied headers', () => {
  assertEquals(
    trustedClientIp(
      req({
        'cf-connecting-ip': '198.51.100.7',
        'x-forwarded-for': '203.0.113.77',
        'x-real-ip': '203.0.113.99',
      })
    ),
    '198.51.100.7'
  );
});

Deno.test('x-real-ip alone is never trusted', () => {
  assertEquals(
    trustedClientIp(req({ 'x-real-ip': '203.0.113.99' })),
    'unknown'
  );
});

Deno.test('malformed values are ignored', () => {
  assertEquals(
    trustedClientIp(req({ 'cf-connecting-ip': '<script>' })),
    'unknown'
  );
});
