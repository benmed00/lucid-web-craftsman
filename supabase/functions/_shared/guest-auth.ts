/**
 * Guest identity for edge functions.
 * A guest id from the `x-guest-id` header is only trusted when it comes with a
 * valid, unexpired server signature (`x-guest-signature`), checked by the
 * database (`validate_guest_token`). An id without a valid signature is ignored.
 */
// deno-lint-ignore no-explicit-any
type ServiceClient = any;

export async function getVerifiedGuestId(
  req: Request,
  service: ServiceClient
): Promise<string | null> {
  const guestId = req.headers.get('x-guest-id')?.trim() || null;
  const signature = req.headers.get('x-guest-signature')?.trim() || null;
  if (!guestId || !signature || guestId.length > 100 || signature.length > 200) {
    return null;
  }
  try {
    const { data, error } = await service.rpc('validate_guest_token', {
      _guest_id: guestId,
      _signature: signature,
    });
    return !error && data === true ? guestId : null;
  } catch {
    return null;
  }
}
