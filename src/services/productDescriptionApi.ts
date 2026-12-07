import { z } from 'zod';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

const detail = z.string().trim().max(2000).default('');
export const productDescriptionInputSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    category: z.string().trim().min(1).max(100),
    material: z.string().trim().min(1).max(300),
    artisan: detail,
    color: detail,
    dimensions: detail,
    technique: detail,
    origin: detail,
    productionTime: detail,
    care: detail,
    facts: detail,
  })
  .strict();
export type ProductDescriptionInput = z.infer<
  typeof productDescriptionInputSchema
>;

export class ProductDescriptionError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

const eventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('started') }),
  z.object({ type: z.literal('delta'), text: z.string() }),
  z.object({ type: z.literal('done') }),
  z.object({ type: z.literal('error'), code: z.string() }),
]);

export async function readProductDescriptionStream(
  response: Response,
  onText: (text: string) => void
) {
  if (!response.body) throw new ProductDescriptionError('failed');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let completed = false;
  const consume = () => {
    let boundary: number;
    while ((boundary = buffer.indexOf('\n\n')) >= 0) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const data = frame
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n');
      if (!data) continue;
      const event = eventSchema.parse(JSON.parse(data));
      if (event.type === 'error') throw new ProductDescriptionError(event.code);
      if (event.type === 'done') completed = true;
      if (event.type === 'delta') {
        text += event.text;
        onText(text);
      }
    }
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer = (buffer + decoder.decode(value, { stream: !done })).replace(
        /\r\n/g,
        '\n'
      );
      consume();
      if (done) break;
    }
    if (!completed || !text.trim())
      throw new ProductDescriptionError('incomplete');
    return text;
  } finally {
    reader.releaseLock();
  }
}

export async function generateProductDescription(
  input: ProductDescriptionInput,
  onText: (text: string) => void
) {
  const body = productDescriptionInputSchema.parse(input);
  const { data, error } = await supabase.functions.invoke<Response>(
    'generate-product-description',
    { body }
  );
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const status = error.context.status;
      throw new ProductDescriptionError(
        status === 401
          ? 'unauthorized'
          : status === 403
            ? 'forbidden'
            : 'failed'
      );
    }
    throw new ProductDescriptionError('failed');
  }
  if (!(data instanceof Response)) throw new ProductDescriptionError('failed');
  return readProductDescriptionStream(data, onText);
}
