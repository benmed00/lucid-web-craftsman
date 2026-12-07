import { serve } from 'https://deno.land/std@0.190.0/http/server.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import type { Database, Json } from '../_shared/database.types.ts';
import { jsonToRecord } from '../_shared/json-helpers.ts';
import { requireAdminOrService } from '../_shared/require-admin.ts';
import { escapeHtml, maskEmail } from '../_shared/email-safety.ts';

const FROM_NAME = 'Rif Straw';
const FROM_EMAIL_FALLBACK = 'contact@rif-elegance.com';

const getSiteUrl = (): string => {
  const url = Deno.env.get('SITE_URL') || 'https://www.rif-elegance.com';
  return url.replace(/\/+$/, '');
};

const getFromEmail = (): string => {
  const raw = Deno.env.get('RESEND_FROM_EMAIL');
  if (!raw) return FROM_EMAIL_FALLBACK;
  const match = raw.match(/<([^>]+)>/);
  return match ? match[1].trim() : raw.trim() || FROM_EMAIL_FALLBACK;
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version, x-guest-id, x-guest-signature',
};

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

interface CartDisplayLine {
  displayName: string;
  quantity: number;
  price: number;
}

interface CheckoutPersonalParsed {
  email?: string;
  firstName?: string;
  first_name?: string;
}

function parsePersonalInfo(pi: Json | null): CheckoutPersonalParsed {
  const r = jsonToRecord(pi);
  const email = typeof r.email === 'string' ? r.email : undefined;
  const firstFromCamel =
    typeof r.firstName === 'string' ? r.firstName : undefined;
  const firstFromSnake =
    typeof r.first_name === 'string' ? r.first_name : undefined;
  return {
    email,
    firstName: firstFromCamel ?? firstFromSnake,
    first_name: firstFromSnake,
  };
}

/** Maps `checkout_sessions.cart_items` JSON to stable display lines. */
function cartLinesFromJson(items: Json | null): CartDisplayLine[] {
  if (!Array.isArray(items)) return [];
  const lines: CartDisplayLine[] = [];
  for (const row of items) {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) {
      continue;
    }
    const o = row as Record<string, unknown>;
    const displayName =
      typeof o.name === 'string'
        ? o.name
        : typeof o.product_name === 'string'
          ? o.product_name
          : 'Produit artisanal';
    const quantity =
      typeof o.quantity === 'number' && Number.isFinite(o.quantity)
        ? o.quantity
        : 1;
    const price =
      typeof o.price === 'number' && Number.isFinite(o.price) ? o.price : 0;
    lines.push({ displayName, quantity, price });
  }
  return lines;
}

const generateAbandonedCartHtml = (
  items: CartDisplayLine[],
  personalInfo: CheckoutPersonalParsed,
  _sessionId: string
): string => {
  const siteUrl = getSiteUrl();
  const firstName = escapeHtml(
    (personalInfo?.firstName || personalInfo?.first_name || 'Client').slice(0, 80)
  );
  const itemsHtml = (items || [])
    .slice(0, 5)
    .map(
      (item) => `
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;font-size:14px;color:#374151;">
          ${escapeHtml(item.displayName.slice(0, 120))} × ${Math.max(1, Math.floor(item.quantity))}
        </td>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;font-size:14px;color:#374151;text-align:right;">
          ${item.price.toFixed(2)} €
        </td>
      </tr>`
    )
    .join('');

  return `
<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#ffffff;font-family:'Segoe UI',Tahoma,Geneva,Verdana,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#ffffff;">
    <tr><td align="center" style="padding:40px 20px;">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">
        <tr><td style="text-align:center;padding-bottom:32px;">
          <h1 style="margin:0;font-size:28px;color:#2d5016;font-weight:700;">🌿 Rif Raw Straw</h1>
          <p style="margin:4px 0 0;font-size:13px;color:#6b7280;">Authentic Berber Craftsmanship</p>
        </td></tr>

        <tr><td style="background-color:#f0f5eb;border-radius:12px;padding:32px;">
          <h2 style="margin:0 0 16px;font-size:22px;color:#1a1a1a;text-align:center;">
            Vous avez oublié quelque chose ? 🧺
          </h2>
          <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.6;">
            Bonjour ${firstName},<br/>
            Vous avez laissé des articles artisanaux dans votre panier. 
            Chaque pièce est fabriquée à la main et en quantité limitée — ne les manquez pas !
          </p>

          ${
            itemsHtml
              ? `<table width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;">${itemsHtml}</table>`
              : ''
          }

          <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px;">
            <tr><td align="center">
              <a href="${siteUrl}/checkout"
                 style="display:inline-block;background-color:#2d5016;color:#ffffff;text-decoration:none;padding:14px 32px;border-radius:8px;font-size:15px;font-weight:600;">
                Finaliser ma commande
              </a>
            </td></tr>
          </table>
        </td></tr>

        <tr><td style="padding-top:32px;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9ca3af;line-height:1.5;">
            Cet email a été envoyé car vous avez commencé une commande sur rif-elegance.com.<br/>
            <a href="${siteUrl}" style="color:#2d5016;text-decoration:underline;">Visiter le site</a>
            &nbsp;|&nbsp;
            <a href="${siteUrl}/unsubscribe?email=${encodeURIComponent(personalInfo?.email || '')}" style="color:#9ca3af;text-decoration:underline;">Se désinscrire</a>
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
};

serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Reminders go to customers: only the store's scheduler or an active admin may trigger them.
    const auth = await requireAdminOrService(req);
    if (!auth.ok) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: auth.status,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }

    const BREVO_API_KEY = Deno.env.get('BREVO_API_KEY');
    if (!BREVO_API_KEY) {
      return new Response(
        JSON.stringify({ error: 'BREVO_API_KEY not configured' }),
        {
          status: 500,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        }
      );
    }

    const supabase = createClient<Database>(supabaseUrl, supabaseServiceKey);

    // Find sessions abandoned > 1 hour ago, not yet emailed
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const twentyFourHoursAgo = new Date(
      Date.now() - 24 * 60 * 60 * 1000
    ).toISOString();

    const { data: sessions, error: fetchError } = await supabase
      .from('checkout_sessions')
      .select('*')
      .eq('status', 'in_progress')
      .lt('updated_at', oneHourAgo)
      .gt('updated_at', twentyFourHoursAgo)
      .not('personal_info', 'is', null)
      .gte('last_completed_step', 1)
      .limit(20);

    if (fetchError) throw fetchError;

    console.log(`Found ${sessions?.length || 0} abandoned carts to process`);

    const results = [];
    const FROM_EMAIL = getFromEmail();

    for (const session of sessions || []) {
      const personalInfo = parsePersonalInfo(session.personal_info);
      const email = personalInfo?.email?.trim();
      if (!email || email.length > 254 || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email)) continue;

      // Check if we already sent an abandoned cart email for this session
      const { data: existingLog } = await supabase
        .from('email_logs')
        .select('id')
        .eq('template_name', 'abandoned-cart')
        .eq('recipient_email', email)
        .gte('created_at', twentyFourHoursAgo)
        .limit(1);

      if (existingLog && existingLog.length > 0) {
        console.log(`Already emailed ${maskEmail(email)} for abandoned cart, skipping`);
        continue;
      }

      const cartItems = cartLinesFromJson(session.cart_items);
      const htmlContent = generateAbandonedCartHtml(
        cartItems,
        personalInfo,
        session.id
      );

      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);

        const res = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'api-key': BREVO_API_KEY,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            sender: { name: FROM_NAME, email: FROM_EMAIL },
            to: [{ email, name: (personalInfo?.firstName || '').replace(/[\r\n<>"]/g, '').slice(0, 80) }],
            subject: 'Votre panier vous attend ! 🧺',
            htmlContent,
          }),
          signal: controller.signal,
        });

        clearTimeout(timeout);
        const data = await res.json();

        if (!res.ok) throw new Error(`Brevo error: ${JSON.stringify(data)}`);

        // Log the email
        await supabase.from('email_logs').insert({
          template_name: 'abandoned-cart',
          recipient_email: email,
          recipient_name: personalInfo?.firstName || null,
          status: 'sent',
          sent_at: new Date().toISOString(),
          metadata: {
            session_id: session.id,
            cart_items_count: cartItems?.length || 0,
          },
        });

        // Mark session as abandoned
        await supabase
          .from('checkout_sessions')
          .update({
            status: 'abandoned',
            abandoned_at: new Date().toISOString(),
          })
          .eq('id', session.id);

        results.push({ session_id: session.id, email: maskEmail(email), status: 'sent' });
        console.log(`Abandoned cart email sent to ${maskEmail(email)}`);
      } catch (emailError: unknown) {
        const em =
          emailError instanceof Error ? emailError.message : String(emailError);
        console.error(`Failed to send to ${maskEmail(email)}:`, em);
        results.push({
          session_id: session.id,
          email: maskEmail(email),
          status: 'failed',
        });
      }
    }

    return new Response(
      JSON.stringify({ success: true, processed: results.length, results }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      }
    );
  } catch (error: unknown) {
    console.error('Error in send-abandoned-cart-email:', error);
    return new Response(JSON.stringify({ success: false, error: 'Internal error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }
});
