/**
 * Recipient rule for order emails triggered by an admin from the back office:
 * the email may only go to the customer recorded on that order, or to the
 * admin's own address (test sends). Internal (service-role) callers are not
 * subject to this rule — they pass addresses read from the database.
 */
// deno-lint-ignore no-explicit-any
type ServiceClient = any;

const norm = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().toLowerCase() : null;

export async function isAllowedAdminRecipient(
  service: ServiceClient,
  args: { orderId: unknown; recipient: unknown; callerEmail: string | null }
): Promise<boolean> {
  const recipient = norm(args.recipient);
  if (!recipient) return false;
  if (norm(args.callerEmail) === recipient) return true;

  const orderId = typeof args.orderId === 'string' ? args.orderId : '';
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      orderId
    )
  ) {
    return false;
  }

  const { data: order } = await service
    .from('orders')
    .select('user_id, metadata, shipping_address, billing_address')
    .eq('id', orderId)
    .maybeSingle();
  if (!order) return false;

  const known = new Set<string>();
  const add = (v: unknown) => {
    const n = norm(v);
    if (n) known.add(n);
  };
  add(order.metadata?.customer_email);
  add(order.shipping_address?.email);
  add(order.billing_address?.email);
  if (order.user_id) {
    try {
      const { data } = await service.auth.admin.getUserById(order.user_id);
      add(data?.user?.email);
    } catch {
      // ignore: other sources may still match
    }
  }
  return known.has(recipient);
}

export const RECIPIENT_NOT_ALLOWED_MESSAGE =
  "Recipient must be this order's customer email or your own address";
