import { assertEquals } from '@std/assert';
import {
  COD_ORDER_CONFIRMATION_UPDATE,
  orderItemsForCodConfirmationEmail,
} from './cod.ts';
import type { OrderItemInsert } from '../types.ts';

Deno.test('COD confirmation validates fulfilment without marking the order paid', () => {
  assertEquals(COD_ORDER_CONFIRMATION_UPDATE, {
    status: 'confirmed',
    order_status: 'validated',
    payment_method: 'cod',
  });
});

Deno.test('COD confirmation email converts database EUR prices to cents', () => {
  const items: OrderItemInsert[] = [
    {
      order_id: 'order-1',
      product_id: 4,
      quantity: 1,
      unit_price: 35,
      total_price: 35,
      product_snapshot: {
        name: 'Cabas en Fibres Naturelles',
        description: 'Cabas en fibres naturelles',
        images: [],
        price: 35,
      },
    },
  ];

  assertEquals(orderItemsForCodConfirmationEmail(items), [
    { product_id: 4, quantity: 1, unit_price: 3500 },
  ]);
});
