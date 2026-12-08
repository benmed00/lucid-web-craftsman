/**
 * sign-invoice-token — issues a 30-day HMAC token for invoice access.
 *
 * Caller must own the order (account or signed guest session), hold a signed
 * link for it, or be an active admin.
 * Used by: order-confirmation page (frontend) and email templates (server-side).
 */
import { createClient } from 'npm:@supabase/supabase-js@2';
import type { Database } from '../_shared/database.types.ts';
import { jsonToRecord } from '../_shared/json-helpers.ts';
import { signToken } from '../_shared/invoice/token.ts';
import {
  callerCanAccessOrder,
  resolveOrderCaller,
} from '../_shared/order-access.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-guest-id, x-guest-signature',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient<Database>(SUPABASE_URL, SERVICE_KEY);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS')
    return new Response(null, { headers: corsHeaders });

  try {
    const { order_id, access_token } = await req.json();
    if (!order_id || typeof order_id !== 'string') {
      return json({ error: 'Missing order_id' }, 400);
    }

    const { data: order } = await admin
      .from('orders')
      .select('id, user_id, metadata')
      .eq('id', order_id)
      .maybeSingle();

    if (!order) return json({ error: 'Order not found' }, 404);

    // Same proof as the confirmation page: buyer, signed guest session,
    // signed link for this order, or an active admin.
    const caller = await resolveOrderCaller(req, admin);
    if (!(await callerCanAccessOrder(caller, order, admin, access_token))) {
      return json({ error: 'Unauthorized' }, 401);
    }

    // A token earned only through a guest session stays tied to that session:
    // generate-invoice refuses it once the session is rotated or revoked.
    const orderGuestId = jsonToRecord(order.metadata).guest_id;
    const isAccountOwner =
      !!caller.userId && !!order.user_id && caller.userId === order.user_id;
    const guestOnly =
      !caller.isService &&
      !isAccountOwner &&
      !!caller.guestId &&
      caller.guestId === orderGuestId;

    const token = await signToken(order_id, {
      guestId: guestOnly ? caller.guestId : null,
    });
    return json({ token });
  } catch (err: unknown) {
    console.error('[sign-invoice-token]', err);
    return json({ error: 'Failed' }, 500);
  }
});
