import { assertEquals } from '@std/assert';
import {
  buildCodOrderConfirmationUpdate,
  orderItemsForCodConfirmationEmail,
} from './cod.ts';
import type { OrderItemInsert } from '../types.ts';

Deno.test(
  'COD confirmation validates fulfilment without marking the order paid',
  () => {
    assertEquals(
      buildCodOrderConfirmationUpdate({
        subtotalCents: 3500,
        discountAmountCents: 350,
        totalAmountCents: 3150,
      }),
      {
        status: 'confirmed',
        order_status: 'validated',
        payment_method: 'cod',
        subtotal_amount: 3500,
        discount_amount: 350,
        shipping_amount: 0,
        total_amount: 3150,
      }
    );
  }
);

Deno.test(
  'COD confirmation email converts database EUR prices to cents',
  () => {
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
  }
);
