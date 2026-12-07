/**
 * Caller check for functions that must only be run by the store's own
 * automation (service-role bearer) or by a signed-in, active admin.
 */
import { createClient } from 'npm:@supabase/supabase-js@2';

export type AdminAuthResult =
  | { ok: true; actor: 'service' | 'admin'; userId?: string }
  | { ok: false; status: 401 | 403 };

export async function requireAdminOrService(
  req: Request
): Promise<AdminAuthResult> {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ') || !url || !serviceKey) {
    return { ok: false, status: 401 };
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return { ok: false, status: 401 };
  if (token === serviceKey) return { ok: true, actor: 'service' };

  const service = createClient(url, serviceKey, {
    auth: { persistSession: false },
  });
  const { data, error } = await service.auth.getUser(token);
  if (error || !data?.user) return { ok: false, status: 401 };

  const { data: isAdmin, error: roleError } = await service.rpc(
    'is_user_admin',
    { _user_id: data.user.id }
  );
  if (roleError || isAdmin !== true) return { ok: false, status: 403 };
  return { ok: true, actor: 'admin', userId: data.user.id };
}
