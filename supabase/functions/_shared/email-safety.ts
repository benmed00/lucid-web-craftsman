/** Helpers shared by the email functions: safe HTML interpolation and log masking. */

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** "pauline@example.com" -> "p***@example.com" — for logs and API responses. */
export function maskEmail(value: unknown): string {
  const email = String(value ?? '');
  const at = email.lastIndexOf('@');
  if (at <= 0) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

/** Only http(s) links may be placed in an email href. */
export function safeHttpUrl(value: unknown): string | null {
  try {
    const u = new URL(String(value ?? ''));
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}
