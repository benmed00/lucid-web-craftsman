import type {} from '../_shared/ai-gateway/models.d.ts';
import { streamResponse } from 'npm:@lovable.dev/ai-gateway@0.1.22';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createDescriptionHandler } from './handler.ts';
import {
  descriptionInstructions,
  isProductDescriptionAdmin,
} from './schema.ts';

Deno.serve(
  createDescriptionHandler({
    async authorize(request) {
      const authorization = request.headers.get('Authorization');
      if (!authorization?.startsWith('Bearer ')) return 'unauthorized';
      const client = createClient(
        Deno.env.get('SUPABASE_URL') ?? '',
        Deno.env.get('SUPABASE_ANON_KEY') ?? '',
        {
          global: { headers: { Authorization: authorization } },
          auth: { persistSession: false },
        }
      );
      const {
        data: { user },
        error,
      } = await client.auth.getUser(authorization.slice(7));
      if (error || !user) return 'unauthorized';
      const { data: role, error: roleError } =
        await client.rpc('get_user_role');
      return !roleError && isProductDescriptionAdmin(role)
        ? 'admin'
        : 'forbidden';
    },
    async *generate(details) {
      const stream = await streamResponse({
        model: 'openai/gpt-6-astra',
        instructions: descriptionInstructions,
        input: [
          {
            role: 'user',
            content: `Données produit confirmées :\n${JSON.stringify(details)}`,
          },
        ],
      });
      let completed = false;
      let refused = false;
      for await (const event of stream) {
        if (event.type === 'response.output_text.delta') yield event.delta;
        if (
          event.type === 'response.refusal.delta' ||
          event.type === 'response.refusal.done'
        )
          refused = true;
        if (event.type === 'response.completed') completed = true;
      }
      if (refused) throw new Error('refused');
      if (!completed) throw new Error('incomplete');
    },
  })
);
