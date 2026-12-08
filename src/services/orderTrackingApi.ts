import { supabase } from '@/integrations/supabase/client';

export interface TrackedOrderEvent {
  status: string;
  at: string;
}

export interface TrackedOrder {
  reference: string;
  created_at: string;
  status: string | null;
  order_status: string | null;
  payment_method: 'cod' | 'online';
  total_minor: number;
  currency: string;
  items: Array<{ name: string; quantity: number }>;
  tracking: {
    carrier: string | null;
    tracking_number: string;
    tracking_url: string | null;
  } | null;
  estimated_delivery: string | null;
  delivered_at: string | null;
  history: TrackedOrderEvent[];
}

export type TrackOrderRequest =
  | { reference: string; email: string }
  | { order_id: string };

export class OrderTrackingError extends Error {
  constructor(public readonly code: 'rate_limited' | 'invalid' | 'failed') {
    super(code);
  }
}

/** Returns null when no order matches (unknown reference or wrong e-mail). */
export async function trackOrder(
  request: TrackOrderRequest
): Promise<TrackedOrder | null> {
  const { data, error } = await supabase.functions.invoke('track-order', {
    body: request,
  });
  if (error) {
    const status = (error as { context?: { status?: number } }).context?.status;
    if (status === 429) throw new OrderTrackingError('rate_limited');
    if (status === 400) throw new OrderTrackingError('invalid');
    throw new OrderTrackingError('failed');
  }
  const body = data as { found?: boolean; order?: TrackedOrder } | null;
  return body?.found && body.order ? body.order : null;
}
