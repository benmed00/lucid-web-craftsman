import { describe, expect, it, vi } from 'vitest';
import { readProductDescriptionStream } from './productDescriptionApi';

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke: vi.fn() } },
}));

function response(events: object[], chunkSize = 5, newline = '\n') {
  const bytes = new TextEncoder().encode(
    events
      .map((event) => `data: ${JSON.stringify(event)}${newline}${newline}`)
      .join('')
  );
  return new Response(
    new ReadableStream({
      start(controller) {
        for (let index = 0; index < bytes.length; index += chunkSize)
          controller.enqueue(bytes.slice(index, index + chunkSize));
        controller.close();
      },
    })
  );
}

describe('product description stream', () => {
  it('preserves French characters across byte boundaries and waits for completion', async () => {
    const update = vi.fn();
    const result = await readProductDescriptionStream(
      response(
        [
          { type: 'started' },
          { type: 'delta', text: 'Tressé ' },
          { type: 'delta', text: 'à la main.' },
          { type: 'done' },
        ],
        1
      ),
      update
    );
    expect(result).toBe('Tressé à la main.');
    expect(update).toHaveBeenLastCalledWith('Tressé à la main.');
  });
  it('supports split CRLF frames', async () => {
    expect(
      await readProductDescriptionStream(
        response(
          [{ type: 'delta', text: 'Doum' }, { type: 'done' }],
          1,
          '\r\n'
        ),
        vi.fn()
      )
    ).toBe('Doum');
  });
  it('rejects an incomplete stream without losing partial text', async () => {
    const update = vi.fn();
    await expect(
      readProductDescriptionStream(
        response([{ type: 'delta', text: 'Début' }]),
        update
      )
    ).rejects.toMatchObject({ code: 'incomplete' });
    expect(update).toHaveBeenCalledWith('Début');
  });
  it('surfaces credit failures rather than accepting partial output', async () => {
    await expect(
      readProductDescriptionStream(
        response([
          { type: 'delta', text: 'Début' },
          { type: 'error', code: 'payment_required' },
        ]),
        vi.fn()
      )
    ).rejects.toMatchObject({ code: 'payment_required' });
  });
});
