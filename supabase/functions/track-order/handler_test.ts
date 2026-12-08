import { assertEquals } from '@std/assert';
import {
  handleRequest,
  normalizeReference,
  referenceMatchesOrder,
  type HandlerDeps,
  type OrderRow,
} from './handler.ts';

const ORDER_ID = '42b96dcd-d43d-4bbb-a547-e0bd006fb793';

const order: OrderRow = {
  id: ORDER_ID,
  user_id: null,
  metadata: {},
  status: 'validated',
  order_status: 'validated',
  payment_method: 'cod',
  amount: 3150,
  total_amount: 3150,
  currency: 'eur',
  carrier: null,
  tracking_number: null,
  tracking_url: null,
  estimated_delivery: null,
  actual_delivery: null,
  created_at: '2026-12-07T23:23:57Z',
  shipping_address: {
    email: 'Client@Example.com',
    first_name: 'Private',
    address_line1: 'Secret street',
  },
};

function fakeAdmin(rows: OrderRow[]) {
  return {
    from(table: string) {
      const filters: Record<string, string> = {};
      const builder = {
        select: () => builder,
        eq: (col: string, value: string) => {
          filters[col] = value;
          return builder;
        },
        ilike: (_col: string, value: string) => {
          filters.email = value;
          return builder;
        },
        order: () => builder,
        limit: () => builder,
        maybeSingle: () =>
          Promise.resolve({
            data: rows.find((r) => r.id === filters.id) ?? null,
            error: null,
          }),
        then: (resolve: (v: unknown) => void) => {
          if (table === 'orders') {
            const data = rows.filter(
              (r) =>
                (
                  r.shipping_address as { email: string }
                ).email.toLowerCase() === filters.email
            );
            return resolve({ data, error: null });
          }
          if (table === 'order_status_history') {
            return resolve({
              data: [
                { new_status: 'validated', created_at: '2026-12-07T23:30:16Z' },
                { new_status: 'archived', created_at: '2026-12-09T00:00:00Z' },
              ],
              error: null,
            });
          }
          return resolve({
            data: [{ quantity: 1, product_snapshot: { name: 'Cabas' } }],
            error: null,
          });
        },
      };
      return builder;
    },
  };
}

const deps = (authorized = false): HandlerDeps => ({
  admin: fakeAdmin([order]),
  rateLimitStore: {
    consume: () => Promise.resolve({ allowed: true, remaining: 1, resetMs: 0 }),
  },
  authorize: () => Promise.resolve(authorized),
});

const post = (body: unknown) =>
  new Request('http://localhost/track-order', {
    method: 'POST',
    body: JSON.stringify(body),
  });

Deno.test('reference accepts the customer and admin short forms', () => {
  assertEquals(normalizeReference('#006FB793'), '006fb793');
  assertEquals(normalizeReference('not-a-ref'), null);
  assertEquals(referenceMatchesOrder('006fb793', ORDER_ID), true);
  assertEquals(referenceMatchesOrder('42b96dcd', ORDER_ID), true);
  assertEquals(referenceMatchesOrder('aaaaaaaa', ORDER_ID), false);
});

Deno.test(
  'reference and checkout e-mail return the customer-safe journey',
  async () => {
    const res = await handleRequest(
      post({ reference: '006FB793', email: 'CLIENT@example.com' }),
      deps()
    );
    const body = await res.json();
    assertEquals(res.status, 200);
    assertEquals(body.found, true);
    assertEquals(body.order.reference, '006FB793');
    assertEquals(body.order.order_status, 'validated');
    assertEquals(body.order.payment_method, 'cod');
    assertEquals(body.order.total_minor, 3150);
    assertEquals(body.order.history, [
      { status: 'validated', at: '2026-12-07T23:30:16Z' },
    ]);
    const text = JSON.stringify(body);
    assertEquals(text.includes('Secret street'), false);
    assertEquals(text.includes(ORDER_ID), false);
  }
);

Deno.test(
  'a wrong e-mail is indistinguishable from an unknown order',
  async () => {
    const wrongEmail = await handleRequest(
      post({ reference: '006FB793', email: 'other@example.com' }),
      deps()
    );
    const unknown = await handleRequest(
      post({ reference: 'AAAAAAAA', email: 'client@example.com' }),
      deps()
    );
    assertEquals(await wrongEmail.json(), { found: false });
    assertEquals(await unknown.json(), { found: false });
  }
);

Deno.test('an order id alone is not enough', async () => {
  const denied = await handleRequest(post({ order_id: ORDER_ID }), deps(false));
  assertEquals(await denied.json(), { found: false });
  const allowed = await handleRequest(post({ order_id: ORDER_ID }), deps(true));
  assertEquals((await allowed.json()).found, true);
});

Deno.test('invalid input is rejected with 400', async () => {
  const res = await handleRequest(post({ reference: '006FB793' }), deps());
  assertEquals(res.status, 400);
});

Deno.test('rate limit answers 429', async () => {
  const res = await handleRequest(
    post({ reference: '006FB793', email: 'client@example.com' }),
    {
      ...deps(),
      rateLimitStore: {
        consume: () =>
          Promise.resolve({ allowed: false, remaining: 0, resetMs: 0 }),
      },
    }
  );
  assertEquals(res.status, 429);
});
