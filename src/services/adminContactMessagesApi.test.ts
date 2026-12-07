import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc, from, maybeSingle, update, select, eq } = vi.hoisted(() => {
  const maybeSingle = vi.fn();
  const eq = vi.fn();
  const select = vi.fn(() => ({ maybeSingle }));
  const update = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ update, select }));
  eq.mockReturnValue({ select });
  return { rpc: vi.fn(), from, maybeSingle, update, select, eq };
});

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { rpc, from },
}));

import {
  fetchContactMessageDetails,
  fetchMaskedContactMessages,
  updateContactMessageStatus,
} from '@/services/adminContactMessagesApi';

const MESSAGE_ID = '605d0ed6-d86c-4ebd-9270-583f695bfb08';

beforeEach(() => {
  vi.clearAllMocks();
  eq.mockReturnValue({ select });
  select.mockReturnValue({ maybeSingle });
  update.mockReturnValue({ eq });
  from.mockReturnValue({ update, select });
});

describe('adminContactMessagesApi', () => {
  it('charge uniquement la liste masquée et borne la pagination', async () => {
    rpc.mockResolvedValue({ data: [], error: null });

    await fetchMaskedContactMessages(500, -20);

    expect(rpc).toHaveBeenCalledWith('get_masked_contact_messages', {
      limit_count: 100,
      offset_count: 0,
    });
    expect(rpc).not.toHaveBeenCalledWith(
      'get_contact_messages_secure',
      expect.anything()
    );
  });

  it('ne demande le message complet que pour un identifiant valide', async () => {
    rpc.mockResolvedValue({
      data: {
        id: MESSAGE_ID,
        first_name: 'Test',
        last_name: 'Lovable',
        email: 'contact-test@example.com',
        phone: null,
        company: null,
        subject: 'support',
        message: 'TEST-CONTACT-20261207-2143',
        status: 'new',
        created_at: '2026-12-07T21:43:02Z',
        updated_at: '2026-12-07T21:43:02Z',
        ip_address: 'not exposed by the parser',
        user_agent: 'not exposed by the parser',
      },
      error: null,
    });

    const detail = await fetchContactMessageDetails(MESSAGE_ID);

    expect(rpc).toHaveBeenCalledWith('get_contact_message_details', {
      message_id: MESSAGE_ID,
    });
    expect(detail.message).toBe('TEST-CONTACT-20261207-2143');
    expect(detail).not.toHaveProperty('ip_address');
    expect(detail).not.toHaveProperty('user_agent');
    await expect(fetchContactMessageDetails('not-a-uuid')).rejects.toThrow(
      'Identifiant de message invalide'
    );
  });

  it('accepte seulement les quatre statuts prévus', async () => {
    maybeSingle.mockResolvedValue({
      data: { id: MESSAGE_ID, status: 'read' },
      error: null,
    });

    await updateContactMessageStatus(MESSAGE_ID, 'read');

    expect(from).toHaveBeenCalledWith('contact_messages');
    expect(update).toHaveBeenCalledWith({
      status: 'read',
      updated_at: expect.any(String),
    });
    expect(eq).toHaveBeenCalledWith('id', MESSAGE_ID);
    await expect(
      updateContactMessageStatus(MESSAGE_ID, 'deleted' as unknown as 'read')
    ).rejects.toThrow('Statut de message invalide');
  });

  it('signale une mutation qui ne touche aucune ligne', async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null });

    await expect(
      updateContactMessageStatus(MESSAGE_ID, 'resolved')
    ).rejects.toThrow('Message introuvable ou modification non autorisée');
  });
});
