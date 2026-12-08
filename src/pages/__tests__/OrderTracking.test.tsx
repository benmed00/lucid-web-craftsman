import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HelmetProvider } from 'react-helmet-async';
import OrderTracking from '../OrderTracking';
import { trackOrder } from '@/services/orderTrackingApi';

vi.mock('@/services/orderTrackingApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/orderTrackingApi')>()),
  trackOrder: vi.fn(),
}));
vi.mock('@/components/PageFooter', () => ({ default: () => null }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, string>) =>
      vars ? `${key}:${Object.values(vars).join(',')}` : key,
    i18n: { language: 'fr' },
  }),
}));

const order = {
  reference: '006FB793',
  created_at: '2026-12-07T23:23:57Z',
  status: 'validated',
  order_status: 'validated',
  payment_method: 'cod' as const,
  total_minor: 3150,
  currency: 'eur',
  items: [{ name: 'Cabas', quantity: 1 }],
  tracking: null,
  estimated_delivery: null,
  delivered_at: null,
  history: [{ status: 'validated', at: '2026-12-07T23:30:16Z' }],
};

function renderPage(url = '/suivi-commande') {
  return render(
    <HelmetProvider>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={[url]}>
          <OrderTracking />
        </MemoryRouter>
      </QueryClientProvider>
    </HelmetProvider>
  );
}

describe('OrderTracking', () => {
  beforeEach(() => vi.mocked(trackOrder).mockReset());

  it('shows the journey for a matching reference and email', async () => {
    vi.mocked(trackOrder).mockResolvedValue(order);
    renderPage();
    await userEvent.type(
      screen.getByLabelText('orderTracking.referenceLabel'),
      '006FB793'
    );
    await userEvent.type(
      screen.getByLabelText('orderTracking.emailLabel'),
      'client@example.com'
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'orderTracking.submit' })
    );

    expect(
      await screen.findByText('orderTracking.orderTitle:006FB793')
    ).toBeInTheDocument();
    expect(trackOrder).toHaveBeenCalledWith({
      reference: '006FB793',
      email: 'client@example.com',
    });
    expect(screen.getByText('orders.progress.validated')).toBeInTheDocument();
    expect(
      screen.getByText(/orders\.progress\.paymentDueOnDelivery/)
    ).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').slice(0, 5)).toHaveLength(5);
  });

  it('explains when nothing matches, without showing an order', async () => {
    vi.mocked(trackOrder).mockResolvedValue(null);
    renderPage();
    await userEvent.type(
      screen.getByLabelText('orderTracking.referenceLabel'),
      'AAAAAAAA'
    );
    await userEvent.type(
      screen.getByLabelText('orderTracking.emailLabel'),
      'client@example.com'
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'orderTracking.submit' })
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'orderTracking.notFound'
    );
    expect(screen.queryByText(/orderTracking\.orderTitle/)).toBeNull();
  });

  it('loads an owned order directly from the history link', async () => {
    vi.mocked(trackOrder).mockResolvedValue(order);
    renderPage('/suivi-commande?order_id=42b96dcd-d43d-4bbb-a547-e0bd006fb793');
    await waitFor(() =>
      expect(trackOrder).toHaveBeenCalledWith({
        order_id: '42b96dcd-d43d-4bbb-a547-e0bd006fb793',
      })
    );
    expect(
      await screen.findByText('orderTracking.orderTitle:006FB793')
    ).toBeInTheDocument();
  });
});
