import { assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { createDescriptionHandler } from './handler.ts';
import {
  isProductDescriptionAdmin,
  productDescriptionSchema,
} from './schema.ts';

const product = { name: 'Panier tressé', category: 'Sacs', material: 'Doum' };
const request = (input: unknown = product) =>
  new Request('http://localhost', {
    method: 'POST',
    body: JSON.stringify(input),
  });

Deno.test('only admin and super_admin can generate descriptions', () => {
  assertEquals(isProductDescriptionAdmin('admin'), true);
  assertEquals(isProductDescriptionAdmin('super_admin'), true);
  for (const role of [
    'customer',
    'user',
    'moderator',
    null,
    undefined,
    { role: 'admin' },
  ]) {
    assertEquals(isProductDescriptionAdmin(role), false);
  }
});

for (const access of ['unauthorized', 'forbidden'] as const) {
  Deno.test(`${access} callers never invoke the model`, async () => {
    let calls = 0;
    const handler = createDescriptionHandler({
      authorize: () => Promise.resolve(access),
      async *generate() {
        calls++;
        yield 'Unexpected';
      },
    });
    const response = await handler(request());
    assertEquals(response.status, access === 'unauthorized' ? 401 : 403);
    assertEquals(calls, 0);
    assertEquals(response.headers.get('Access-Control-Allow-Origin'), '*');
  });
}

Deno.test(
  'missing material and arbitrary model inputs are rejected before inference',
  async () => {
    let calls = 0;
    const handler = createDescriptionHandler({
      authorize: () => Promise.resolve('admin'),
      async *generate() {
        calls++;
        yield 'Unexpected';
      },
    });
    for (const body of [
      { name: 'Panier', category: 'Sacs' },
      { ...product, model: 'other-model' },
    ]) {
      assertEquals((await handler(request(body))).status, 400);
    }
    assertEquals(calls, 0);
  }
);

Deno.test('schema trims product details and rejects oversized fields', () => {
  assertEquals(
    productDescriptionSchema.parse({ ...product, material: ' Doum ' }).material,
    'Doum'
  );
  assertEquals(
    productDescriptionSchema.safeParse({ ...product, facts: 'x'.repeat(2001) })
      .success,
    false
  );
});

Deno.test(
  'valid admin request streams text and completes without saving a product',
  async () => {
    let calls = 0;
    const handler = createDescriptionHandler({
      authorize: () => Promise.resolve('admin'),
      async *generate(details) {
        calls++;
        assertEquals(details.material, 'Doum');
        yield 'Tressé ';
        yield 'à la main.';
      },
    });
    const response = await handler(request());
    assertEquals(response.status, 200);
    assertEquals(response.headers.get('Content-Type'), 'text/event-stream');
    const stream = await response.text();
    assertStringIncludes(stream, 'Tressé ');
    assertStringIncludes(stream, 'à la main.');
    assertStringIncludes(stream, '"type":"done"');
    assertEquals(calls, 1);
  }
);

Deno.test(
  'failed generation retains partial text and never signals completion',
  async () => {
    const handler = createDescriptionHandler({
      authorize: () => Promise.resolve('admin'),
      async *generate() {
        yield 'Début';
        throw new Error('provider failure');
      },
    });
    const stream = await (await handler(request())).text();
    assertStringIncludes(stream, 'Début');
    assertStringIncludes(stream, '"type":"error"');
    assertEquals(stream.includes('"type":"done"'), false);
  }
);

Deno.test(
  'CORS preflight never invokes authentication or inference',
  async () => {
    let calls = 0;
    const handler = createDescriptionHandler({
      authorize() {
        calls++;
        return Promise.resolve('admin');
      },
      async *generate() {
        calls++;
        yield 'Unexpected';
      },
    });
    assertEquals(
      (await handler(new Request('http://localhost', { method: 'OPTIONS' })))
        .status,
      200
    );
    assertEquals(calls, 0);
  }
);
