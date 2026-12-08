/**
 * Order access rule: an order id alone never grants access. Only the buyer,
 * the signed guest session that placed it, or a signed link for that order.
 */
import { assertEquals } from 'jsr:@std/assert@1';

Deno.env.set('INVOICE_SIGNING_SECRET', 'unit-test-secret');
const { callerOwnsOrder, linkTokenMatchesOrder } = await import(
  './order-access.ts'
);
const { signOrderLinkToken, signOrderToken, signToken, verifyInvoiceToken } =
  await import('./invoice/token.ts');

const ORDER = '11111111-1111-1111-1111-111111111111';
const OTHER = '22222222-2222-2222-2222-222222222222';
const anon = { isService: false, userId: null, guestId: null };

Deno.test('anonymous caller with only an order id is refused', () => {
  assertEquals(
    callerOwnsOrder(anon, { user_id: 'u1', metadata: { guest_id: 'g1' } }),
    false
  );
});

Deno.test('signed-in buyer may access their own order only', () => {
  const caller = { ...anon, userId: 'u1' };
  assertEquals(callerOwnsOrder(caller, { user_id: 'u1', metadata: {} }), true);
  assertEquals(callerOwnsOrder(caller, { user_id: 'u2', metadata: {} }), false);
});

Deno.test(
  'verified guest may access only the order their session placed',
  () => {
    const caller = { ...anon, guestId: 'g1' };
    assertEquals(
      callerOwnsOrder(caller, { user_id: null, metadata: { guest_id: 'g1' } }),
      true
    );
    assertEquals(
      callerOwnsOrder(caller, { user_id: null, metadata: { guest_id: 'g2' } }),
      false
    );
    assertEquals(
      callerOwnsOrder(caller, { user_id: null, metadata: {} }),
      false
    );
  }
);

Deno.test('signed link opens exactly its own order', async () => {
  const token = await signOrderLinkToken(ORDER);
  assertEquals(await linkTokenMatchesOrder(token, ORDER), true);
  assertEquals(await linkTokenMatchesOrder(token, OTHER), false);
  assertEquals(await linkTokenMatchesOrder(token + 'x', ORDER), false);
  assertEquals(await linkTokenMatchesOrder('', ORDER), false);
  assertEquals(await linkTokenMatchesOrder(undefined, ORDER), false);
});

Deno.test(
  'a 15-minute order token cannot be renewed into a new one',
  async () => {
    const token = await signOrderToken(ORDER);
    assertEquals(await linkTokenMatchesOrder(token, ORDER), false);
  }
);

Deno.test('an order-confirmation token never opens an invoice', async () => {
  const orderToken = await signOrderToken(ORDER);
  let refused = false;
  try {
    await verifyInvoiceToken(orderToken);
  } catch {
    refused = true;
  }
  assertEquals(refused, true);
  const invoice = await verifyInvoiceToken(await signToken(ORDER));
  assertEquals(invoice.order_id, ORDER);
  assertEquals(invoice.gid, undefined);
});

Deno.test(
  'an invoice token issued to a guest remembers that guest session',
  async () => {
    const payload = await verifyInvoiceToken(
      await signToken(ORDER, { guestId: 'g1' })
    );
    assertEquals(payload.gid, 'g1');
  }
);
