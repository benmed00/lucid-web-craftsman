/**
 * Promo codes are redeemable at checkout, so a generated code must not be
 * guessable: 12 characters from the browser's cryptographic generator
 * (about 60 bits), without look-alike characters.
 */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 symbols
const CODE_LENGTH = 12;

export function generatePromoCode(): string {
  const bytes = new Uint8Array(CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let code = '';
  for (const byte of bytes) code += ALPHABET[byte % ALPHABET.length];
  return `PROMO-${code.slice(0, 6)}-${code.slice(6)}`;
}
