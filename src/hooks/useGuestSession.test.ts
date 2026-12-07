/**
 * useGuestSession: only server-signed guest tokens are kept.
 *
 * Rules under test:
 *  - a signed token ("<expiry>.<hmac>") from the server is stored and reused;
 *  - an unsigned or legacy-signed stored session is replaced by a fresh token;
 *  - if the server cannot issue a token, the local id carries no signature
 *    (so it gives no access to guest data).
 *
 * Run: npx vitest run src/hooks/useGuestSession.test.ts
 */

import { createElement, type ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  safeRemoveItem,
  safeSetItem,
  safeGetItem,
} from '@/lib/storage/safeStorage';
import type { GuestSession } from './useGuestSession';

const GUEST_SESSION_KEY = 'guest_session';
const FUTURE = Math.floor(Date.now() / 1000) + 24 * 3600;
const SIGNED = `${FUTURE}.deadbeef`;

const { rpcMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
  },
}));

import { useGuestSession, signatureExpiryMs } from './useGuestSession';

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(
    QueryClientProvider,
    { client: new QueryClient() },
    children
  );

const device = { deviceType: 'desktop', os: 'Windows', browser: 'Chrome' } as const;

describe('signatureExpiryMs', () => {
  it('reads the expiry of a server signature', () => {
    expect(signatureExpiryMs(SIGNED)).toBe(FUTURE * 1000);
  });

  it.each([undefined, '', 'deadbeef', 'existing', '12.zz', '.abc'])(
    'treats %s as unsigned',
    (value) => {
      expect(signatureExpiryMs(value)).toBeUndefined();
    }
  );
});

describe('useGuestSession', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
  });

  afterEach(() => {
    safeRemoveItem(GUEST_SESSION_KEY, { storage: 'localStorage' });
  });

  it('uses guest_id and signature when create_guest_token succeeds', async () => {
    rpcMock.mockResolvedValue({
      data: {
        guest_id: 'aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee',
        signature: SIGNED,
      },
      error: null,
    });

    const { result } = renderHook(() => useGuestSession(), { wrapper });

    await waitFor(() => expect(result.current.isInitialized).toBe(true));

    expect(rpcMock).toHaveBeenCalledWith('create_guest_token');
    expect(result.current.guestId).toBe('aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee');
    const stored = safeGetItem<GuestSession>(GUEST_SESSION_KEY, {
      storage: 'localStorage',
    });
    expect(stored?.signature).toBe(SIGNED);
    // Expiry falls back to the one carried by the signature.
    expect(stored?.expiresAt).toBe(FUTURE * 1000);
  });

  it('keeps an unsigned local id when the server cannot issue a token', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    rpcMock.mockResolvedValue({
      data: null,
      error: {
        message: 'Could not find the function public.create_guest_token',
      },
    });

    const { result } = renderHook(() => useGuestSession(), { wrapper });

    await waitFor(() => expect(result.current.isInitialized).toBe(true));

    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(result.current.guestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );
    const parsed = safeGetItem<GuestSession>(GUEST_SESSION_KEY, {
      storage: 'localStorage',
    });
    expect(parsed?.signature).toBeUndefined();
    warnSpy.mockRestore();
  });

  it('does not call the server when a signed, unexpired session is stored', async () => {
    const existing: GuestSession = {
      guestId: '11111111-2222-4333-8444-555555555555',
      signature: SIGNED,
      createdAt: Date.now(),
      device,
    };
    safeSetItem(GUEST_SESSION_KEY, existing, {
      storage: 'localStorage',
      ttl: 30 * 24 * 60 * 60 * 1000,
    });

    const { result } = renderHook(() => useGuestSession(), { wrapper });

    await waitFor(() => expect(result.current.isInitialized).toBe(true));

    expect(rpcMock).not.toHaveBeenCalled();
    expect(result.current.guestId).toBe('11111111-2222-4333-8444-555555555555');
  });

  it.each([
    ['unsigned', undefined],
    ['legacy-signed', 'existing'],
  ])('replaces a stored %s session with a fresh signed token', async (_label, signature) => {
    safeSetItem(
      GUEST_SESSION_KEY,
      {
        guestId: '11111111-2222-4333-8444-555555555555',
        signature,
        createdAt: Date.now(),
        device,
      } as GuestSession,
      { storage: 'localStorage', ttl: 30 * 24 * 60 * 60 * 1000 }
    );
    rpcMock.mockResolvedValue({
      data: {
        guest_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        signature: SIGNED,
      },
      error: null,
    });

    const { result } = renderHook(() => useGuestSession(), { wrapper });

    await waitFor(() => expect(result.current.isInitialized).toBe(true));

    expect(rpcMock).toHaveBeenCalledWith('create_guest_token');
    expect(result.current.guestId).toBe('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
  });

  it('getSessionData returns shape expected by checkout after RPC success', async () => {
    rpcMock.mockResolvedValue({
      data: {
        guest_id: 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',
        signature: SIGNED,
      },
      error: null,
    });

    const { result } = renderHook(() => useGuestSession(), { wrapper });

    await waitFor(() => expect(result.current.isInitialized).toBe(true));

    const data = result.current.getSessionData();
    expect(data).toEqual({
      guest_id: 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',
      device_type: 'desktop',
      os: expect.any(String),
      browser: expect.any(String),
    });
  });
});
