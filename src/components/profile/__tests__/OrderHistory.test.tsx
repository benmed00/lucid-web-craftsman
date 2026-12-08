import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { User } from '@supabase/supabase-js';
import { OrderHistory } from '../OrderHistory';
import { fetchCustomerOrdersDetailed } from '@/services/orderService';
import '@/i18n';

vi.mock('@/services/orderService', () => ({
  fetchCustomerOrdersDetailed: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it.each([
  ['payment_pending', /En attente de paiement :|Awaiting payment:/, false],
  [
    'validation_in_progress',
    /En attente de validation :|Awaiting validation:/,
    false,
  ],
  ['in_transit', /En attente de livraison :|Awaiting delivery:/, false],
  ['shipped', /En attente de livraison :|Awaiting delivery:/, true],
])(
  'profile history explains %s and only offers accessible confirmations',
  async (order_status, reason, accessible) => {
    vi.mocked(fetchCustomerOrdersDetailed).mockResolvedValue([
      {
        id: 'profile-order',
        status: 'pending',
        order_status,
        amount: 4500,
        created_at: '2026-12-07T10:00:00Z',
        order_items: [],
        order_status_history: [],
      },
    ] as unknown as Awaited<ReturnType<typeof fetchCustomerOrdersDetailed>>);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <OrderHistory user={{ id: 'customer-123' } as User} />
        </QueryClientProvider>
      </MemoryRouter>
    );
    expect(await screen.findByText(reason)).toBeInTheDocument();
    const link = screen.queryByRole('link', {
      name: /Voir la confirmation|View confirmation/,
    });
    if (accessible)
      expect(link).toHaveAttribute(
        'href',
        '/order-confirmation?order_id=profile-order'
      );
    else expect(link).not.toBeInTheDocument();
    client.clear();
  }
);
