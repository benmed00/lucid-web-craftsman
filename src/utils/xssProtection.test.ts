import { describe, expect, it } from 'vitest';
import { sanitizeHtmlContent } from './xssProtection';

describe('sanitizeHtmlContent', () => {
  it('preserves product detail and care lists', async () => {
    const sanitized = await sanitizeHtmlContent(
      '<p>Chapeau tressé main</p><ul><li>Doum naturel</li><li>Deux jours de fabrication</li></ul>'
    );

    expect(sanitized).toBe(
      '<p>Chapeau tressé main</p><ul><li>Doum naturel</li><li>Deux jours de fabrication</li></ul>'
    );
  });

  it('still removes scripts and unsafe attributes from list items', async () => {
    const sanitized = await sanitizeHtmlContent(
      '<ul><li onclick="alert(1)">Entretien<script>alert(1)</script></li></ul>'
    );

    expect(sanitized).toBe('<ul><li>Entretien</li></ul>');
  });
});
