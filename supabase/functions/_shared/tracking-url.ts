/**
 * Links placed in customer shipping e-mails must point to a parcel carrier.
 * Why: an e-mail from the store must never carry an arbitrary link.
 */
const CARRIER_HOSTS: readonly string[] = [
  'laposte.fr',
  'colissimo.fr',
  'chronopost.fr',
  'mondialrelay.fr',
  'mondialrelay.com',
  'relaiscolis.com',
  'colisprive.com',
  'colisprive.fr',
  'dhl.com',
  'dhl.fr',
  'dhl.de',
  'ups.com',
  'fedex.com',
  'tnt.com',
  'dpd.fr',
  'dpd.com',
  'dpdgroup.com',
  'gls-group.eu',
  'gls-group.com',
  'gls-france.com',
  'aramex.com',
  'poste.ma',
  'amana.ma',
  '17track.net',
];

export const TRACKING_URL_NOT_ALLOWED_MESSAGE =
  "Le lien de suivi doit être une adresse https d'un transporteur reconnu (La Poste, Colissimo, Chronopost, Mondial Relay, DHL, UPS, FedEx, DPD, GLS…).";

/** Returns the URL when it is an https link on a known carrier's site, else null. */
export function safeCarrierTrackingUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim() || value.length > 500) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  const known = CARRIER_HOSTS.some(
    (carrier) => host === carrier || host.endsWith(`.${carrier}`)
  );
  return known ? url.toString() : null;
}
