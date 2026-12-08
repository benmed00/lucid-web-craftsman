import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import OrderHistory from '../OrderHistory';
import { fetchCustomerOrdersDetailed } from '@/services/orderService';
import '@/i18n';

const auth = vi.hoisted(() => ({
  user: null as null | { id: string },
  isLoading: false,
}));
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('@/services/orderService', () => ({
  fetchCustomerOrdersDetailed: vi.fn(),
}));
vi.mock('@/components/PageFooter', () => ({ default: () => null }));
vi.mock('@/components/seo/SEOHelmet', () => ({ default: () => null }));
vi.mock('@/stores/currencyStore', () => ({
  useCurrency: () => ({ formatPrice: (value: number) => `${value} €` }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  auth.user = null;
});
function ConfirmationDestination() {
  const location = useLocation();
  return <p>{new URLSearchParams(location.search).get('order_id')}</p>;
}
function openOrders() {
  render(
    <MemoryRouter initialEntries={['/orders']}>
      <Routes>
        <Route path="/orders" element={<OrderHistory />} />
        <Route
          path="/order-confirmation"
          element={<ConfirmationDestination />}
        />
      </Routes>
    </MemoryRouter>
  );
}
describe('Customer order confirmation navigation', () => {
  it('opens the confirmation for the selected customer order', async () => {
    auth.user = { id: 'customer-123' };
    const id = 'a33c9bd2-6a01-4c50-8f04-351280ab6271';
    vi.mocked(fetchCustomerOrdersDetailed).mockResolvedValue([
      {
        id,
        status: 'shipped',
        created_at: '2026-12-07T10:00:00Z',
        amount: 4500,
        order_items: [],
        order_status_history: [],
      },
    ] as unknown as Awaited<ReturnType<typeof fetchCustomerOrdersDetailed>>);
    openOrders();
    await waitFor(() =>
      expect(fetchCustomerOrdersDetailed).toHaveBeenCalledWith('customer-123')
    );
    fireEvent.click(
      await screen.findByRole('link', {
        name: /Voir la confirmation|View confirmation/,
      })
    );
    expect(await screen.findByText(id)).toBeInTheDocument();
  });
  it.each([
    ['payment_pending', /En attente de paiement :|Awaiting payment:/],
    ['validation_in_progress', /En attente de validation|Awaiting validation/],
    ['in_transit', /En attente de livraison|Awaiting delivery/],
    ['cancelled', /Votre commande est annulée|Your order is cancelled/],
  ])(
    'explains %s directly without a broken confirmation link',
    async (order_status, reason) => {
      auth.user = { id: 'customer-123' };
      vi.mocked(fetchCustomerOrdersDetailed).mockResolvedValue([
        {
          id: 'past-order',
          status: 'pending',
          order_status,
          created_at: '2026-12-07T10:00:00Z',
          amount: 4500,
          order_items: [],
          order_status_history: [],
        },
      ] as unknown as Awaited<ReturnType<typeof fetchCustomerOrdersDetailed>>);
      openOrders();
      expect(await screen.findByText(reason)).toBeInTheDocument();
      expect(
        screen.queryByRole('link', {
          name: /Voir la confirmation|View confirmation/,
        })
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /Voir le détail|View Details/ })
      ).toBeInTheDocument();
    }
  );
  it('does not request any customer orders without a signed-in user', async () => {
    openOrders();
    await screen.findByRole('button', { name: /Se connecter|Sign in/ });
    expect(fetchCustomerOrdersDetailed).not.toHaveBeenCalled();
  });
});
