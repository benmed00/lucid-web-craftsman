import { serve } from 'https://deno.land/std@0.190.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.2';

// Ambient declaration for Deno runtime (Supabase Edge Functions run on Deno)
declare const Deno: { env: { get(key: string): string | undefined } };

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-guest-id, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version, x-guest-signature',
};

const logStep = (step: string, details?: unknown) => {
  const detailsStr =
    details !== undefined ? ` - ${JSON.stringify(details)}` : '';
  console.log(`[VERIFY-PAYPAL] ${step}${detailsStr}`);
};

const getPayPalBaseUrl = () => {
  const mode = Deno.env.get('PAYPAL_MODE') || 'sandbox';
  return mode === 'live'
    ? 'https://api-m.paypal.com'
    : 'https://api-m.sandbox.paypal.com';
};

const getAccessToken = async (): Promise<string> => {
  const clientId = Deno.env.get('PAYPAL_CLIENT_ID');
  const clientSecret = Deno.env.get('PAYPAL_CLIENT_SECRET');

  if (!clientId || !clientSecret) {
    throw new Error('PayPal credentials not configured');
  }

  const auth = btoa(`${clientId}:${clientSecret}`);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(`${getPayPalBaseUrl()}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
      signal: controller.signal,
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Failed to get PayPal access token: ${error}`);
    }

    const data = (await response.json()) as { access_token?: string };
    const token = data.access_token;
    if (typeof token !== 'string') {
      throw new Error('PayPal token response missing access_token');
    }
    return token;
  } finally {
    clearTimeout(timeout);
  }
};

interface PayPalCheckoutOrder {
  status?: string;
  purchase_units?: Array<{
    reference_id?: string;
    amount?: { value?: string };
    payments?: { captures?: Array<{ id?: string }> };
  }>;
  payer?: {
    email_address?: string;
    payer_id?: string;
    name?: { given_name?: string; surname?: string };
  };
}

