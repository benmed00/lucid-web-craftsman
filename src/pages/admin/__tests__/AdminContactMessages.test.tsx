import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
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
import AdminContactMessages from '@/pages/admin/AdminContactMessages';
import type {
  ContactMessageDetail,
  ContactMessageListItem,
} from '@/services/adminContactMessagesApi';
import {
  fetchContactMessageDetails,
  fetchMaskedContactMessages,
  updateContactMessageStatus,
} from '@/services/adminContactMessagesApi';

const { useAuth } = vi.hoisted(() => ({ useAuth: vi.fn() }));

vi.mock('@/context/AuthContext', () => ({ useAuth }));
vi.mock('@/services/adminContactMessagesApi', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/services/adminContactMessagesApi')>();
  return {
    ...actual,
    fetchContactMessageDetails: vi.fn(),
    fetchMaskedContactMessages: vi.fn(),
    updateContactMessageStatus: vi.fn(),
  };
});
vi.mock('@/lib/supabaseErrorHandler', () => ({
  handleSupabaseError: vi.fn(),
}));

const message: ContactMessageListItem = {
  id: '605d0ed6-d86c-4ebd-9270-583f695bfb08',
  first_name_masked: 'T***',
  last_name_masked: 'L******',
  masked_email: 'c********@example.com',
  masked_phone: null,
  company: null,
  subject: 'support',
  message_preview: 'Message de test TEST-CONTACT-20261207-2143…',
  status: 'new',
  created_at: '2026-12-07T21:43:02Z',
};

const detail: ContactMessageDetail = {
  id: message.id,
  first_name: 'Test',
  last_name: 'Lovable',
  email: 'contact-test@example.com',
  phone: null,
  company: null,
  subject: 'support',
  message:
    'Message de test TEST-CONTACT-20261207-2143 pour vérifier sa réception.',
  status: 'new',
  created_at: message.created_at,
  updated_at: message.created_at,
};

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

beforeEach(() => {
  vi.clearAllMocks();
  useAuth.mockReturnValue({ role: 'super_admin' });
  vi.mocked(fetchMaskedContactMessages).mockResolvedValue([message]);
  vi.mocked(fetchContactMessageDetails).mockResolvedValue(detail);
  vi.mocked(updateContactMessageStatus).mockResolvedValue(undefined);
});

afterEach(() => cleanup());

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

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AdminContactMessages />
    </QueryClientProvider>
  );
}

describe('AdminContactMessages', () => {
  it('affiche la liste masquée puis le détail du message de test', async () => {
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText('T*** L******')).toBeInTheDocument();
    expect(screen.getByText('c********@example.com')).toBeInTheDocument();
    expect(screen.queryByText(detail.email)).not.toBeInTheDocument();

    await user.click(
      await screen.findByRole('button', { name: /^Consulter le message/ })
    );

    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(detail.email);
    expect(
      within(dialog).getByText(/TEST-CONTACT-20261207-2143/)
    ).toBeInTheDocument();
    expect(fetchContactMessageDetails).toHaveBeenCalledWith(message.id);
  });

  it('recherche un message par sa référence et son statut', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(
      screen.getByRole('searchbox', { name: 'Rechercher' }),
      'référence introuvable'
    );
    expect(
      screen.getByText('Aucun message ne correspond à ces filtres')
    ).toBeInTheDocument();

    await user.clear(screen.getByRole('searchbox', { name: 'Rechercher' }));
    await user.type(
      screen.getByRole('searchbox', { name: 'Rechercher' }),
      'TEST-CONTACT-20261207-2143'
    );
    expect(await screen.findByText('T*** L******')).toBeInTheDocument();
  });

  it('permet au super-admin de marquer le message comme lu', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(
      await screen.findByRole('button', { name: /^Consulter le message/ })
    );
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(detail.email);

    const statusSelect = within(dialog).getByRole('combobox', {
      name: 'Statut du message',
    });
    fireEvent.keyDown(statusSelect, { key: 'Enter' });
    await user.click(await screen.findByRole('option', { name: 'Lu' }));

    await waitFor(() =>
      expect(updateContactMessageStatus).toHaveBeenCalledWith(
        message.id,
        'read'
      )
    );
  });

  it('ne propose pas la modification de statut à un admin simple', async () => {
    useAuth.mockReturnValue({ role: 'admin' });
    const user = userEvent.setup();
    renderPage();
    await user.click(
      await screen.findByRole('button', { name: /^Consulter le message/ })
    );
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(detail.email);

    expect(
      within(dialog).queryByRole('combobox', { name: 'Statut du message' })
    ).not.toBeInTheDocument();
    expect(within(dialog).getByText('Nouveau')).toBeInTheDocument();
  });
});
