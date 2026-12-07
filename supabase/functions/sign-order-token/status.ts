const ORDER_CONFIRMATION_ACCESS_STATUSES = new Set([
  'paid',
  'processing',
  'completed',
  'shipped',
  'delivered',
  'validated',
  'confirmed',
]);

/** COD orders are validated before payment; ownership is checked separately. */
export function canIssueOrderConfirmationToken(
  status: string | null | undefined,
  orderStatus: string | null | undefined
): boolean {
  return (
    ORDER_CONFIRMATION_ACCESS_STATUSES.has((status || '').toLowerCase()) ||
    ORDER_CONFIRMATION_ACCESS_STATUSES.has((orderStatus || '').toLowerCase())
  );
}