interface PayPalCaptureOrderResponse {
  status?: string;
  purchase_units?: Array<{
    payments?: { captures?: Array<{ id?: string }> };
  }>;
  payer?: PayPalCheckoutOrder['payer'];
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseService = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false } }
  );

  try {
    // --- AUTH CHECK: require either internal secret or authenticated user ---
    const authHeader = req.headers.get('Authorization');
    const _internalSecret = Deno.env.get('INTERNAL_NOTIFY_SECRET');
    const isInternalCall =
      authHeader === `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`;

    let authenticatedUserId: string | undefined;

    if (!isInternalCall) {
      if (!authHeader?.startsWith('Bearer ')) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      // Verify the user token is valid (any authenticated user who owns the order can verify)
      const authClient = createClient(
        Deno.env.get('SUPABASE_URL') ?? '',
        Deno.env.get('SUPABASE_ANON_KEY') ?? '',
        { global: { headers: { Authorization: authHeader } } }
      );
      const token = authHeader.replace('Bearer ', '');
      const { data: claimsData, error: claimsError } =
        await authClient.auth.getClaims(token);
      if (claimsError || !claimsData?.claims) {
        logStep('Auth failed', { error: claimsError?.message });
        return new Response(JSON.stringify({ error: 'Invalid token' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const sub = claimsData.claims.sub;
      authenticatedUserId = typeof sub === 'string' ? sub : undefined;
    }

    const { paypal_order_id, order_id } = await req.json();

    logStep('Verifying PayPal payment', { paypal_order_id, order_id });

    if (!paypal_order_id) {
      throw new Error('PayPal order ID is required');
    }
    if (!order_id) {
      throw new Error('Order ID is required');
    }
    if (
      typeof paypal_order_id !== 'string' ||
      !/^[A-Za-z0-9]{8,40}$/.test(paypal_order_id) ||
      typeof order_id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        order_id
      )
    ) {
      return new Response(JSON.stringify({ error: 'Invalid request' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // --- IDEMPOTENCY CHECK: if order is already paid, return success ---
    const { data: existingOrder } = await supabaseService
      .from('orders')
      .select('status, user_id, payment_reference, amount')
      .eq('id', order_id)
      .maybeSingle();

    if (!existingOrder) {
      throw new Error('Order not found');
    }

    // Ownership check for non-internal calls
    const userId = authenticatedUserId;
    // An order placed from an account can only be completed by that account.
    if (
      !isInternalCall &&
      existingOrder.user_id &&
      existingOrder.user_id !== userId
    ) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // The PayPal order must be the one this store created for this exact order
    // (stored server-side at checkout). A caller can never pair an order with
    // some other PayPal payment.
    if (
      !existingOrder.payment_reference ||
      existingOrder.payment_reference !== paypal_order_id
    ) {
      logStep('PayPal order does not belong to this order', { order_id });
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (existingOrder.status === 'paid') {
      logStep('Order already paid (idempotent)', { order_id });
      return new Response(
        JSON.stringify({
          success: true,
          status: 'COMPLETED',
          order_id,
          message: 'Payment already completed',
        }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 200,
        }
      );
    }

    // Get PayPal access token
    const accessToken = await getAccessToken();

    // Get PayPal order details
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    let paypalOrder: PayPalCheckoutOrder;
    try {
      const orderResponse = await fetch(
        `${getPayPalBaseUrl()}/v2/checkout/orders/${paypal_order_id}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          signal: controller.signal,
        }
      );

      if (!orderResponse.ok) {
        const errorText = await orderResponse.text();
        logStep('Failed to get PayPal order', { error: errorText });
        throw new Error(`Failed to get PayPal order: ${errorText}`);
      }

      paypalOrder = (await orderResponse.json()) as PayPalCheckoutOrder;
    } finally {
      clearTimeout(timeout);
    }

    logStep('PayPal order status', { status: paypalOrder.status });

    // --- SERVER-SIDE AMOUNT VERIFICATION ---
    const paypalAmount = parseFloat(
      paypalOrder.purchase_units?.[0]?.amount?.value || '0'
    );
    const paypalReference = paypalOrder.purchase_units?.[0]?.reference_id;
    if (paypalReference !== order_id) {
      logStep('PayPal reference mismatch', { order_id });
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const expectedEur = Number(existingOrder.amount ?? 0) / 100; // DB stores cents
    if (!(expectedEur > 0) || Math.abs(paypalAmount - expectedEur) > 0.02) {
      logStep('AMOUNT MISMATCH', {
        paypal: paypalAmount,
        expected: expectedEur,
      });
      throw new Error('Payment amount mismatch');
    }

    if (paypalOrder.status === 'APPROVED') {
      logStep('Capturing PayPal payment');

      const captureController = new AbortController();
      const captureTimeout = setTimeout(() => captureController.abort(), 20000);

      let captureData: PayPalCaptureOrderResponse;
      try {
        const captureResponse = await fetch(
          `${getPayPalBaseUrl()}/v2/checkout/orders/${paypal_order_id}/capture`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            signal: captureController.signal,
          }
        );

        if (!captureResponse.ok) {
          const errorText = await captureResponse.text();
          logStep('Capture failed', { error: errorText });
          throw new Error(`PayPal capture failed: ${errorText}`);
        }

        captureData =
          (await captureResponse.json()) as PayPalCaptureOrderResponse;
      } finally {
        clearTimeout(captureTimeout);
      }

      logStep('Payment captured', { status: captureData.status });

      if (captureData.status === 'COMPLETED') {
        const capture =
          captureData.purchase_units?.[0]?.payments?.captures?.[0];
        const payer = captureData.payer;

        // Optimistic lock: only update if still pending
        const { data: updated } = await supabaseService
          .from('orders')
          .update({
            status: 'paid',
            order_status: 'paid',
            payment_reference: paypal_order_id,
            metadata: {
              paypal_order_id,
              paypal_capture_id: capture?.id,
              paypal_status: captureData.status,
              payer_email: payer?.email_address,
              payer_name:
                `${payer?.name?.given_name || ''} ${payer?.name?.surname || ''}`.trim(),
              payer_id: payer?.payer_id,
              captured_at: new Date().toISOString(),
            },
          })
          .eq('id', order_id)
          .eq('status', 'pending') // optimistic lock
          .select('id')
          .maybeSingle();

        if (!updated) {
          logStep('Order already processed (optimistic lock)', { order_id });
          return new Response(
            JSON.stringify({
              success: true,
              status: 'COMPLETED',
              order_id,
              message: 'Payment already processed',
            }),
            {
              headers: { ...corsHeaders, 'Content-Type': 'application/json' },
              status: 200,
            }
          );
        }

        // Create status history entry
        await supabaseService.from('order_status_history').insert({
          order_id: order_id,
          previous_status: 'CREATED',
          new_status: 'PAID',
          changed_by: 'system',
          metadata: {
            payment_method: 'paypal',
            paypal_order_id,
            capture_id: capture?.id,
          },
        });

        logStep('Order updated to paid', { orderId: order_id });

        // Send order confirmation email (non-fatal)
        try {
          await supabaseService.functions.invoke('send-order-confirmation', {
            body: { order_id },
          });
          logStep('Confirmation email sent');
        } catch (emailError) {
          logStep('Email send failed (non-fatal)', emailError);
        }

        return new Response(
          JSON.stringify({
            success: true,
            status: 'COMPLETED',
            order_id,
            transaction_id: capture?.id,
            message: 'Payment verified and order processed',
          }),
          {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            status: 200,
          }
        );
      }
    } else if (paypalOrder.status === 'COMPLETED') {
      return new Response(
        JSON.stringify({
          success: true,
          status: 'COMPLETED',
          order_id,
          message: 'Payment already completed',
        }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 200,
        }
      );
    }

    // Payment not completed
    return new Response(
      JSON.stringify({
        success: false,
        status: paypalOrder.status,
        message: `Payment status: ${paypalOrder.status}`,
      }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200,
      }
    );
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    console.error('PayPal verification error:', err);
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Payment verification failed',
      }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 500,
      }
    );
  }
});
