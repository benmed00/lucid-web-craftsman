/**
 * Pure request handler for `track-order` (public order tracking page).
 *
 * POST /functions/v1/track-order
 *   - { reference, email }  anyone holding the order reference AND the
 *                           e-mail used at checkout (guest orders included)
 *   - { order_id }          the signed-in buyer, the guest session that
 *                           placed the order, or an admin
 *
 * Returns only customer-safe lifecycle fields: never addresses, notes,
 * audit comments or who changed a status. An unknown reference and a wrong
 * e-mail both answer `{ found: false }` so the endpoint cannot be used to
 * enumerate orders.
 */
import { z } from 'zod';
import type { RateLimitStore } from '../_shared/rate-limit/rate-limit.ts';
import { authoritativeTotalMinor } from '../_shared/order-money.ts';

const FN_NAME = 'track-order' as const;
const WINDOW_MS = 60_000;
const MAX_PER_IP = 15;
const MAX_PER_EMAIL = 10;
const MAX_CANDIDATES = 200;

export const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-guest-id, x-guest-signature',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const ORDER_COLUMNS =
  'id, user_id, metadata, status, order_status, payment_method, amount, total_amount, currency, carrier, tracking_number, tracking_url, estimated_delivery, actual_delivery, created_at, shipping_address';

/** Internal statuses the customer may see in the journey (mapping table: show_to_customer). */
const HIDDEN_HISTORY_STATUSES = new Set(['archived']);

const bodySchema = z.union([
  z.object({
    reference: z.string().trim().min(6).max(48),
    email: z.string().trim().toLowerCase().email().max(254),
  }),
  z.object({ order_id: z.string().uuid() }),
]);

export interface OrderRow {
  id: string;
  user_id: string | null;
  metadata: unknown;
  status: string | null;
  order_status: string | null;
  payment_method: string | null;
  amount: number | null;
  total_amount: number | null;
  currency: string | null;
  carrier: string | null;
  tracking_number: string | null;
  tracking_url: string | null;
  estimated_delivery: string | null;
  actual_delivery: string | null;
  created_at: string;
  shipping_address: unknown;
}

// deno-lint-ignore no-explicit-any
type ServiceClient = any;

export interface HandlerDeps {
  admin: ServiceClient;
  rateLimitStore: RateLimitStore;
  /** True when the caller of `req` may read `order` (owner, guest session or admin). */
  authorize: (req: Request, order: OrderRow) => Promise<boolean>;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** Hex characters of a typed reference: "#006fb793", "CMD-…", or a full order id. */
export function normalizeReference(input: string): string | null {
  const hex = input
    .trim()
    .replace(/^#/, '')
    .replace(/^cmd-/i, '')
    .replace(/-/g, '')
    .toLowerCase();
  if (!/^[0-9a-f]+$/.test(hex)) return null;
  return hex.length === 8 || hex.length === 32 ? hex : null;
}

/**
 * Customers see the last 8 characters (confirmation page, e-mail, invoice);
 * the admin list and older views show the first 8. Accept both.
 */
export function referenceMatchesOrder(hex: string, orderId: string): boolean {
  const id = orderId.replace(/-/g, '').toLowerCase();
  if (hex.length === 32) return id === hex;
  return id.endsWith(hex) || id.startsWith(hex);
}

export function customerReference(orderId: string): string {
  return orderId.slice(-8).toUpperCase();
}

const escapeLike = (value: string): string =>
  value.replace(/[\\%_]/g, (c) => `\\${c}`);

function clientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for') ?? '';
  return forwarded.split(',')[0]?.trim() || 'unknown';
}

function safeTrackingUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

async function buildTracking(admin: ServiceClient, order: OrderRow) {
  const [historyRes, itemsRes] = await Promise.all([
    admin
      .from('order_status_history')
      .select('new_status, created_at')
      .eq('order_id', order.id)
      .order('created_at', { ascending: true }),
    admin
      .from('order_items')
      .select('quantity, product_snapshot')
      .eq('order_id', order.id),
  ]);

  const history = (
    (historyRes.data ?? []) as Array<{
      new_status: string | null;
      created_at: string;
    }>
  )
    .filter((h) => h.new_status && !HIDDEN_HISTORY_STATUSES.has(h.new_status))
    .map((h) => ({ status: h.new_status as string, at: h.created_at }));

  const items = (
    (itemsRes.data ?? []) as Array<{
      quantity: number | null;
      product_snapshot: unknown;
    }>
  ).map((item) => {
    const snapshot =
      item.product_snapshot && typeof item.product_snapshot === 'object'
        ? (item.product_snapshot as Record<string, unknown>)
        : {};
    return {
      name: typeof snapshot.name === 'string' ? snapshot.name : '',
      quantity: Number(item.quantity ?? 1),
    };
  });

  return {
    reference: customerReference(order.id),
    created_at: order.created_at,
    status: order.status,
    order_status: order.order_status,
    payment_method:
      (order.payment_method ?? '').toLowerCase() === 'cod' ? 'cod' : 'online',
    total_minor: authoritativeTotalMinor(order),
    currency: (order.currency ?? 'eur').toLowerCase(),
    items,
    tracking: order.tracking_number
      ? {
          carrier: order.carrier,
          tracking_number: order.tracking_number,
          tracking_url: safeTrackingUrl(order.tracking_url),
        }
      : null,
    estimated_delivery: order.estimated_delivery,
    delivered_at: order.actual_delivery,
    history,
  };
}

export async function handleRequest(
  req: Request,
  deps: HandlerDeps
): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return json(
      { error: 'Invalid request', fields: parsed.error.flatten().fieldErrors },
      400
    );
  }

  try {
    const ipLimit = await deps.rateLimitStore.consume(
      `track:ip:${clientIp(req)}`,
      { maxAttempts: MAX_PER_IP, windowMs: WINDOW_MS }
    );
    if (!ipLimit.allowed) return json({ error: 'Too many requests' }, 429);

    let order: OrderRow | null = null;

    if ('order_id' in parsed.data) {
      const { data, error } = await deps.admin
        .from('orders')
        .select(ORDER_COLUMNS)
        .eq('id', parsed.data.order_id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      const candidate = (data as OrderRow | null) ?? null;
      if (candidate && (await deps.authorize(req, candidate))) {
        order = candidate;
      }
    } else {
      const { reference, email } = parsed.data;
      const hex = normalizeReference(reference);
      if (!hex) {
        return json(
          { error: 'Invalid request', fields: { reference: ['invalid'] } },
          400
        );
      }
      const emailLimit = await deps.rateLimitStore.consume(
        `track:email:${email}`,
        { maxAttempts: MAX_PER_EMAIL, windowMs: WINDOW_MS }
      );
      if (!emailLimit.allowed) return json({ error: 'Too many requests' }, 429);

      const { data, error } = await deps.admin
        .from('orders')
        .select(ORDER_COLUMNS)
        .ilike('shipping_address->>email', escapeLike(email))
        .order('created_at', { ascending: false })
        .limit(MAX_CANDIDATES);
      if (error) throw new Error(error.message);
      order =
        ((data ?? []) as OrderRow[]).find((row) =>
          referenceMatchesOrder(hex, row.id)
        ) ?? null;
    }

    if (!order) return json({ found: false });
    return json({ found: true, order: await buildTracking(deps.admin, order) });
  } catch (err) {
    console.error(
      JSON.stringify({
        fn: FN_NAME,
        step: 'lookup',
        reason: err instanceof Error ? err.message : String(err),
      })
    );
    return json({ error: 'Lookup failed' }, 500);
  }
}
