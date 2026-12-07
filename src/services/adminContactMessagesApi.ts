import { supabase } from '@/integrations/supabase/client';
import type { Database, Json } from '@/integrations/supabase/types';

export const CONTACT_MESSAGE_STATUSES = [
  'new',
  'read',
  'replied',
  'resolved',
] as const;

export type ContactMessageStatus = (typeof CONTACT_MESSAGE_STATUSES)[number];

type MaskedContactMessageRow =
  Database['public']['Functions']['get_masked_contact_messages']['Returns'][number];

export interface ContactMessageListItem
  extends Omit<MaskedContactMessageRow, 'status'> {
  status: string | null;
}

export interface ContactMessageDetail {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  company: string | null;
  subject: string;
  message: string;
  status: string | null;
  created_at: string | null;
  updated_at: string | null;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertMessageId(messageId: string) {
  if (!UUID_PATTERN.test(messageId)) {
    throw new Error('Identifiant de message invalide');
  }
}

function isRecord(value: Json): value is { [key: string]: Json } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredString(record: { [key: string]: Json }, key: string): string {
  const value = record[key];
  if (typeof value !== 'string') {
    throw new Error(`Réponse de message invalide : ${key} manquant`);
  }
  return value;
}

function optionalString(
  record: { [key: string]: Json },
  key: string
): string | null {
  const value = record[key];
  return typeof value === 'string' ? value : null;
}

function parseContactMessageDetail(data: Json): ContactMessageDetail {
  if (!isRecord(data)) {
    throw new Error('Réponse de message invalide');
  }

  return {
    id: requiredString(data, 'id'),
    first_name: requiredString(data, 'first_name'),
    last_name: requiredString(data, 'last_name'),
    email: requiredString(data, 'email'),
    phone: optionalString(data, 'phone'),
    company: optionalString(data, 'company'),
    subject: requiredString(data, 'subject'),
    message: requiredString(data, 'message'),
    status: optionalString(data, 'status'),
    created_at: optionalString(data, 'created_at'),
    updated_at: optionalString(data, 'updated_at'),
  };
}

/** Liste limitée et masquée : aucune coordonnée complète n'est chargée au départ. */
export async function fetchMaskedContactMessages(
  limit = 100,
  offset = 0
): Promise<ContactMessageListItem[]> {
  const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
  const safeOffset = Math.max(0, Math.trunc(offset));
  const { data, error } = await supabase.rpc('get_masked_contact_messages', {
    limit_count: safeLimit,
    offset_count: safeOffset,
  });

  if (error) throw error;
  return (data ?? []) as ContactMessageListItem[];
}

/** Le serveur vérifie le rôle admin et journalise chaque consultation complète. */
export async function fetchContactMessageDetails(
  messageId: string
): Promise<ContactMessageDetail> {
  assertMessageId(messageId);
  const { data, error } = await supabase.rpc('get_contact_message_details', {
    message_id: messageId,
  });

  if (error) throw error;
  return parseContactMessageDetail(data);
}

/** La politique RLS de la table réserve cette mutation aux super-admins. */
export async function updateContactMessageStatus(
  messageId: string,
  status: ContactMessageStatus
): Promise<void> {
  assertMessageId(messageId);
  if (!CONTACT_MESSAGE_STATUSES.includes(status)) {
    throw new Error('Statut de message invalide');
  }

  const { data, error } = await supabase
    .from('contact_messages')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', messageId)
    .select('id,status')
    .maybeSingle();

  if (error) throw error;
  if (!data)
    throw new Error('Message introuvable ou modification non autorisée');
}
