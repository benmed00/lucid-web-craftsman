import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import OrderConfirmation from '../OrderConfirmation';
import '@/i18n';

const ORDER_ID = 'a33c9bd2-6a01-4c50-8f04-351280ab6271';

const mocks = vi.hoisted(() => ({
  clearCart: vi.fn(),
  navigate: vi.fn(),
  reconcilePayment: vi.fn(),
  verifyPaypalPayment: vi.fn(),
  requestOrderToken: vi.fn(),
  fetchOrderByToken: vi.fn(),
  downloadInvoice: vi.fn(),
}));

vi.mock('@/stores', () => ({
  useCart: () => ({ clearCart: mocks.clearCart }),
}));
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'customer-123' } }),
}));
vi.mock('@/components/PageFooter', () => ({ default: () => null }));
vi.mock('@/services/supabaseFunctionsApi', () => ({
  invokeReconcilePayment: mocks.reconcilePayment,
  invokeVerifyPaypalPayment: mocks.verifyPaypalPayment,
}));
vi.mock('@/lib/invoice/generateInvoice', () => ({
  requestOrderToken: mocks.requestOrderToken,
  requestInvoiceToken: vi.fn().mockResolvedValue('signed-invoice-token'),
  fetchOrderByToken: mocks.fetchOrderByToken,
  downloadInvoice: mocks.downloadInvoice,
}));
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => mocks.navigate };
});

function renderConfirmation() {
  return render(
    <MemoryRouter initialEntries={[`/order-confirmation?order_id=${ORDER_ID}`]}>
      <OrderConfirmation />
    </MemoryRouter>
  );
}

async function waitForConfirmation() {
  expect(
    await screen.findByRole('button', {
      name: /Télécharger la facture|Download invoice/i,
    })
  ).toBeInTheDocument();
}

beforeEach(() => {
  mocks.reconcilePayment.mockResolvedValue({});
  mocks.verifyPaypalPayment.mockResolvedValue({});
  mocks.requestOrderToken.mockResolvedValue('signed-order-token');
  mocks.fetchOrderByToken.mockResolvedValue({
    order: {
      id: ORDER_ID,
      created_at: '2026-12-07T10:00:00Z',
      amount: 4500,
      currency: 'EUR',
      payment_method: 'card',
      pricing_snapshot: null,
      metadata: null,
      shipping_address: null,
    },
    items: [
      {
        id: 'item-1',
        quantity: 1,
        unit_price: 45,
        total_price: 45,
        product_snapshot: { name: 'Chapeau en paille' },
      },
    ],
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});

describe('OrderConfirmation cart handling', () => {
  it('preserves the cart and stays on the page when viewing an old order', async () => {
    renderConfirmation();
    await waitForConfirmation();

    expect(mocks.clearCart).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(
      screen.queryByText(
        /Redirection vers vos commandes|Redirecting to your orders/i
      )
    ).not.toBeInTheDocument();
  });

  it('clears the cart only after a successful post-checkout confirmation', async () => {
    localStorage.setItem('checkout_payment_pending', 'true');
    renderConfirmation();

    expect(mocks.clearCart).not.toHaveBeenCalled();
    await waitForConfirmation();
    await waitFor(() => expect(mocks.clearCart).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem('checkout_payment_pending')).toBeNull();
  });
});
