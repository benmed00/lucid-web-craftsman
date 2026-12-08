/**
 * track-order — public order tracking lookup. Logic lives in `handler.ts`.
 * Auth is in the handler: reference + checkout e-mail, or order ownership.
 */
import { createClient } from '@supabase/supabase-js';
import { handleRequest, type HandlerDeps, type OrderRow } from './handler.ts';
import {
  memoryRateLimitStore,
  type RateLimitStore,
} from '../_shared/rate-limit/rate-limit.ts';
import { createPostgresRateLimitStore } from '../_shared/rate-limit/rate-limit-postgres.ts';
import { createCompositeRateLimitStore } from '../_shared/rate-limit/rate-limit-composite.ts';
import {
  callerCanAccessOrder,
  resolveOrderCaller,
} from '../_shared/order-access.ts';

const admin = createClient(
  Deno.env.get('SUPABASE_URL') ?? '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  { auth: { persistSession: false } }
);

const rateLimitStore: RateLimitStore = createCompositeRateLimitStore(
  createPostgresRateLimitStore(admin),
  memoryRateLimitStore,
  {
    onFallback: (err: unknown): void => {
      console.warn(
        JSON.stringify({
          fn: 'track-order',
          step: 'rate_limit_fallback',
          reason: err instanceof Error ? err.message : String(err),
        })
      );
    },
  }
);

const deps: HandlerDeps = {
  admin,
  rateLimitStore,
  authorize: async (req: Request, order: OrderRow): Promise<boolean> =>
    callerCanAccessOrder(await resolveOrderCaller(req, admin), order, admin),
};

Deno.serve((req: Request): Promise<Response> => handleRequest(req, deps));
