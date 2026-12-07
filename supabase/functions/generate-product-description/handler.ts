import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { GatewayError } from 'npm:@lovable.dev/ai-gateway@0.1.22';
import { productDescriptionSchema } from './schema.ts';
import type { z } from 'npm:zod@3.23.8';

type ProductDetails = z.infer<typeof productDescriptionSchema>;
export interface DescriptionDependencies {
  authorize: (
    request: Request
  ) => Promise<'admin' | 'unauthorized' | 'forbidden'>;
  generate: (details: ProductDetails) => AsyncIterable<string>;
}

export function createDescriptionHandler(deps: DescriptionDependencies) {
  return async (request: Request): Promise<Response> => {
    const json = (error: string, status: number) =>
      new Response(JSON.stringify({ error }), {
        status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    if (request.method === 'OPTIONS')
      return new Response('ok', { headers: corsHeaders });
    if (request.method !== 'POST') return json('method_not_allowed', 405);
    try {
      const access = await deps.authorize(request);
      if (access !== 'admin')
        return json(access, access === 'unauthorized' ? 401 : 403);
      const body = await request.text();
      if (body.length > 16000) return json('invalid_input', 400);
      let input: unknown;
      try {
        input = JSON.parse(body);
      } catch {
        return json('invalid_input', 400);
      }
      const parsed = productDescriptionSchema.safeParse(input);
      if (!parsed.success) return json('invalid_input', 400);

      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          let connected = true;
          const send = (event: object) => {
            if (!connected) return;
            try {
              controller.enqueue(
                encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
              );
            } catch {
              connected = false;
            }
          };
          // Send headers immediately, including while the model is reasoning.
          send({ type: 'started' });
          try {
            let hasText = false;
            for await (const text of deps.generate(parsed.data)) {
              hasText ||= Boolean(text.trim());
              send({ type: 'delta', text });
            }
            send(
              hasText ? { type: 'done' } : { type: 'error', code: 'refused' }
            );
          } catch (error) {
            const code =
              error instanceof GatewayError
                ? error.code
                : error instanceof Error && error.message === 'refused'
                  ? 'refused'
                  : 'failed';
            if (error instanceof GatewayError) {
              console.error('Product description generation failed', {
                code: error.code,
                status: error.httpStatus,
                outcome: error.outcome,
                ids: error.ids,
              });
            }
            send({ type: 'error', code });
          } finally {
            if (connected) {
              try {
                controller.close();
              } catch {
                /* Consumer disconnected. */
              }
            }
          }
        },
      });
      return new Response(stream, {
        headers: {
          ...corsHeaders,
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-store',
        },
      });
    } catch {
      return json('failed', 500);
    }
  };
}
