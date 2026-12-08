/**
 * Admin order workflow helpers: the single next step offered as a quick
 * button, the status groups used to follow orders, and the customer shown
 * for an order. Targets must stay inside order_state_transitions.
 */
import type { OrderStatus } from '@/types/order.types';

export interface OrderQuickAction {
  target: OrderStatus;
  label: string;
  /** True when the customer is emailed about the new status. */
  notifiesCustomer: boolean;
}

const QUICK_ACTIONS: Partial<Record<OrderStatus, OrderQuickAction>> = {
  paid: { target: 'validated', label: 'Valider', notifiesCustomer: false },
  validation_in_progress: {
    target: 'validated',
    label: 'Valider',
    notifiesCustomer: false,
  },
  validated: {
    target: 'preparing',
    label: 'Préparer',
    notifiesCustomer: false,
  },
  preparing: { target: 'shipped', label: 'Expédier', notifiesCustomer: true },
  shipped: { target: 'delivered', label: 'Livrer', notifiesCustomer: true },
  in_transit: { target: 'delivered', label: 'Livrer', notifiesCustomer: true },
};

export function getOrderQuickAction(
  status: string | null | undefined
): OrderQuickAction | null {
  if (!status) return null;
  return QUICK_ACTIONS[status as OrderStatus] ?? null;
}

export interface OrderStatusGroup {
  id: string;
  label: string;
  statuses: OrderStatus[];
}

export const ORDER_STATUS_GROUPS: OrderStatusGroup[] = [
  {
    id: 'to_validate',
    label: 'À valider',
    statuses: ['paid', 'validation_in_progress'],
  },
  { id: 'to_prepare', label: 'À préparer', statuses: ['validated'] },
  { id: 'preparing', label: 'À expédier', statuses: ['preparing'] },
  { id: 'shipped', label: 'En livraison', statuses: ['shipped', 'in_transit'] },
  { id: 'delivered', label: 'Livrées', statuses: ['delivered'] },
];

export function countOrdersByGroup(
  rows: Array<{ order_status: string | null }>
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const group of ORDER_STATUS_GROUPS) {
    counts[group.id] = rows.filter((row) =>
      (group.statuses as string[]).includes(row.order_status ?? '')
    ).length;
  }
  return counts;
}

export function findActiveGroupId(
  statuses: OrderStatus[] | undefined
): string | null {
  if (!statuses?.length) return null;
  const group = ORDER_STATUS_GROUPS.find(
    (g) =>
      g.statuses.length === statuses.length &&
      g.statuses.every((s) => statuses.includes(s))
  );
  return group?.id ?? null;
}

export interface OrderCustomerSummary {
  /** True when the order belongs to a customer account. */
  linked: boolean;
  name: string;
  email: string | null;
}

interface AddressLike {
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
}

export interface CustomerDirectoryEntry {
  id: string;
  full_name: string | null;
  email: string | null;
}

export function getOrderCustomerSummary(
  order: { user_id: string | null; shipping_address?: unknown },
  directory: Map<string, CustomerDirectoryEntry>
): OrderCustomerSummary {
  const address =
    order.shipping_address && typeof order.shipping_address === 'object'
      ? (order.shipping_address as AddressLike)
      : {};
  const addressName = [address.first_name, address.last_name]
    .filter(Boolean)
    .join(' ')
    .trim();
  const addressEmail = address.email?.trim() || null;

  if (order.user_id) {
    const entry = directory.get(order.user_id);
    return {
      linked: true,
      name: entry?.full_name?.trim() || addressName || 'Client',
      email: entry?.email || addressEmail,
    };
  }
  return { linked: false, name: addressName || 'Invité', email: addressEmail };
}

/** Account whose email matches the order's contact email, if any. */
export function suggestCustomerForOrder(
  orderEmail: string | null,
  customers: CustomerDirectoryEntry[]
): CustomerDirectoryEntry | null {
  const wanted = orderEmail?.trim().toLowerCase();
  if (!wanted) return null;
  return (
    customers.find((c) => c.email?.trim().toLowerCase() === wanted) ?? null
  );
}
