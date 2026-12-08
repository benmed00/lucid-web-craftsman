/** Customer-safe explanations use lifecycle fields, never internal audit notes. */
export interface CustomerOrderState {
  status?: string | null;
  order_status?: string | null;
  payment_method?: string | null;
}

const knownStatuses = new Set([
  'created',
  'pending',
  'payment_pending',
  'payment_failed',
  'paid',
  'validation_in_progress',
  'validated',
  'confirmed',
  'preparing',
  'processing',
  'completed',
  'shipped',
  'in_transit',
  'delivered',
  'delivery_failed',
  'partially_delivered',
  'return_requested',
  'returned',
  'refunded',
  'partially_refunded',
  'cancelled',
  'archived',
]);

// Keep eligibility aligned with sign-order-token/status.ts; authorization stays server-side.
const confirmationStatuses = new Set([
  'paid',
  'processing',
  'completed',
  'shipped',
  'delivered',
  'validated',
  'confirmed',
]);

export function customerOrderStatus(order: CustomerOrderState): string {
  const status = (order.order_status || order.status || '').toLowerCase();
  return knownStatuses.has(status) ? status : 'unknown';
}

export function customerOrderPresentation(order: CustomerOrderState) {
  const status = customerOrderStatus(order);
  const isCod = order.payment_method?.toLowerCase() === 'cod';
  const reason =
    isCod && ['pending', 'payment_pending'].includes(status)
      ? 'codPending'
      : status;
  const canViewConfirmation =
    [order.status, order.order_status].some((value) =>
      confirmationStatuses.has((value || '').toLowerCase())
    ) &&
    !['cancelled', 'refunded', 'payment_failed', 'archived'].includes(status);
  return {
    status,
    reason,
    canViewConfirmation,
    paymentDueOnDelivery:
      isCod &&
      ![
        'paid',
        'completed',
        'delivered',
        'cancelled',
        'refunded',
        'returned',
        'archived',
      ].includes(status),
  };
}
