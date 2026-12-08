/**
 * Who may read or act on one order from a browser-callable function.
 *
 * An order belongs to its signed-in buyer (`orders.user_id`), to the guest
 * whose server-signed session created it (`orders.metadata.guest_id`), or to
 * whoever holds a signed link for it (payment return URL / confirmation
 * e-mail). Admins and the store's own automation may access any order.
 * An order id alone is never enough.
 */
import { getVerifiedGuestId } from './guest-auth.ts';
import { verifyTokenPayload } from './invoice/token.ts';

// deno-lint-ignore no-explicit-any
type ServiceClient = any;

export interface OrderCaller {
  isService: boolean;
  userId: string | null;
  guestId: string | null;
}

export interface OwnedOrderFields {
  id?: string | null;
  user_id?: string | null;
  metadata?: unknown;
}

export async function resolveOrderCaller(
  req: Request,
  service: ServiceClient
): Promise<OrderCaller> {
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';
  const bearer = authHeader.startsWith('Bearer ')
    ? authHeader.slice('Bearer '.length).trim()
    : '';
  const isService = !!bearer && !!serviceKey && bearer === serviceKey;

  let userId: string | null = null;
  if (bearer && !isService) {
    try {
      const { data } = await service.auth.getUser(bearer);
      userId = data?.user?.id ?? null;
    } catch {
      userId = null;
    }
  }
  const guestId = await getVerifiedGuestId(req, service);
  return { isService, userId, guestId };
}

/** Buyer, matching signed guest session, or the store's automation. */
export function callerOwnsOrder(
  caller: OrderCaller,
  order: OwnedOrderFields
): boolean {
  if (caller.isService) return true;
  if (caller.userId && order.user_id && caller.userId === order.user_id) {
    return true;
  }
  const meta =
    order.metadata && typeof order.metadata === 'object'
      ? (order.metadata as Record<string, unknown>)
      : {};
  const orderGuestId = typeof meta.guest_id === 'string' ? meta.guest_id : '';
  return !!(caller.guestId && orderGuestId && caller.guestId === orderGuestId);
}

/**
 * True when `token` is a valid, unexpired signed link for exactly this order.
 * A 15-minute `order_access` token is not a link: it cannot be traded for a
 * fresh one, so access ends when the proof that earned it (account, guest
 * session, admin role) ends.
 */
export async function linkTokenMatchesOrder(
  token: unknown,
  orderId: string
): Promise<boolean> {
  if (typeof token !== 'string' || !token || token.length > 600) return false;
  try {
    const payload = await verifyTokenPayload(token);
    return payload.type !== 'order_access' && payload.order_id === orderId;
  } catch {
    return false;
  }
}

/** Owner, signed link holder, or an active admin. */
export async function callerCanAccessOrder(
  caller: OrderCaller,
  order: OwnedOrderFields & { id: string },
  service: ServiceClient,
  linkToken?: unknown
): Promise<boolean> {
  if (callerOwnsOrder(caller, order)) return true;
  if (await linkTokenMatchesOrder(linkToken, order.id)) return true;
  if (!caller.userId) return false;
  try {
    const { data, error } = await service.rpc('is_user_admin', {
      _user_id: caller.userId,
    });
    return !error && data === true;
  } catch {
    return false;
  }
}
