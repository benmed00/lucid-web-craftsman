/**
 * Customer journey shown on the order tracking page. The steps mirror the
 * admin next-step buttons (Valider → Préparer → Expédier → Livrer) so both
 * sides read the same order_status.
 */
import { customerOrderStatus } from '@/lib/customerOrderStatus';

export const JOURNEY_STEPS = [
  'received',
  'validated',
  'preparing',
  'shipped',
  'delivered',
] as const;
export type JourneyStepId = (typeof JOURNEY_STEPS)[number];

const STEP_INDEX: Record<string, number> = {
  created: 0,
  pending: 0,
  payment_pending: 0,
  paid: 0,
  validation_in_progress: 0,
  validated: 1,
  confirmed: 1,
  preparing: 2,
  processing: 2,
  shipped: 3,
  in_transit: 3,
  delivered: 4,
  completed: 4,
};

export interface JourneyStep {
  id: JourneyStepId;
  state: 'done' | 'upcoming';
  /** When the step was reached, if recorded. */
  at: string | null;
}

export interface OrderJourney {
  steps: JourneyStep[];
  /** Cancelled, failed, returned… the order left the normal path. */
  offTrack: boolean;
}

export function buildOrderJourney(order: {
  status?: string | null;
  order_status?: string | null;
  created_at: string;
  delivered_at?: string | null;
  history?: Array<{ status: string; at: string }>;
}): OrderJourney {
  const status = customerOrderStatus(order);
  const history = order.history ?? [];
  const reachedAt: Array<string | null> = JOURNEY_STEPS.map(() => null);
  reachedAt[0] = order.created_at;

  let reached = 0;
  for (const event of history) {
    const index = STEP_INDEX[event.status];
    if (index === undefined) continue;
    reached = Math.max(reached, index);
    if (!reachedAt[index] || event.at < (reachedAt[index] as string)) {
      reachedAt[index] = event.at;
    }
  }

  const offTrack = STEP_INDEX[status] === undefined;
  if (!offTrack) reached = STEP_INDEX[status];
  if (reached === 4 && !reachedAt[4] && order.delivered_at) {
    reachedAt[4] = order.delivered_at;
  }

  return {
    offTrack,
    steps: JOURNEY_STEPS.map((id, index) => ({
      id,
      state: index <= reached ? 'done' : 'upcoming',
      at: index <= reached ? reachedAt[index] : null,
    })),
  };
}
