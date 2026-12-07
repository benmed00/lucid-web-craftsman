import { fallbackTotalMinorFromOrder } from './pricingSnapshot';

export interface OrderAmountTotalsInput {
  total_amount?: number | null;
  amount?: number | null;
  subtotal_amount?: number | null;
  discount_amount?: number | null;
  shipping_amount?: number | null;
}

/** Resolve non-Stripe-snapshot totals. Order columns use cents; item rows use EUR. */
export function resolveOrderAmountTotals(
  order: OrderAmountTotalsInput,
  itemsTotalEuros: number
): { total: number; subtotal: number; shipping: number; discount: number } {
  const totalMinor = fallbackTotalMinorFromOrder(order);
  const subtotalMinor =
    typeof order.subtotal_amount === 'number'
      ? order.subtotal_amount
      : Math.round(itemsTotalEuros * 100);
  const shippingMinor =
    typeof order.shipping_amount === 'number'
      ? order.shipping_amount
      : Math.max(0, totalMinor - subtotalMinor);
  const discountMinor =
    typeof order.discount_amount === 'number'
      ? order.discount_amount
      : Math.max(0, subtotalMinor + shippingMinor - totalMinor);

  return {
    total: totalMinor / 100,
    subtotal: subtotalMinor / 100,
    shipping: shippingMinor / 100,
    discount: discountMinor / 100,
  };
}
