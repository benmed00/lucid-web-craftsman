import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@/i18n';
import { ProductDescriptionGenerator } from '../ProductDescriptionGenerator';
import * as api from '@/services/productDescriptionApi';

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke: vi.fn() } },
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const product = {
  name: 'Panier',
  category: 'Sacs',
  material: 'Doum',
  artisan: 'Collectif Rif',
};

describe('ProductDescriptionGenerator', () => {
  it('requires product facts before calling the model', async () => {
    const generate = vi.spyOn(api, 'generateProductDescription');
    render(
      <ProductDescriptionGenerator
        product={{ name: 'Panier' }}
        onApply={vi.fn()}
      />
    );
    await userEvent.click(screen.getByRole('button'));
    expect(generate).not.toHaveBeenCalled();
  });
  it('applies edited output only after explicit approval', async () => {
    const user = userEvent.setup();
    const apply = vi.fn();
    const generate = vi
      .spyOn(api, 'generateProductDescription')
      .mockImplementation(async (_, onText) => {
        onText('Panier en doum.');
        return 'Panier en doum.';
      });
    render(<ProductDescriptionGenerator product={product} onApply={apply} />);
    await user.type(
      screen.getByLabelText('Technique de fabrication'),
      'Tressage manuel'
    );
    await user.click(screen.getByRole('button'));
    await screen.findByLabelText('Description proposée');
    expect(apply).not.toHaveBeenCalled();
    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        material: 'Doum',
        technique: 'Tressage manuel',
      }),
      expect.any(Function)
    );
    await user.clear(screen.getByLabelText('Description proposée'));
    await user.type(
      screen.getByLabelText('Description proposée'),
      'Panier tressé en doum.'
    );
    await user.click(
      screen.getByRole('button', { name: 'Utiliser cette description' })
    );
    expect(apply).toHaveBeenCalledExactlyOnceWith('Panier tressé en doum.');
  });
  it('locks generation and applying partial text while the call is pending', async () => {
    const user = userEvent.setup();
    let finish: ((value: string) => void) | undefined;
    vi.spyOn(api, 'generateProductDescription').mockImplementation(
      async (_, onText) => {
        onText('Début');
        return new Promise<string>((resolve) => {
          finish = resolve;
        });
      }
    );
    const busy = vi.fn();
    render(
      <ProductDescriptionGenerator
        product={product}
        onApply={vi.fn()}
        onBusyChange={busy}
      />
    );
    await user.click(screen.getByRole('button'));
    expect(
      screen.getByRole('button', { name: 'Utiliser cette description' })
    ).toBeDisabled();
    expect(screen.getByLabelText('Technique de fabrication')).toBeDisabled();
    expect(busy).toHaveBeenCalledWith(true);
    finish?.('Texte terminé');
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Utiliser cette description' })
      ).toBeEnabled()
    );
    expect(busy).toHaveBeenLastCalledWith(false);
  });
  it('never applies partial output after a failed generation', async () => {
    const user = userEvent.setup();
    const apply = vi.fn();
    vi.spyOn(api, 'generateProductDescription').mockImplementation(
      async (_, onText) => {
        onText('Début');
        throw new api.ProductDescriptionError('payment_required');
      }
    );
    render(<ProductDescriptionGenerator product={product} onApply={apply} />);
    await user.click(screen.getByRole('button'));
    expect(
      screen.getByRole('button', { name: 'Utiliser cette description' })
    ).toBeDisabled();
    expect(apply).not.toHaveBeenCalled();
  });
});
