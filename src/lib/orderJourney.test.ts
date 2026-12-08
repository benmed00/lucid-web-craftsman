import { describe, expect, it } from 'vitest';
import { buildOrderJourney } from './orderJourney';

const created_at = '2026-12-07T23:23:57Z';
const done = (order: Parameters<typeof buildOrderJourney>[0]) =>
  buildOrderJourney(order)
    .steps.filter((s) => s.state === 'done')
    .map((s) => s.id);

describe('buildOrderJourney', () => {
  it('follows the admin steps: validated, preparing, shipped, delivered', () => {
    expect(done({ order_status: 'paid', created_at })).toEqual(['received']);
    expect(done({ order_status: 'validated', created_at })).toEqual([
      'received',
      'validated',
    ]);
    expect(done({ order_status: 'preparing', created_at })).toEqual([
      'received',
      'validated',
      'preparing',
    ]);
    expect(done({ order_status: 'shipped', created_at })).toHaveLength(4);
    expect(done({ order_status: 'delivered', created_at })).toHaveLength(5);
  });

  it('dates each step from the recorded status changes', () => {
    const journey = buildOrderJourney({
      order_status: 'validated',
      created_at,
      history: [{ status: 'validated', at: '2026-12-07T23:30:16Z' }],
    });
    expect(journey.steps[0].at).toBe(created_at);
    expect(journey.steps[1].at).toBe('2026-12-07T23:30:16Z');
    expect(journey.steps[2].at).toBeNull();
    expect(journey.offTrack).toBe(false);
  });

  it('keeps the steps reached before a cancellation and flags it', () => {
    const journey = buildOrderJourney({
      order_status: 'cancelled',
      created_at,
      history: [
        { status: 'validated', at: '2026-12-08T10:00:00Z' },
        { status: 'cancelled', at: '2026-12-08T11:00:00Z' },
      ],
    });
    expect(journey.offTrack).toBe(true);
    expect(journey.steps.map((s) => s.state)).toEqual([
      'done',
      'done',
      'upcoming',
      'upcoming',
      'upcoming',
    ]);
  });
});
