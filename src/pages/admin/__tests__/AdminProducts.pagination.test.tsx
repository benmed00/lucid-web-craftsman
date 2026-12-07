import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import AdminProducts from '@/pages/admin/AdminProducts';
import { ADMIN_PRODUCTS_QUERY_KEY } from '@/hooks/admin/useAdminProducts';
import type { Product } from '@/shared/interfaces/Iproduct.interface';
import '@/i18n';
import * as descriptionApi from '@/services/productDescriptionApi';
import { updateAdminProductReturnRow } from '@/services/adminProductsApi';

vi.mock('@/services/productService', () => ({
  ProductService: { getAllProducts: vi.fn() },
}));
vi.mock('@/services/adminProductsApi', () => ({
  updateAdminProductReturnRow: vi.fn(),
}));
vi.mock('@/hooks/useAuditLog', () => ({
  useAuditLog: () => ({ logAction: vi.fn() }),
}));
vi.mock('@/lib/supabaseErrorHandler', () => ({
  handleSupabaseError: vi.fn(),
}));
vi.mock('@/components/admin/ProductFormWithImages', () => ({
  ProductFormWithImages: () => null,
}));
vi.mock('@/components/admin/ProductImageManager', () => ({
  ProductImageManager: () => null,
}));

const products = Array.from({ length: 29 }, (_, index) => ({
  id: index + 1,
  name: `Product ${String(index + 1).padStart(2, '0')}`,
  category: index < 15 ? 'Chapeaux' : 'Sacs',
  price: 30,
  images: [],
  stock_quantity: 10,
  material: 'Doum',
  description: 'Description actuelle',
})) as Product[];

// Radix Select scrolls its focused option; jsdom has no scrolling API.
const scrollDescriptor = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'scrollIntoView'
);
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
afterAll(() => {
  if (scrollDescriptor) {
    Object.defineProperty(
      HTMLElement.prototype,
      'scrollIntoView',
      scrollDescriptor
    );
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  }
});

describe('AdminProducts generated description integration', () => {
  it('keeps the existing description until approval, then saves the approved text', async () => {
    const user = userEvent.setup();
    const proposed = 'Panier tressé en doum.';
    vi.spyOn(descriptionApi, 'generateProductDescription').mockImplementation(
      async (_, onText) => {
        onText(proposed);
        return proposed;
      }
    );
    vi.mocked(updateAdminProductReturnRow).mockResolvedValue({
      ...products[0],
      artisan_id: null,
      artisan_story: null,
      color: null,
      created_at: '2026-12-06T00:00:00Z',
      dimensions_cm: null,
      is_active: true,
      is_available: true,
      is_featured: false,
      is_new: false,
      material: 'Doum',
      min_stock_level: 5,
      rating_average: null,
      rating_count: 0,
      related_products: null,
      seo_description: null,
      seo_title: null,
      short_description: null,
      slug: null,
      stock_quantity: 10,
      updated_at: '2026-12-06T00:00:00Z',
      weight_grams: null,
      description: proposed,
    });
    renderProducts();
    await user.click(screen.getAllByRole('button', { name: 'Modifier' })[0]);
    const dialog = within(screen.getByRole('dialog'));
    await user.click(
      dialog.getByRole('button', { name: 'Générer une description avec l’IA' })
    );
    expect(dialog.getByLabelText('Description')).toHaveValue(
      'Description actuelle'
    );
    expect(updateAdminProductReturnRow).not.toHaveBeenCalled();
    await user.click(
      dialog.getByRole('button', { name: 'Utiliser cette description' })
    );
    expect(dialog.getByLabelText('Description')).toHaveValue(proposed);
    expect(updateAdminProductReturnRow).not.toHaveBeenCalled();
    await user.click(dialog.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() =>
      expect(updateAdminProductReturnRow).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ description: proposed })
      )
    );
  });
});

function renderProducts() {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  client.setQueryData(ADMIN_PRODUCTS_QUERY_KEY, products);
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AdminProducts />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function visibleProductNames() {
  return within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[1].textContent);
}

describe('AdminProducts controlled pagination', () => {
  it('renders only the current page, including the final partial page', async () => {
    const user = userEvent.setup();
    renderProducts();

    expect(visibleProductNames()).toEqual(
      products.slice(0, 12).map((p) => p.name)
    );
    await user.click(screen.getByText('2', { selector: 'a' }));
    expect(visibleProductNames()).toEqual(
      products.slice(12, 24).map((p) => p.name)
    );
    await user.click(screen.getByText('3', { selector: 'a' }));
    expect(visibleProductNames()).toEqual(
      products.slice(24).map((p) => p.name)
    );
    await user.click(screen.getByText('1', { selector: 'a' }));
    expect(visibleProductNames()).toEqual(
      products.slice(0, 12).map((p) => p.name)
    );
  });

  it('updates the visible slice when page size or filters change', async () => {
    const user = userEvent.setup();
    renderProducts();
    await user.click(screen.getByText('2', { selector: 'a' }));
    const pageSize = screen.getAllByRole('combobox')[1];
    fireEvent.keyDown(pageSize, { key: 'Enter' });
    await user.click(screen.getByRole('option', { name: '25' }));
    expect(visibleProductNames()).toEqual(
      products.slice(0, 25).map((p) => p.name)
    );

    await user.click(screen.getByText('2', { selector: 'a' }));
    expect(visibleProductNames()).toEqual(
      products.slice(25).map((p) => p.name)
    );
    await user.type(screen.getByRole('textbox'), 'Product 0');
    expect(visibleProductNames()).toEqual(
      products.slice(0, 9).map((p) => p.name)
    );
  });
});
