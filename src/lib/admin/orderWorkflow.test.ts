import { describe, expect, it } from 'vitest';
import {
  countOrdersByGroup,
  findActiveGroupId,
  getOrderCustomerSummary,
  getOrderQuickAction,
  suggestCustomerForOrder,
} from './orderWorkflow';

describe('getOrderQuickAction', () => {
  it('offers Valider for a paid order', () => {
    expect(getOrderQuickAction('paid')).toMatchObject({
      target: 'validated',
      label: 'Valider',
    });
  });

  it('offers Préparer for a validated order', () => {
    expect(getOrderQuickAction('validated')).toMatchObject({
      target: 'preparing',
      label: 'Préparer',
    });
  });

  it('ships a prepared order before it can be delivered', () => {
    expect(getOrderQuickAction('preparing')).toMatchObject({
      target: 'shipped',
      notifiesCustomer: true,
    });
  });

  it('offers Livrer for shipped and in-transit orders', () => {
    expect(getOrderQuickAction('shipped')?.target).toBe('delivered');
    expect(getOrderQuickAction('in_transit')?.label).toBe('Livrer');
  });

  it('offers nothing for unpaid, finished or cancelled orders', () => {
    for (const status of [
      'created',
      'payment_pending',
      'delivered',
      'cancelled',
      null,
    ]) {
      expect(getOrderQuickAction(status)).toBeNull();
    }
  });
});

describe('status groups', () => {
  it('counts orders per follow-up group', () => {
    const counts = countOrdersByGroup([
      { order_status: 'paid' },
      { order_status: 'validation_in_progress' },
      { order_status: 'validated' },
      { order_status: 'in_transit' },
      { order_status: 'cancelled' },
    ]);
    expect(counts).toEqual({
      to_validate: 2,
      to_prepare: 1,
      preparing: 0,
      shipped: 1,
      delivered: 0,
    });
  });

  it('recognises the active group from the status filter', () => {
    expect(findActiveGroupId(['in_transit', 'shipped'])).toBe('shipped');
    expect(findActiveGroupId(['cancelled'])).toBeNull();
    expect(findActiveGroupId(undefined)).toBeNull();
  });
});

describe('order customer', () => {
  const directory = new Map([
    ['u1', { id: 'u1', full_name: 'Pauline Martin', email: 'p@example.com' }],
  ]);

  it('shows the account for a linked order', () => {
    expect(
      getOrderCustomerSummary(
        { user_id: 'u1', shipping_address: null },
        directory
      )
    ).toEqual({ linked: true, name: 'Pauline Martin', email: 'p@example.com' });
  });

  it('shows the delivery contact for a guest order', () => {
    expect(
      getOrderCustomerSummary(
        {
          user_id: null,
          shipping_address: {
            first_name: 'Thomas',
            last_name: 'Roy',
            email: 't@example.com',
          },
        },
        directory
      )
    ).toEqual({ linked: false, name: 'Thomas Roy', email: 't@example.com' });
  });

  it('suggests the account with the same email, ignoring case', () => {
    const customers = [...directory.values()];
    expect(suggestCustomerForOrder(' P@Example.com ', customers)?.id).toBe(
      'u1'
    );
    expect(suggestCustomerForOrder('other@example.com', customers)).toBeNull();
    expect(suggestCustomerForOrder(null, customers)).toBeNull();
  });
});
