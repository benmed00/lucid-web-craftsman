/**
 * Rotation invalidation contract: after guest token rotation, only
 * checkout/cart query keys tied to the old or new guest_id must be
 * invalidated — never a global refetch.
 *
 * Run: bunx vitest run src/hooks/guestSessionRotationInvalidation.test.tsx
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  safeRemoveItem,
  safeSetItem,
} from '@/lib/storage/safeStorage';
import { checkoutQueryKeys, cartServerQueryKeys, wishlistQueryKeys } from '@/lib/checkout/queryKeys';
import type { GuestSession } from './useGuestSession';

const GUEST_SESSION_KEY = 'guest_session';

// Server signatures look like "<expiry epoch seconds>.<hex hmac>". A far-future
// expiry keeps the seeded `expiresAt` as the only thing deciding staleness.
const sigFor = (label: string): string =>
  `99999999999.${Array.from(label, (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('')}`;
const SIG = {
  old: sigFor('old'),
  fresh: sigFor('new'),
  valid: sigFor('valid'),
  noise: sigFor('noise'),
};

const OLD_GUEST = '11111111-2222-4333-8444-555555555555';
const NEW_GUEST = '99999999-8888-4777-8666-555555555555';
const OTHER_GUEST = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const USER_ID = 'user-xyz';

const { rpcMock, authState } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  authState: { user: null as null | { id: string; email?: string } },
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
  },
}));

// Prevent useCheckoutSession from touching auth / network in the second test.
// `authState.user` is mutable so a test can flip to an authenticated user.
vi.mock('@/context/AuthContext', () => ({
  useOptimizedAuth: () => ({ user: authState.user }),
  cleanupAuthState: () => {},
}));
vi.mock('@/lib/cart/cartSyncPolicy', () => ({
  resolveCartSyncPolicy: async () => {},
  isElevatedStorefrontUser: () => false,
}));
vi.mock('@/services/checkoutApi', () => ({
  fetchActiveCheckoutSessionByGuestId: async () => null,
  fetchActiveCheckoutSessionByUserId: async () => null,
  insertCheckoutSession: async () => null,
  updateCheckoutSessionRow: async () => {},
  signOutLocalScope: async () => {},
}));

import { useGuestSession } from './useGuestSession';
import { useCheckoutSession } from './useCheckoutSession';

function makeClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function seedRotationScenario(client: QueryClient) {
  // Keys that MUST be invalidated after rotation
  client.setQueryData(checkoutQueryKeys.activeSession(null, OLD_GUEST), { id: 'old' });
  client.setQueryData(checkoutQueryKeys.activeSession(USER_ID, OLD_GUEST), { id: 'old-user' });
  // Cart line embedded with old guest id (guest-scoped shape)
  client.setQueryData(['cart', 'server', 'lines', OLD_GUEST], [{ line: 1 }]);

  // Keys that MUST stay untouched
  client.setQueryData(checkoutQueryKeys.activeSession(null, OTHER_GUEST), { id: 'other' });
  client.setQueryData(checkoutQueryKeys.sessionById('session-uuid-untouched'), { id: 'sid' });
  client.setQueryData(wishlistQueryKeys.list(USER_ID), [{ product: 1 }]);
  client.setQueryData(['products', 'list'], [{ id: 1 }]);
  client.setQueryData(cartServerQueryKeys.lines(USER_ID), [{ line: 99 }]);
  // Root-gate stress: even when the rotated guest_id happens to appear in
  // a wishlist / products key, the non-checkout/cart root must protect it.
  client.setQueryData(['wishlist', OLD_GUEST], [{ product: 2 }]);
  client.setQueryData(['wishlist', NEW_GUEST], [{ product: 3 }]);
  client.setQueryData(['products', 'by-guest', OLD_GUEST], [{ id: 42 }]);
  client.setQueryData(['products', 'by-guest', NEW_GUEST], [{ id: 43 }]);
}

function invalidatedKeys(client: QueryClient): string[] {
  return client
    .getQueryCache()
    .getAll()
    .filter((q) => q.state.isInvalidated)
    .map((q) => JSON.stringify(q.queryKey));
}

function seedExistingSession(guestId: string, signature: string, expiresAt: number) {
  const session: GuestSession = {
    guestId,
    signature,
    expiresAt,
    createdAt: Date.now(),
    device: { deviceType: 'desktop', os: 'Windows', browser: 'Chrome' },
  };
  safeSetItem(GUEST_SESSION_KEY, session, {
    storage: 'localStorage',
    ttl: 30 * 24 * 60 * 60 * 1000,
  });
}

const wrapper =
  (client: QueryClient) =>
  ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);

describe('useGuestSession → targeted invalidation on rotation', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
  });
  afterEach(() => {
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
  });

  it('invalidates only checkout/cart keys tied to the rotated guest_id', async () => {
    // Existing signed session that is expired → triggers rotation path
    seedExistingSession(OLD_GUEST, SIG.old, Date.now() - 60_000);
    rpcMock.mockResolvedValue({
      data: {
        guest_id: NEW_GUEST,
        signature: SIG.fresh,
        expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
      },
      error: null,
    });

    const client = makeClient();
    seedRotationScenario(client);

    const { result } = renderHook(() => useGuestSession(), {
      wrapper: wrapper(client),
    });
    await waitFor(() => expect(result.current.isInitialized).toBe(true));

    expect(rpcMock).toHaveBeenCalledWith('rotate_guest_token', {
      _old_guest_id: OLD_GUEST,
      _old_signature: SIG.old,
    });

    const invalidated = invalidatedKeys(client);

    // Targeted set — must be invalidated
    expect(invalidated).toContain(
      JSON.stringify(checkoutQueryKeys.activeSession(null, OLD_GUEST))
    );
    expect(invalidated).toContain(
      JSON.stringify(checkoutQueryKeys.activeSession(USER_ID, OLD_GUEST))
    );
    expect(invalidated).toContain(
      JSON.stringify(['cart', 'server', 'lines', OLD_GUEST])
    );

    // Untouched set — must NOT be invalidated
    expect(invalidated).not.toContain(
      JSON.stringify(checkoutQueryKeys.activeSession(null, OTHER_GUEST))
    );
    expect(invalidated).not.toContain(
      JSON.stringify(checkoutQueryKeys.sessionById('session-uuid-untouched'))
    );
    expect(invalidated).not.toContain(
      JSON.stringify(wishlistQueryKeys.list(USER_ID))
    );
    expect(invalidated).not.toContain(JSON.stringify(['products', 'list']));
    expect(invalidated).not.toContain(
      JSON.stringify(cartServerQueryKeys.lines(USER_ID))
    );
  });

  it('does not invalidate anything when there is no prior signed session (fresh mint)', async () => {
    rpcMock.mockResolvedValue({
      data: {
        guest_id: NEW_GUEST,
        signature: SIG.fresh,
        expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
      },
      error: null,
    });

    const client = makeClient();
    seedRotationScenario(client);

    const { result } = renderHook(() => useGuestSession(), {
      wrapper: wrapper(client),
    });
    await waitFor(() => expect(result.current.isInitialized).toBe(true));

    expect(rpcMock).toHaveBeenCalledWith('create_guest_token');
    expect(invalidatedKeys(client)).toEqual([]);
  });
});

describe('useCheckoutSession → targeted refetch on guest-session:rotated event', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    rpcMock.mockResolvedValue({ data: null, error: null });
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
  });
  afterEach(() => {
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
  });

  it('invalidates only keys tied to the rotated guest_id, not the whole cache', async () => {
    const client = makeClient();
    seedRotationScenario(client);

    renderHook(() => useCheckoutSession(), { wrapper: wrapper(client) });

    // Simulate the rotation event dispatched by useGuestSession
    window.dispatchEvent(
      new CustomEvent('guest-session:rotated', {
        detail: { oldGuestId: OLD_GUEST, newGuestId: NEW_GUEST },
      })
    );

    await waitFor(() => {
      expect(
        client
          .getQueryCache()
          .find({ queryKey: checkoutQueryKeys.activeSession(null, OLD_GUEST) })
          ?.state.isInvalidated
      ).toBe(true);
    });

    const invalidated = invalidatedKeys(client);

    // Targeted
    expect(invalidated).toContain(
      JSON.stringify(checkoutQueryKeys.activeSession(null, OLD_GUEST))
    );
    expect(invalidated).toContain(
      JSON.stringify(checkoutQueryKeys.activeSession(USER_ID, OLD_GUEST))
    );

    // Untouched — guards against reverting to `checkoutQueryKeys.all`
    expect(invalidated).not.toContain(
      JSON.stringify(checkoutQueryKeys.activeSession(null, OTHER_GUEST))
    );
    expect(invalidated).not.toContain(
      JSON.stringify(checkoutQueryKeys.sessionById('session-uuid-untouched'))
    );
    expect(invalidated).not.toContain(
      JSON.stringify(wishlistQueryKeys.list(USER_ID))
    );
    expect(invalidated).not.toContain(JSON.stringify(['products', 'list']));
    expect(invalidated).not.toContain(
      JSON.stringify(cartServerQueryKeys.lines(USER_ID))
    );
  });
});

describe('integration: useGuestSession + useCheckoutSession share the same rotation contract', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
  });
  afterEach(() => {
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
  });

  it('rotation in useGuestSession propagates to useCheckoutSession via the guest-session:rotated event without invalidating unrelated caches', async () => {
    // Prime an expired signed session so useGuestSession rotates on mount
    seedExistingSession(OLD_GUEST, SIG.old, Date.now() - 60_000);
    rpcMock.mockResolvedValue({
      data: {
        guest_id: NEW_GUEST,
        signature: SIG.fresh,
        expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
      },
      error: null,
    });

    const client = makeClient();
    seedRotationScenario(client);

    // Mount BOTH hooks under the same QueryClient — real app topology.
    const { result } = renderHook(
      () => {
        const guest = useGuestSession();
        const checkout = useCheckoutSession();
        return { guest, checkout };
      },
      { wrapper: wrapper(client) }
    );

    await waitFor(() => expect(result.current.guest.isInitialized).toBe(true));

    // rotate_guest_token was called once — no fallback to create_guest_token
    expect(rpcMock).toHaveBeenCalledWith('rotate_guest_token', {
      _old_guest_id: OLD_GUEST,
      _old_signature: SIG.old,
    });
    expect(result.current.guest.guestId).toBe(NEW_GUEST);

    // Wait for the event-driven invalidation from useCheckoutSession to land
    await waitFor(() => {
      const cache = client.getQueryCache();
      expect(
        cache.find({
          queryKey: checkoutQueryKeys.activeSession(USER_ID, OLD_GUEST),
        })?.state.isInvalidated
      ).toBe(true);
    });

    const invalidated = invalidatedKeys(client);

    // Targeted — invalidated by either useGuestSession (direct) or
    // useCheckoutSession (event handler). Both hooks converge on the same set.
    for (const key of [
      checkoutQueryKeys.activeSession(null, OLD_GUEST),
      checkoutQueryKeys.activeSession(USER_ID, OLD_GUEST),
      ['cart', 'server', 'lines', OLD_GUEST],
    ]) {
      expect(invalidated).toContain(JSON.stringify(key));
    }

    // Untouched — the contract holds end-to-end. Includes root-gate stress:
    // wishlist / products keys that literally contain the rotated guest_id
    // must NOT be invalidated because their root is neither 'checkout' nor 'cart'.
    for (const key of [
      checkoutQueryKeys.activeSession(null, OTHER_GUEST),
      checkoutQueryKeys.sessionById('session-uuid-untouched'),
      wishlistQueryKeys.list(USER_ID),
      ['products', 'list'],
      cartServerQueryKeys.lines(USER_ID),
      ['wishlist', OLD_GUEST],
      ['wishlist', NEW_GUEST],
      ['products', 'by-guest', OLD_GUEST],
      ['products', 'by-guest', NEW_GUEST],
    ]) {
      expect(invalidated).not.toContain(JSON.stringify(key));
    }
  });

  it('fresh mint (no prior session) does not invalidate any cached query even with useCheckoutSession mounted', async () => {
    rpcMock.mockResolvedValue({
      data: {
        guest_id: NEW_GUEST,
        signature: SIG.fresh,
        expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
      },
      error: null,
    });

    const client = makeClient();
    seedRotationScenario(client);

    const { result } = renderHook(
      () => {
        const guest = useGuestSession();
        useCheckoutSession();
        return guest;
      },
      { wrapper: wrapper(client) }
    );

    await waitFor(() => expect(result.current.isInitialized).toBe(true));

    expect(rpcMock).toHaveBeenCalledWith('create_guest_token');
    expect(invalidatedKeys(client)).toEqual([]);
  });
});

describe('integration: sequential guest rotations invalidate the right slice at every step', () => {
  const GUEST_A = '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const GUEST_B = '22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const GUEST_C = '33333333-cccc-4ccc-8ccc-cccccccccccc';
  const UNRELATED = '99999999-eeee-4eee-8eee-eeeeeeeeeeee';

  beforeEach(() => {
    rpcMock.mockReset();
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
  });
  afterEach(() => {
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
  });

  it('A → B → C: each rotation only invalidates caches keyed by the pair that just rotated', async () => {
    const client = makeClient();

    // Cache entries for every guest that ever existed in this scenario,
    // plus an unrelated guest that must survive all three rotations.
    const seedFor = (g: string) => {
      client.setQueryData(checkoutQueryKeys.activeSession(null, g), { g });
      client.setQueryData(['cart', 'server', 'lines', g], [{ g }]);
      // Root-gate stress: wishlist / products keys that literally embed the
      // guest_id. These must NEVER be invalidated by a guest rotation because
      // their root is neither 'checkout' nor 'cart'.
      client.setQueryData(['wishlist', g], [{ g }]);
      client.setQueryData(['products', 'by-guest', g], [{ g }]);
      client.setQueryData(['orders', 'by-guest', g], [{ g }]);
    };
    seedFor(GUEST_A);
    seedFor(GUEST_B);
    seedFor(GUEST_C);
    seedFor(UNRELATED);
    // Non-guest-scoped keys that must stay untouched across the whole run
    client.setQueryData(wishlistQueryKeys.list('u'), [1]);
    client.setQueryData(['products', 'list'], [1]);

    const resetInvalidationFlags = () => {
      // Re-materialize each query to clear its `isInvalidated` flag between steps
      for (const q of client.getQueryCache().getAll()) {
        client.setQueryData(q.queryKey, q.state.data);
      }
    };

    const runRotationStep = async (
      fromGuest: string,
      toGuest: string,
      label: string
    ) => {
      // Prime an expired signed session for `fromGuest` and stub RPC to return `toGuest`
      seedExistingSession(fromGuest, sigFor(label), Date.now() - 60_000);
      rpcMock.mockResolvedValue({
        data: {
          guest_id: toGuest,
          signature: sigFor(`${label}-new`),
          expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
        },
        error: null,
      });

      const { unmount, result } = renderHook(
        () => {
          const guest = useGuestSession();
          useCheckoutSession();
          return guest;
        },
        { wrapper: wrapper(client) }
      );

      await waitFor(() => expect(result.current.isInitialized).toBe(true));
      await waitFor(() => expect(result.current.guestId).toBe(toGuest));

      // Wait for the event-driven invalidation from useCheckoutSession to land
      await waitFor(() => {
        expect(
          client
            .getQueryCache()
            .find({
              queryKey: checkoutQueryKeys.activeSession(null, fromGuest),
            })
            ?.state.isInvalidated
        ).toBe(true);
      });

      const invalidated = invalidatedKeys(client);

      // MUST be invalidated: only the pair (fromGuest, toGuest)
      expect(invalidated).toContain(
        JSON.stringify(checkoutQueryKeys.activeSession(null, fromGuest))
      );
      expect(invalidated).toContain(
        JSON.stringify(checkoutQueryKeys.activeSession(null, toGuest))
      );
      expect(invalidated).toContain(
        JSON.stringify(['cart', 'server', 'lines', fromGuest])
      );
      expect(invalidated).toContain(
        JSON.stringify(['cart', 'server', 'lines', toGuest])
      );

      // MUST NOT be invalidated: any guest not in the current pair, plus
      // all non-checkout/cart keys.
      const untouchedGuests = [GUEST_A, GUEST_B, GUEST_C, UNRELATED].filter(
        (g) => g !== fromGuest && g !== toGuest
      );
      for (const g of untouchedGuests) {
        expect(invalidated).not.toContain(
          JSON.stringify(checkoutQueryKeys.activeSession(null, g))
        );
        expect(invalidated).not.toContain(
          JSON.stringify(['cart', 'server', 'lines', g])
        );
      }
      expect(invalidated).not.toContain(
        JSON.stringify(wishlistQueryKeys.list('u'))
      );
      expect(invalidated).not.toContain(JSON.stringify(['products', 'list']));

      // Root-gate assertion: wishlist / products / orders keys that embed
      // the rotated guest_id must NEVER refetch — even for the pair that
      // just rotated. Assert for EVERY guest in the scenario at every step.
      for (const g of [GUEST_A, GUEST_B, GUEST_C, UNRELATED]) {
        expect(invalidated).not.toContain(JSON.stringify(['wishlist', g]));
        expect(invalidated).not.toContain(
          JSON.stringify(['products', 'by-guest', g])
        );
        expect(invalidated).not.toContain(
          JSON.stringify(['orders', 'by-guest', g])
        );
      }

      unmount();
      resetInvalidationFlags();
      rpcMock.mockReset();
    };

    // Chain three sequential rotations: A→B, B→C, C→A (loop-back).
    await runRotationStep(GUEST_A, GUEST_B, 'a-to-b');
    await runRotationStep(GUEST_B, GUEST_C, 'b-to-c');
    await runRotationStep(GUEST_C, GUEST_A, 'c-to-a');

    // Sanity: the unrelated guest and the non-checkout/cart keys still have data
    expect(
      client.getQueryData(checkoutQueryKeys.activeSession(null, UNRELATED))
    ).toEqual({ g: UNRELATED });
    expect(client.getQueryData(wishlistQueryKeys.list('u'))).toEqual([1]);
    expect(client.getQueryData(['products', 'list'])).toEqual([1]);
  });

  it('no rotation (valid session, guest_id unchanged): zero checkout/cart invalidations, even for pre-seeded old/new guest keys', async () => {
    // Prime a still-valid signed session for GUEST_A — must NOT trigger rotation
    seedExistingSession(GUEST_A, SIG.valid, Date.now() + 24 * 3600_000);

    const client = makeClient();

    // Seed caches for BOTH the current guest (GUEST_A) and a hypothetical
    // "new" guest (GUEST_B) that a rotation would have targeted. Neither
    // must be invalidated because no rotation event fires.
    const seedFor = (g: string) => {
      client.setQueryData(checkoutQueryKeys.activeSession(null, g), { g });
      client.setQueryData(checkoutQueryKeys.activeSession(USER_ID, g), { g, u: USER_ID });
      client.setQueryData(['cart', 'server', 'lines', g], [{ g }]);
    };
    seedFor(GUEST_A);
    seedFor(GUEST_B);
    seedFor(UNRELATED);
    client.setQueryData(wishlistQueryKeys.list('u'), [1]);
    client.setQueryData(['products', 'list'], [1]);

    const rotatedEvents: unknown[] = [];
    const listener = (e: Event) => rotatedEvents.push((e as CustomEvent).detail);
    window.addEventListener('guest-session:rotated', listener);

    try {
      const { result } = renderHook(
        () => {
          const guest = useGuestSession();
          useCheckoutSession();
          return guest;
        },
        { wrapper: wrapper(client) }
      );

      await waitFor(() => expect(result.current.isInitialized).toBe(true));

      // Contract: session was valid → NO RPC call, guest_id unchanged, no event
      expect(rpcMock).not.toHaveBeenCalled();
      expect(result.current.guestId).toBe(GUEST_A);
      expect(rotatedEvents).toEqual([]);

      // Give any hypothetical async invalidation a tick to (not) happen
      await new Promise((r) => setTimeout(r, 20));

      // Zero invalidations — including for GUEST_A and GUEST_B keys
      expect(invalidatedKeys(client)).toEqual([]);
    } finally {
      window.removeEventListener('guest-session:rotated', listener);
    }
  });

  it('single rotation event: exactly one invalidation per target guest_id even across many rerenders', async () => {
    const client = makeClient();

    // Seed both old and new guest caches so invalidateQueries has real targets
    client.setQueryData(checkoutQueryKeys.activeSession(null, GUEST_A), { g: GUEST_A });
    client.setQueryData(['cart', 'server', 'lines', GUEST_A], [{ g: GUEST_A }]);
    client.setQueryData(checkoutQueryKeys.activeSession(null, GUEST_B), { g: GUEST_B });
    client.setQueryData(['cart', 'server', 'lines', GUEST_B], [{ g: GUEST_B }]);

    // Spy on the QueryClient's invalidateQueries to count calls per guest target
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');

    const { rerender, result } = renderHook(
      ({ tick: _tick }: { tick: number }) => {
        const guest = useGuestSession();
        useCheckoutSession();
        return guest;
      },
      { wrapper: wrapper(client), initialProps: { tick: 0 } }
    );

    await waitFor(() => expect(result.current.isInitialized).toBe(true));

    // Rerender many times BEFORE the rotation event — the event handler
    // must not be re-invoked per render.
    for (let i = 1; i <= 5; i++) rerender({ tick: i });

    // Fire the rotation event exactly ONCE
    window.dispatchEvent(
      new CustomEvent('guest-session:rotated', {
        detail: { oldGuestId: GUEST_A, newGuestId: GUEST_B },
      })
    );

    await waitFor(() => {
      expect(
        client
          .getQueryCache()
          .find({ queryKey: checkoutQueryKeys.activeSession(null, GUEST_A) })
          ?.state.isInvalidated
      ).toBe(true);
    });

    // Rerender AGAIN after the event — a re-run of the effect would
    // duplicate the invalidateQueries calls; the contract forbids it.
    for (let i = 6; i <= 10; i++) rerender({ tick: i });
    await new Promise((r) => setTimeout(r, 20));

    // Count invalidateQueries calls that target guest-scoped keys via a predicate.
    // The contract: ONE invalidateQueries call per rotation event, carrying a
    // predicate that covers both the old and new guest_id — NOT one call per
    // rerender, NOT one call per guest id.
    const guestScopedCalls = invalidateSpy.mock.calls.filter(([arg]) => {
      const filters = arg as { predicate?: unknown } | undefined;
      return typeof filters?.predicate === 'function';
    });

    expect(guestScopedCalls.length).toBe(1);

    // Structural check: both invalidations landed on the seeded caches only once each
    const cache = client.getQueryCache();
    const oldQ = cache.find({ queryKey: checkoutQueryKeys.activeSession(null, GUEST_A) });
    const newQ = cache.find({ queryKey: checkoutQueryKeys.activeSession(null, GUEST_B) });
    expect(oldQ?.state.isInvalidated).toBe(true);
    expect(newQ?.state.isInvalidated).toBe(true);

    invalidateSpy.mockRestore();
  });

  it('rotation refetches ONLY the checkout/cart queries tied to the rotated guest_id (real queryFn spies)', async () => {
    const client = makeClient();

    // queryFn spies for every query we want to observe. Only the ones tied
    // to the rotated guest_id (GUEST_A → GUEST_B) must be re-invoked after
    // the rotation event.
    const fns = {
      checkoutA: vi.fn(async () => ({ id: 'checkout-A' })),
      checkoutB: vi.fn(async () => ({ id: 'checkout-B' })),
      checkoutOther: vi.fn(async () => ({ id: 'checkout-other' })),
      cartA: vi.fn(async () => [{ line: 'A' }]),
      cartB: vi.fn(async () => [{ line: 'B' }]),
      cartOther: vi.fn(async () => [{ line: 'other' }]),
      wishlistA: vi.fn(async () => [{ w: 'A' }]),
      productsList: vi.fn(async () => [{ p: 1 }]),
    };

    // Mount active observers so `invalidateQueries` actually triggers refetches.
    // (Inactive queries in the cache are only marked stale.)
    const { unmount } = renderHook(
      () => {
        useQuery({
          queryKey: checkoutQueryKeys.activeSession(null, GUEST_A),
          queryFn: fns.checkoutA,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useQuery({
          queryKey: checkoutQueryKeys.activeSession(null, GUEST_B),
          queryFn: fns.checkoutB,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useQuery({
          queryKey: checkoutQueryKeys.activeSession(null, UNRELATED),
          queryFn: fns.checkoutOther,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useQuery({
          queryKey: ['cart', 'server', 'lines', GUEST_A],
          queryFn: fns.cartA,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useQuery({
          queryKey: ['cart', 'server', 'lines', GUEST_B],
          queryFn: fns.cartB,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useQuery({
          queryKey: ['cart', 'server', 'lines', UNRELATED],
          queryFn: fns.cartOther,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        // Root-gate stress: wishlist key literally embedding GUEST_A must not refetch
        useQuery({
          queryKey: ['wishlist', GUEST_A],
          queryFn: fns.wishlistA,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useQuery({
          queryKey: ['products', 'list'],
          queryFn: fns.productsList,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useCheckoutSession();
      },
      { wrapper: wrapper(client) }
    );

    // Wait for initial fetches to settle (1 call each)
    await waitFor(() => {
      expect(fns.checkoutA).toHaveBeenCalledTimes(1);
      expect(fns.checkoutB).toHaveBeenCalledTimes(1);
      expect(fns.checkoutOther).toHaveBeenCalledTimes(1);
      expect(fns.cartA).toHaveBeenCalledTimes(1);
      expect(fns.cartB).toHaveBeenCalledTimes(1);
      expect(fns.cartOther).toHaveBeenCalledTimes(1);
      expect(fns.wishlistA).toHaveBeenCalledTimes(1);
      expect(fns.productsList).toHaveBeenCalledTimes(1);
    });

    // Fire the rotation event: GUEST_A → GUEST_B
    window.dispatchEvent(
      new CustomEvent('guest-session:rotated', {
        detail: { oldGuestId: GUEST_A, newGuestId: GUEST_B },
      })
    );

    // The rotated pair (checkout/cart for GUEST_A and GUEST_B) must refetch
    await waitFor(() => {
      expect(fns.checkoutA).toHaveBeenCalledTimes(2);
      expect(fns.checkoutB).toHaveBeenCalledTimes(2);
      expect(fns.cartA).toHaveBeenCalledTimes(2);
      expect(fns.cartB).toHaveBeenCalledTimes(2);
    });

    // Give any hypothetical wrong-target refetch time to (not) happen
    await new Promise((r) => setTimeout(r, 50));

    // Everything else stays at exactly ONE call — no collateral refetch:
    //   - checkout/cart for an unrelated guest_id
    //   - wishlist key even when it embeds the rotated guest_id (root-gate)
    //   - non-guest-scoped products list
    expect(fns.checkoutOther).toHaveBeenCalledTimes(1);
    expect(fns.cartOther).toHaveBeenCalledTimes(1);
    expect(fns.wishlistA).toHaveBeenCalledTimes(1);
    expect(fns.productsList).toHaveBeenCalledTimes(1);

    unmount();
  });
});

describe('integration: authenticated user is immune to guest rotation noise', () => {
  const AUTHED_USER_ID = 'authed-user-42';
  const NOISE_GUEST_A = '55555555-1111-4111-8111-111111111111';
  const NOISE_GUEST_B = '55555555-2222-4222-8222-222222222222';

  beforeEach(() => {
    rpcMock.mockReset();
    rpcMock.mockResolvedValue({ data: null, error: null });
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
    authState.user = { id: AUTHED_USER_ID, email: 'authed@example.com' };
  });
  afterEach(() => {
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
    authState.user = null;
  });

  it('authenticated user: no checkout/cart invalidation even with a signed guest session present and irrelevant rotation events fired', async () => {
    // A signed guest session exists in storage (leftover from before login).
    // Its presence must NOT drag the authenticated user's caches into any refetch.
    seedExistingSession(NOISE_GUEST_A, SIG.noise, Date.now() + 24 * 3600_000);

    const client = makeClient();

    // Real queryFn spies for the authenticated user's caches — keyed by USER ID,
    // no guest_id — plus unrelated noise. Rotation must touch none of them.
    const fns = {
      checkoutUser: vi.fn(async () => ({ id: 'checkout-user' })),
      cartUser: vi.fn(async () => [{ line: 'user' }]),
      wishlistUser: vi.fn(async () => [{ w: 'user' }]),
      productsList: vi.fn(async () => [{ p: 1 }]),
      // A totally unrelated guest_id that happens to sit in the cache
      checkoutOtherGuest: vi.fn(async () => ({ id: 'other-guest' })),
    };

    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');

    const { unmount } = renderHook(
      () => {
        useQuery({
          queryKey: checkoutQueryKeys.activeSession(AUTHED_USER_ID, null),
          queryFn: fns.checkoutUser,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useQuery({
          queryKey: cartServerQueryKeys.lines(AUTHED_USER_ID),
          queryFn: fns.cartUser,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useQuery({
          queryKey: wishlistQueryKeys.list(AUTHED_USER_ID),
          queryFn: fns.wishlistUser,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useQuery({
          queryKey: ['products', 'list'],
          queryFn: fns.productsList,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useQuery({
          queryKey: checkoutQueryKeys.activeSession(null, NOISE_GUEST_B),
          queryFn: fns.checkoutOtherGuest,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useCheckoutSession();
      },
      { wrapper: wrapper(client) }
    );

    // Wait for initial fetches
    await waitFor(() => {
      expect(fns.checkoutUser).toHaveBeenCalledTimes(1);
      expect(fns.cartUser).toHaveBeenCalledTimes(1);
      expect(fns.wishlistUser).toHaveBeenCalledTimes(1);
      expect(fns.productsList).toHaveBeenCalledTimes(1);
      expect(fns.checkoutOtherGuest).toHaveBeenCalledTimes(1);
    });

    invalidateSpy.mockClear();

    // Fire multiple IRRELEVANT rotation events (guest_ids that match none
    // of the authenticated user's cached keys).
    for (let i = 0; i < 3; i++) {
      window.dispatchEvent(
        new CustomEvent('guest-session:rotated', {
          detail: { oldGuestId: NOISE_GUEST_A, newGuestId: NOISE_GUEST_B },
        })
      );
    }

    // Give the event loop time to fire any handler-induced refetch
    await new Promise((r) => setTimeout(r, 80));

    // The authenticated user's caches must NEVER refetch as a side-effect
    // of guest rotation — they aren't keyed by guest_id.
    expect(fns.checkoutUser).toHaveBeenCalledTimes(1);
    expect(fns.cartUser).toHaveBeenCalledTimes(1);
    expect(fns.wishlistUser).toHaveBeenCalledTimes(1);
    expect(fns.productsList).toHaveBeenCalledTimes(1);

    // The user's queries must not be marked invalidated either
    const cache = client.getQueryCache();
    expect(
      cache.find({ queryKey: checkoutQueryKeys.activeSession(AUTHED_USER_ID, null) })
        ?.state.isInvalidated
    ).toBe(false);
    expect(
      cache.find({ queryKey: cartServerQueryKeys.lines(AUTHED_USER_ID) })
        ?.state.isInvalidated
    ).toBe(false);
    expect(
      cache.find({ queryKey: wishlistQueryKeys.list(AUTHED_USER_ID) })
        ?.state.isInvalidated
    ).toBe(false);

    // Sanity: rotation handler in useCheckoutSession is still wired — the
    // NOISE_GUEST_B checkout key IS legitimately guest-scoped and can be
    // marked invalidated. That's expected and unrelated to the user.
    // We only assert that the user-scoped set stayed clean.

    invalidateSpy.mockRestore();
    unmount();
  });
});

describe('integration: duplicate guest-session:rotated events dedupe to a single invalidation', () => {
  const OLD_G = 'dddddddd-1111-4111-8111-111111111111';
  const NEW_G = 'dddddddd-2222-4222-8222-222222222222';

  beforeEach(() => {
    rpcMock.mockReset();
    rpcMock.mockResolvedValue({ data: null, error: null });
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
  });
  afterEach(() => {
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
  });

  it('N identical rotation events → exactly 1 invalidateQueries call and 1 refetch per matching query', async () => {
    const client = makeClient();

    const fns = {
      checkoutOld: vi.fn(async () => ({ id: 'old' })),
      checkoutNew: vi.fn(async () => ({ id: 'new' })),
      cartOld: vi.fn(async () => [{ line: 'old' }]),
      cartNew: vi.fn(async () => [{ line: 'new' }]),
    };

    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');

    const { unmount } = renderHook(
      () => {
        useQuery({
          queryKey: checkoutQueryKeys.activeSession(null, OLD_G),
          queryFn: fns.checkoutOld,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useQuery({
          queryKey: checkoutQueryKeys.activeSession(null, NEW_G),
          queryFn: fns.checkoutNew,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useQuery({
          queryKey: ['cart', 'server', 'lines', OLD_G],
          queryFn: fns.cartOld,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useQuery({
          queryKey: ['cart', 'server', 'lines', NEW_G],
          queryFn: fns.cartNew,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useCheckoutSession();
      },
      { wrapper: wrapper(client) }
    );

    // Wait for initial fetches (1 each)
    await waitFor(() => {
      expect(fns.checkoutOld).toHaveBeenCalledTimes(1);
      expect(fns.checkoutNew).toHaveBeenCalledTimes(1);
      expect(fns.cartOld).toHaveBeenCalledTimes(1);
      expect(fns.cartNew).toHaveBeenCalledTimes(1);
    });

    invalidateSpy.mockClear();

    // Fire the SAME rotation event 5 times in a row.
    for (let i = 0; i < 5; i++) {
      window.dispatchEvent(
        new CustomEvent('guest-session:rotated', {
          detail: { oldGuestId: OLD_G, newGuestId: NEW_G },
        })
      );
    }

    // Let refetches settle
    await waitFor(() => {
      expect(fns.checkoutOld).toHaveBeenCalledTimes(2);
    });
    await new Promise((r) => setTimeout(r, 80));

    // Contract: exactly ONE invalidateQueries call, ONE refetch per matching query.
    const guestScopedCalls = invalidateSpy.mock.calls.filter(([arg]) => {
      const filters = arg as { predicate?: unknown } | undefined;
      return typeof filters?.predicate === 'function';
    });
    expect(guestScopedCalls.length).toBe(1);

    expect(fns.checkoutOld).toHaveBeenCalledTimes(2);
    expect(fns.checkoutNew).toHaveBeenCalledTimes(2);
    expect(fns.cartOld).toHaveBeenCalledTimes(2);
    expect(fns.cartNew).toHaveBeenCalledTimes(2);

    invalidateSpy.mockRestore();
    unmount();
  });

  it('duplicates for the same pair dedupe, but a DIFFERENT pair after that still invalidates', async () => {
    const OTHER_G = 'dddddddd-3333-4333-8333-333333333333';
    const client = makeClient();

    client.setQueryData(checkoutQueryKeys.activeSession(null, OLD_G), { g: 'old' });
    client.setQueryData(checkoutQueryKeys.activeSession(null, NEW_G), { g: 'new' });
    client.setQueryData(checkoutQueryKeys.activeSession(null, OTHER_G), { g: 'other' });

    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');

    renderHook(() => useCheckoutSession(), { wrapper: wrapper(client) });

    // Same pair, 3 times → 1 call
    for (let i = 0; i < 3; i++) {
      window.dispatchEvent(
        new CustomEvent('guest-session:rotated', {
          detail: { oldGuestId: OLD_G, newGuestId: NEW_G },
        })
      );
    }

    await waitFor(() => {
      expect(
        client
          .getQueryCache()
          .find({ queryKey: checkoutQueryKeys.activeSession(null, OLD_G) })
          ?.state.isInvalidated
      ).toBe(true);
    });

    // Different pair → 1 additional call
    window.dispatchEvent(
      new CustomEvent('guest-session:rotated', {
        detail: { oldGuestId: NEW_G, newGuestId: OTHER_G },
      })
    );

    await waitFor(() => {
      expect(
        client
          .getQueryCache()
          .find({ queryKey: checkoutQueryKeys.activeSession(null, OTHER_G) })
          ?.state.isInvalidated
      ).toBe(true);
    });

    const guestScopedCalls = invalidateSpy.mock.calls.filter(([arg]) => {
      const filters = arg as { predicate?: unknown } | undefined;
      return typeof filters?.predicate === 'function';
    });
    // 1 for OLD→NEW (dedup'd from 3), + 1 for NEW→OTHER = 2 total
    expect(guestScopedCalls.length).toBe(2);

    invalidateSpy.mockRestore();
  });
});

describe('non-regression: rotation invalidation set is EXACTLY checkout/cart for the rotated pair — nothing else', () => {
  const OLD_G = 'ffffffff-1111-4111-8111-111111111111';
  const NEW_G = 'ffffffff-2222-4222-8222-222222222222';
  const OTHER_G = 'ffffffff-3333-4333-8333-333333333333';
  const UID = 'user-nr';

  beforeEach(() => {
    rpcMock.mockReset();
    rpcMock.mockResolvedValue({ data: null, error: null });
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
  });
  afterEach(() => {
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
  });

  it('never invalidates wishlist/products (even when their keys embed the rotated guest_id), and the invalidated set is strictly bounded', async () => {
    const client = makeClient();

    // Keys that MAY be invalidated (checkout/cart for the rotated pair)
    const expectedInvalidated = new Set<string>([
      JSON.stringify(checkoutQueryKeys.activeSession(null, OLD_G)),
      JSON.stringify(checkoutQueryKeys.activeSession(null, NEW_G)),
      JSON.stringify(checkoutQueryKeys.activeSession(UID, OLD_G)),
      JSON.stringify(checkoutQueryKeys.activeSession(UID, NEW_G)),
      JSON.stringify(['cart', 'server', 'lines', OLD_G]),
      JSON.stringify(['cart', 'server', 'lines', NEW_G]),
    ]);

    // Seed the "may be invalidated" set
    for (const k of expectedInvalidated) {
      client.setQueryData(JSON.parse(k), { seeded: true });
    }

    // Seed the "must stay untouched" set — includes wishlist/products keys that
    // literally embed the rotated guest_id (root-gate stress) plus unrelated
    // guest_id checkout/cart, unrelated user cart, non-guest-scoped keys, etc.
    const mustStayClean: readonly (readonly unknown[])[] = [
      ['wishlist', OLD_G],
      ['wishlist', NEW_G],
      ['wishlist', OTHER_G],
      wishlistQueryKeys.list(UID),
      ['products', 'by-guest', OLD_G],
      ['products', 'by-guest', NEW_G],
      ['products', 'list'],
      ['products', 'detail', 'sku-42'],
      ['orders', 'by-guest', OLD_G],
      ['orders', 'by-guest', NEW_G],
      checkoutQueryKeys.activeSession(null, OTHER_G),
      checkoutQueryKeys.sessionById('sid-untouched'),
      cartServerQueryKeys.lines(UID),
      ['cart', 'server', 'lines', OTHER_G],
    ];
    for (const k of mustStayClean) {
      client.setQueryData(k, { seeded: true });
    }

    renderHook(() => useCheckoutSession(), { wrapper: wrapper(client) });

    window.dispatchEvent(
      new CustomEvent('guest-session:rotated', {
        detail: { oldGuestId: OLD_G, newGuestId: NEW_G },
      })
    );

    await waitFor(() => {
      expect(
        client
          .getQueryCache()
          .find({ queryKey: checkoutQueryKeys.activeSession(null, OLD_G) })
          ?.state.isInvalidated
      ).toBe(true);
    });
    await new Promise((r) => setTimeout(r, 50));

    const invalidated = new Set(invalidatedKeys(client));

    // 1. Every "must stay clean" key is NOT invalidated — no wishlist/products refetch
    for (const k of mustStayClean) {
      expect(
        invalidated.has(JSON.stringify(k)),
        `key ${JSON.stringify(k)} must NOT be invalidated by guest rotation`
      ).toBe(false);
    }

    // 2. The invalidated set is a SUBSET of expectedInvalidated — nothing else leaks in.
    //    (Subset, not equality, because only seeded keys matching the predicate flip,
    //    and only checkout/cart[OLD_G|NEW_G] keys were seeded above.)
    for (const key of invalidated) {
      expect(
        expectedInvalidated.has(key),
        `unexpected invalidation for key ${key}`
      ).toBe(true);
    }

    // 3. Sanity: at least one checkout/cart key for the rotated pair DID flip —
    //    otherwise the assertion above would trivially pass.
    expect(invalidated.size).toBeGreaterThan(0);
  });
});

describe('non-regression: a non-targeted guest_id is fully immune to rotation', () => {
  const OLD_G = 'aaaaaaaa-1111-4111-8111-111111111111';
  const NEW_G = 'aaaaaaaa-2222-4222-8222-222222222222';
  const NON_TARGET = 'aaaaaaaa-9999-4999-8999-999999999999';

  beforeEach(() => {
    rpcMock.mockReset();
    rpcMock.mockResolvedValue({ data: null, error: null });
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
  });
  afterEach(() => {
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
  });

  it('rotation OLD→NEW: NON_TARGET keys stay untouched; OLD and NEW checkout/cart keys are invalidated exactly once', async () => {
    const client = makeClient();

    const oldKeys: readonly (readonly unknown[])[] = [
      checkoutQueryKeys.activeSession(null, OLD_G),
      ['cart', 'server', 'lines', OLD_G],
    ];
    const newKeys: readonly (readonly unknown[])[] = [
      checkoutQueryKeys.activeSession(null, NEW_G),
      ['cart', 'server', 'lines', NEW_G],
    ];
    const nonTargetKeys: readonly (readonly unknown[])[] = [
      checkoutQueryKeys.activeSession(null, NON_TARGET),
      ['cart', 'server', 'lines', NON_TARGET],
      ['wishlist', NON_TARGET],
      ['products', 'by-guest', NON_TARGET],
      ['orders', 'by-guest', NON_TARGET],
    ];
    for (const k of [...oldKeys, ...newKeys, ...nonTargetKeys]) {
      client.setQueryData(k, { seeded: true });
    }

    // Count false→true transitions of `isInvalidated` per tracked key.
    const flipCounts = new Map<string, number>();
    const prevFlags = new Map<string, boolean>();
    const trackedKeys = [...oldKeys, ...newKeys, ...nonTargetKeys].map((k) =>
      JSON.stringify(k)
    );
    for (const k of trackedKeys) {
      flipCounts.set(k, 0);
      prevFlags.set(k, false);
    }
    const unsub = client.getQueryCache().subscribe(() => {
      for (const q of client.getQueryCache().getAll()) {
        const keyStr = JSON.stringify(q.queryKey);
        if (!flipCounts.has(keyStr)) continue;
        const wasInvalid = prevFlags.get(keyStr) ?? false;
        const isInvalid = q.state.isInvalidated;
        if (!wasInvalid && isInvalid) {
          flipCounts.set(keyStr, (flipCounts.get(keyStr) ?? 0) + 1);
        }
        prevFlags.set(keyStr, isInvalid);
      }
    });

    renderHook(() => useCheckoutSession(), { wrapper: wrapper(client) });

    window.dispatchEvent(
      new CustomEvent('guest-session:rotated', {
        detail: { oldGuestId: OLD_G, newGuestId: NEW_G },
      })
    );

    await waitFor(() => {
      expect(
        client
          .getQueryCache()
          .find({ queryKey: checkoutQueryKeys.activeSession(null, OLD_G) })
          ?.state.isInvalidated
      ).toBe(true);
    });
    // Give any spurious extra flip time to happen — there must be none.
    await new Promise((r) => setTimeout(r, 60));

    for (const k of oldKeys) {
      expect(
        flipCounts.get(JSON.stringify(k)),
        `expected ${JSON.stringify(k)} to be invalidated exactly once`
      ).toBe(1);
    }
    for (const k of newKeys) {
      expect(
        flipCounts.get(JSON.stringify(k)),
        `expected ${JSON.stringify(k)} to be invalidated exactly once`
      ).toBe(1);
    }
    for (const k of nonTargetKeys) {
      expect(
        flipCounts.get(JSON.stringify(k)),
        `expected ${JSON.stringify(k)} to NEVER be invalidated`
      ).toBe(0);
    }

    unsub();
  });
});

describe('integration: multiple useGuestSession + useCheckoutSession mounts share ONE invalidation per rotation', () => {
  const OLD_G = 'cccccccc-1111-4111-8111-111111111111';
  const NEW_G = 'cccccccc-2222-4222-8222-222222222222';

  beforeEach(() => {
    rpcMock.mockReset();
    rpcMock.mockResolvedValue({ data: null, error: null });
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
  });
  afterEach(() => {
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
  });

  it('N mounted (useGuestSession + useCheckoutSession) pairs on the same QueryClient → 1 invalidateQueries call and 1 refetch per matching query', async () => {
    const client = makeClient();

    const fns = {
      checkoutOld: vi.fn(async () => ({ id: 'old' })),
      checkoutNew: vi.fn(async () => ({ id: 'new' })),
      cartOld: vi.fn(async () => [{ line: 'old' }]),
      cartNew: vi.fn(async () => [{ line: 'new' }]),
    };

    // Active observers so invalidateQueries triggers real refetches.
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');

    // Mount the hook pair FIVE times in the same tree under the same client —
    // mimics a page where multiple widgets consume the checkout/guest hooks.
    const MOUNTS = 5;
    const { unmount } = renderHook(
      () => {
        // Observers (once — they'd dedupe naturally in RQ anyway)
        useQuery({
          queryKey: checkoutQueryKeys.activeSession(null, OLD_G),
          queryFn: fns.checkoutOld,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useQuery({
          queryKey: checkoutQueryKeys.activeSession(null, NEW_G),
          queryFn: fns.checkoutNew,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useQuery({
          queryKey: ['cart', 'server', 'lines', OLD_G],
          queryFn: fns.cartOld,
          staleTime: Infinity,
          gcTime: Infinity,
        });
        useQuery({
          queryKey: ['cart', 'server', 'lines', NEW_G],
          queryFn: fns.cartNew,
          staleTime: Infinity,
          gcTime: Infinity,
        });

        // Multiple hook pairs mounted in parallel — each subscribes its own
        // rotation handler. The dedup contract must collapse them into one.
        for (let i = 0; i < MOUNTS; i++) {
          useGuestSession();
          useCheckoutSession();
        }
      },
      { wrapper: wrapper(client) }
    );

    // Wait for initial fetches
    await waitFor(() => {
      expect(fns.checkoutOld).toHaveBeenCalledTimes(1);
      expect(fns.checkoutNew).toHaveBeenCalledTimes(1);
      expect(fns.cartOld).toHaveBeenCalledTimes(1);
      expect(fns.cartNew).toHaveBeenCalledTimes(1);
    });

    invalidateSpy.mockClear();

    // Single rotation event
    window.dispatchEvent(
      new CustomEvent('guest-session:rotated', {
        detail: { oldGuestId: OLD_G, newGuestId: NEW_G },
      })
    );

    await waitFor(() => {
      expect(fns.checkoutOld).toHaveBeenCalledTimes(2);
    });
    await new Promise((r) => setTimeout(r, 80));

    // Contract: exactly ONE guest-scoped invalidateQueries call, regardless
    // of how many useCheckoutSession instances are mounted on this client.
    const guestScopedCalls = invalidateSpy.mock.calls.filter(([arg]) => {
      const filters = arg as { predicate?: unknown } | undefined;
      return typeof filters?.predicate === 'function';
    });
    expect(
      guestScopedCalls.length,
      `expected 1 invalidateQueries call across ${MOUNTS} mounted hook pairs, got ${guestScopedCalls.length}`
    ).toBe(1);

    // And exactly ONE refetch per matching query (not MOUNTS)
    expect(fns.checkoutOld).toHaveBeenCalledTimes(2);
    expect(fns.checkoutNew).toHaveBeenCalledTimes(2);
    expect(fns.cartOld).toHaveBeenCalledTimes(2);
    expect(fns.cartNew).toHaveBeenCalledTimes(2);

    invalidateSpy.mockRestore();
    unmount();
  });
});





