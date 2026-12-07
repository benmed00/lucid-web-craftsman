import type { ConfirmationEmailOrderItem } from '../../_shared/confirm-order.ts';
import type { OrderItemInsert } from '../types.ts';

/**
 * COD is validated for fulfilment, not marked paid: payment is collected on delivery.
 * `status` remains the legacy lifecycle field; `order_status` uses the OMS enum.
 */
export const COD_ORDER_CONFIRMATION_UPDATE = {
  status: 'confirmed',
  order_status: 'validated',
  payment_method: 'cod',
} as const;

/** Checkout order items store EUR, while the shared email helper expects cents. */
export function orderItemsForCodConfirmationEmail(
  items: OrderItemInsert[]
): ConfirmationEmailOrderItem[] {
  return items.map((item) => ({
    product_id: item.product_id,
    quantity: item.quantity,
    unit_price: Math.round(item.unit_price * 100),
  }));
}
