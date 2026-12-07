import { describe, expect, it } from 'vitest';
import { resolveOrderAmountTotals } from './orderConfirmationTotals';

describe('resolveOrderAmountTotals', () => {
  it('shows the exact COD free-shipping discount totals', () => {
    expect(
      resolveOrderAmountTotals(
        {
          amount: 3150,
          subtotal_amount: 3500,
          discount_amount: 350,
          shipping_amount: 0,
        },
        35
      )
    ).toEqual({ total: 31.5, subtotal: 35, shipping: 0, discount: 3.5 });
  });

  it('derives standard shipping from EUR item rows without dividing them by 100', () => {
    expect(resolveOrderAmountTotals({ amount: 4195 }, 35)).toEqual({
      total: 41.95,
      subtotal: 35,
      shipping: 6.95,
      discount: 0,
    });
  });
});
