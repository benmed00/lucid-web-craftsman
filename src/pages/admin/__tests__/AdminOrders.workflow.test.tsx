import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import AdminOrders from '@/pages/admin/AdminOrders';
import {
  fetchAdminOrdersFiltered,
  rpcUpdateOrderStatus,
  updateOrderCustomerLink,
} from '@/services/adminOrdersApi';

vi.mock('@/services/adminOrdersApi', () => ({
  fetchAdminOrdersFiltered: vi.fn(),
  fetchOrderStatsProjectionRows: vi.fn(),
  rpcUpdateOrderStatus: vi.fn(),
  updateOrderCustomerLink: vi.fn(),
  subscribeOrdersTableUpdates: vi.fn(() => () => {}),
}));
vi.mock('@/services/adminOrderUiApi', () => ({
  fetchProfilesIdFullNameOrdered: vi.fn(async () => [
    { id: 'user-1', full_name: 'Pauline Martin' },
    { id: 'user-2', full_name: 'Thomas Roy' },
  ]),
}));
vi.mock('@/services/adminCustomersApi', () => ({
  rpcGetUserEmailsForAdmin: vi.fn(async () => ({
    data: [
      { user_id: 'user-1', email: 'pauline@example.com' },
      { user_id: 'user-2', email: 'thomas@example.com' },
    ],
    error: null,
  })),
}));
vi.mock('@/services/profileApi', () => ({
  fetchAuthUserOrNull: vi.fn(async () => ({ id: 'admin-1' })),
}));
vi.mock('@/lib/supabaseErrorHandler', () => ({
  handleSupabaseError: vi.fn(),
}));
vi.mock('@/components/admin/orders/OrderStatsCards', () => ({
  OrderStatsCards: () => null,
  AttentionBanner: () => null,
}));
vi.mock('@/components/admin/orders/OrderAnomaliesList', () => ({
  OrderAnomaliesList: () => null,
}));
vi.mock('@/components/admin/orders/CheckoutSessionsTab', () => ({
  CheckoutSessionsTab: () => null,
}));
vi.mock('@/components/admin/orders/OrderDetailsPanel', () => ({
  OrderDetailsPanel: () => <div>Détails ouverts</div>,
}));
vi.mock('@/components/admin/orders/OrderEmailActions', () => ({
  OrderEmailActions: () => null,
}));
vi.mock('@/components/admin/AddOrderDialog', () => ({
  AddOrderDialog: () => null,
}));
vi.mock('@/components/admin/ManualTestOrderStatus', () => ({
  ManualTestOrderStatus: () => null,
}));

const baseOrder = {
  amount: 3150,
  currency: 'eur',
  created_at: '2026-12-01T10:00:00Z',
  has_anomaly: false,
  requires_attention: false,
  order_items: [],
};

const orders = [
  {
    ...baseOrder,
    id: 'aaaaaaaa-0000-0000-0000-000000000001',
    user_id: 'user-1',
    order_status: 'paid',
    shipping_address: null,
  },
  {
    ...baseOrder,
    id: 'bbbbbbbb-0000-0000-0000-000000000002',
    user_id: null,
    order_status: 'validated',
    shipping_address: {
      first_name: 'Thomas',
      last_name: 'Roy',
      email: 'Thomas@example.com',
    },
  },
  {
    ...baseOrder,
    id: 'cccccccc-0000-0000-0000-000000000003',
    user_id: 'user-1',
    order_status: 'cancelled',
    shipping_address: null,
  },
];

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AdminOrders />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('AdminOrders workflow', () => {
  beforeEach(() => {
    vi.mocked(fetchAdminOrdersFiltered).mockResolvedValue(orders as never);
    vi.mocked(rpcUpdateOrderStatus).mockResolvedValue({
      data: {
        success: true,
        order_id: orders[0].id,
        old_status: 'paid',
        new_status: 'validated',
      },
      error: null,
    } as never);
    vi.mocked(updateOrderCustomerLink).mockResolvedValue({
      id: orders[1].id,
      user_id: 'user-2',
    });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows the customer of each order and marks orders without an account', async () => {
    renderPage();
    const linkedRow = (await screen.findByText('AAAAAAAA')).closest('tr')!;
    expect(
      await within(linkedRow).findByText('Pauline Martin')
    ).toBeInTheDocument();
    expect(within(linkedRow).queryByText('Sans compte')).toBeNull();

    const guestRow = screen.getByText('BBBBBBBB').closest('tr')!;
    expect(within(guestRow).getByText('Thomas Roy')).toBeInTheDocument();
    expect(within(guestRow).getByText('Sans compte')).toBeInTheDocument();
  });

  it('offers only the next step of each order', async () => {
    renderPage();
    const paidRow = (await screen.findByText('AAAAAAAA')).closest('tr')!;
    expect(
      within(paidRow).getByRole('button', { name: /^Valider la commande/ })
    ).toBeInTheDocument();
    const validatedRow = screen.getByText('BBBBBBBB').closest('tr')!;
    expect(
      within(validatedRow).getByRole('button', {
        name: /^Préparer la commande/,
      })
    ).toBeInTheDocument();
    const cancelledRow = screen.getByText('CCCCCCCC').closest('tr')!;
    expect(
      within(cancelledRow).queryByRole('button', { name: /la commande/ })
    ).toBeNull();
  });

  it('validates an order only after confirmation, without opening its details', async () => {
    const user = userEvent.setup();
    renderPage();
    const paidRow = (await screen.findByText('AAAAAAAA')).closest('tr')!;
    await user.click(
      within(paidRow).getByRole('button', { name: /^Valider la commande/ })
    );
    expect(rpcUpdateOrderStatus).not.toHaveBeenCalled();
    expect(screen.queryByText('Détails ouverts')).toBeNull();

    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Valider' }));

    expect(rpcUpdateOrderStatus).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: orders[0].id, newStatus: 'validated' })
    );
  });

  it('attaches a guest order to the account with the same email', async () => {
    const user = userEvent.setup();
    renderPage();
    const guestRow = (await screen.findByText('BBBBBBBB')).closest('tr')!;
    await user.click(
      within(guestRow).getByRole('button', { name: /^Rattacher la commande/ })
    );

    const dialog = await screen.findByRole('dialog');
    const suggested = await within(dialog).findByRole('radio', {
      name: /Thomas Roy/,
    });
    expect(suggested).toHaveAttribute('aria-checked', 'true');
    await user.click(within(dialog).getByRole('button', { name: 'Rattacher' }));

    expect(updateOrderCustomerLink).toHaveBeenCalledWith(
      orders[1].id,
      'user-2'
    );
  });

  it('filters the list by status group', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('AAAAAAAA');
    await user.click(screen.getByRole('button', { name: /^À préparer/ }));
    expect(fetchAdminOrdersFiltered).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: ['validated'] })
    );
  });
});
