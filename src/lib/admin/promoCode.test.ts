import { afterEach, describe, expect, it, vi } from 'vitest';

import { generatePromoCode } from './promoCode';

describe('generatePromoCode', () => {
  afterEach(() => vi.restoreAllMocks());

  it('produces 12 random characters from the unambiguous alphabet', () => {
    expect(generatePromoCode()).toMatch(
      /^PROMO-[A-HJ-NP-Z2-9]{6}-[A-HJ-NP-Z2-9]{6}$/
    );
  });

  it('uses the cryptographic generator, never Math.random', () => {
    const mathRandom = vi.spyOn(Math, 'random');
    const secure = vi.spyOn(crypto, 'getRandomValues');
    generatePromoCode();
    expect(secure).toHaveBeenCalledTimes(1);
    expect(mathRandom).not.toHaveBeenCalled();
  });

  it('does not repeat across many codes', () => {
    const codes = new Set(Array.from({ length: 500 }, generatePromoCode));
    expect(codes.size).toBe(500);
  });
});
