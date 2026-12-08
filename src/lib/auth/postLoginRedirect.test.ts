import { describe, expect, it } from 'vitest';
import { getPostLoginRedirect } from './postLoginRedirect';

describe('getPostLoginRedirect', () => {
  it('sends the customer to their orders when the link asks for it', () => {
    expect(getPostLoginRedirect('?redirect=/orders')).toBe('/orders');
    expect(getPostLoginRedirect('?redirect=%2Fprofile%23orders')).toBe(
      '/profile#orders'
    );
  });

  it('falls back to the home page without a target', () => {
    expect(getPostLoginRedirect('')).toBe('/');
  });

  it('refuses targets outside the shop', () => {
    for (const bad of [
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      'orders',
      '/auth',
      '/auth?redirect=/auth',
    ]) {
      expect(getPostLoginRedirect(`?redirect=${encodeURIComponent(bad)}`)).toBe(
        '/'
      );
    }
  });
});
