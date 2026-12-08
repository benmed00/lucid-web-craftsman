import { assertEquals } from 'jsr:@std/assert@1';

import { safeCarrierTrackingUrl } from './tracking-url.ts';

Deno.test('a carrier tracking page is kept', () => {
  assertEquals(
    safeCarrierTrackingUrl(
      'https://www.laposte.fr/outils/suivre-vos-envois?code=1Z999'
    ),
    'https://www.laposte.fr/outils/suivre-vos-envois?code=1Z999'
  );
  assertEquals(
    safeCarrierTrackingUrl('https://colissimo.fr/suivi/ABC') !== null,
    true
  );
});

Deno.test('links to any other site are refused', () => {
  assertEquals(safeCarrierTrackingUrl('https://evil.example/login'), null);
  assertEquals(
    safeCarrierTrackingUrl('https://laposte.fr.evil.example/'),
    null
  );
  assertEquals(safeCarrierTrackingUrl('https://evillaposte.fr/'), null);
  assertEquals(safeCarrierTrackingUrl('https://user:pw@laposte.fr/'), null);
});

Deno.test('non-https and malformed links are refused', () => {
  assertEquals(safeCarrierTrackingUrl('http://www.laposte.fr/suivi'), null);
  assertEquals(safeCarrierTrackingUrl('javascript:alert(1)'), null);
  assertEquals(safeCarrierTrackingUrl('not a url'), null);
  assertEquals(safeCarrierTrackingUrl(undefined), null);
});
