import { describe, expect, it } from 'vitest';
import { customerOrderPresentation } from './customerOrderStatus';

describe('customer order waiting reasons', () => {
  it.each([
    ['payment_pending', 'payment_pending'],
    ['validation_in_progress', 'validation_in_progress'],
    ['preparing', 'preparing'],
    ['shipped', 'shipped'],
    ['in_transit', 'in_transit'],
    ['delivery_failed', 'delivery_failed'],
  ])(
    'explains %s from the lifecycle rather than a generic legacy pending state',
    (order_status, reason) => {
      expect(
        customerOrderPresentation({ status: 'pending', order_status }).reason
      ).toBe(reason);
    }
  );
  it('does not claim COD is awaiting an online payment', () => {
    expect(
      customerOrderPresentation({
        order_status: 'payment_pending',
        payment_method: 'cod',
      })
    ).toMatchObject({
      reason: 'codPending',
      paymentDueOnDelivery: true,
      canViewConfirmation: false,
    });
  });
  it('keeps COD amount due to the driver after validation', () => {
    expect(
      customerOrderPresentation({
        order_status: 'validated',
        payment_method: 'cod',
      })
    ).toMatchObject({
      reason: 'validated',
      paymentDueOnDelivery: true,
      canViewConfirmation: true,
    });
  });
  it.each([
    'created',
    'pending',
    'payment_pending',
    'payment_failed',
    'validation_in_progress',
    'preparing',
    'in_transit',
    'cancelled',
    'refunded',
    'delivery_failed',
  ])('does not offer an inaccessible confirmation for %s', (status) => {
    expect(
      customerOrderPresentation({ status, order_status: status })
        .canViewConfirmation
    ).toBe(false);
  });
  it.each([
    'paid',
    'processing',
    'completed',
    'shipped',
    'delivered',
    'validated',
    'confirmed',
  ])('offers an authorized confirmation for %s', (status) => {
    expect(customerOrderPresentation({ status }).canViewConfirmation).toBe(
      true
    );
  });
  it('does not fabricate a payment reason for an unknown status', () => {
    expect(customerOrderPresentation({ status: 'unexpected' })).toMatchObject({
      reason: 'unknown',
      canViewConfirmation: false,
    });
  });
  it('does not fabricate a payment reason when the status is absent', () => {
    expect(customerOrderPresentation({})).toMatchObject({
      reason: 'unknown',
      canViewConfirmation: false,
    });
  });
});
