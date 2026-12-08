-- 1. Role checks: a caller may only ask about themselves (admins and server automation keep full use).
CREATE OR REPLACE FUNCTION public.is_user_admin(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(
    EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_id = _user_id
        AND role IN ('admin', 'super_admin')
        AND revoked_at IS NULL
    )
    AND (
      COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
      OR _user_id = auth.uid()
      OR EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id = auth.uid()
          AND role IN ('admin', 'super_admin')
          AND revoked_at IS NULL
      )
    ),
    false
  )
$function$;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(
    EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_id = _user_id
        AND role = _role
        AND revoked_at IS NULL
    )
    AND (
      COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
      OR _user_id = auth.uid()
      OR EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id = auth.uid()
          AND role IN ('admin', 'super_admin')
          AND revoked_at IS NULL
      )
    ),
    false
  )
$function$;

-- 2. Row access by e-mail only for a confirmed address.
CREATE OR REPLACE FUNCTION public.get_auth_user_email()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT email FROM auth.users
  WHERE id = auth.uid() AND email_confirmed_at IS NOT NULL
$function$;

-- 3. Rate limits: clean-up touches only the caller's own counter; public callers get bounded windows.
CREATE OR REPLACE FUNCTION private.check_rate_limit(p_identifier text, p_action_type text, p_max_attempts integer DEFAULT 5, p_window_minutes integer DEFAULT 60)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    current_attempts integer;
    window_start_time timestamp with time zone;
BEGIN
    IF p_identifier IS NULL OR p_action_type IS NULL THEN
        RAISE EXCEPTION 'Identifier and action type cannot be null';
    END IF;

    IF p_max_attempts < 1 OR p_window_minutes < 1 THEN
        RAISE EXCEPTION 'Max attempts and window minutes must be positive';
    END IF;

    SELECT attempts, window_start INTO current_attempts, window_start_time
    FROM public.rate_limits
    WHERE identifier = p_identifier AND action_type = p_action_type;

    IF current_attempts IS NULL THEN
        INSERT INTO public.rate_limits (identifier, action_type, attempts, window_start)
        VALUES (p_identifier, p_action_type, 1, now())
        ON CONFLICT (identifier, action_type)
        DO UPDATE SET
            attempts = rate_limits.attempts + 1,
            created_at = now();
        RETURN true;
    END IF;

    IF window_start_time > now() - (p_window_minutes || ' minutes')::interval THEN
        IF current_attempts >= p_max_attempts THEN
            RETURN false;
        ELSE
            UPDATE public.rate_limits
            SET attempts = attempts + 1, created_at = now()
            WHERE identifier = p_identifier AND action_type = p_action_type;
            RETURN true;
        END IF;
    ELSE
        UPDATE public.rate_limits
        SET attempts = 1, window_start = now(), created_at = now()
        WHERE identifier = p_identifier AND action_type = p_action_type;
        RETURN true;
    END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.check_rate_limit(p_identifier text, p_action_type text, p_max_attempts integer DEFAULT 5, p_window_minutes integer DEFAULT 60)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF coalesce(auth.role(), '') IN ('anon', 'authenticated') THEN
    p_identifier := coalesce(auth.uid()::text, inet_client_addr()::text, 'unknown');
    p_window_minutes := least(greatest(coalesce(p_window_minutes, 60), 1), 1440);
    p_max_attempts := least(greatest(coalesce(p_max_attempts, 5), 1), 1000);
  END IF;
  RETURN private.check_rate_limit(p_identifier, p_action_type, p_max_attempts, p_window_minutes);
END;
$function$;

-- 4. Payment details: full view only for a currently active super admin (user_roles), not the legacy admin_users list.
CREATE OR REPLACE FUNCTION public.get_masked_payment_info(payment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    payment_record jsonb;
    user_owns_payment boolean;
    is_super_admin boolean;
BEGIN
    IF payment_id IS NULL THEN
        RAISE EXCEPTION 'Payment ID cannot be null';
    END IF;
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Access denied to payment information';
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.payments p
        JOIN public.orders o ON p.order_id = o.id
        WHERE p.id = payment_id AND o.user_id = auth.uid()
    ) INTO user_owns_payment;

    SELECT EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.user_id = auth.uid()
          AND ur.role = 'super_admin'::public.app_role
          AND ur.revoked_at IS NULL
    ) INTO is_super_admin;

    IF NOT (user_owns_payment OR is_super_admin) THEN
        RAISE EXCEPTION 'Access denied to payment information';
    END IF;

    SELECT to_jsonb(p.*) INTO payment_record
    FROM public.payments p
    WHERE p.id = payment_id;

    IF user_owns_payment AND NOT is_super_admin THEN
        payment_record := jsonb_set(
            payment_record,
            '{stripe_payment_intent_id}',
            to_jsonb('pi_****' || right(payment_record->>'stripe_payment_intent_id', 4))
        );
        payment_record := jsonb_set(
            payment_record,
            '{stripe_payment_method_id}',
            to_jsonb('pm_****' || right(payment_record->>'stripe_payment_method_id', 4))
        );
        payment_record := payment_record - 'metadata';
    END IF;

    PERFORM public.log_security_event(
        'PAYMENT_DATA_ACCESS',
        CASE WHEN is_super_admin THEN 'medium' ELSE 'low' END,
        jsonb_build_object(
            'payment_id', payment_id,
            'user_type', CASE WHEN is_super_admin THEN 'super_admin' ELSE 'customer' END,
            'masked', NOT is_super_admin
        ),
        auth.uid()
    );

    RETURN payment_record;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.get_masked_payment_info(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_masked_payment_info(uuid) TO authenticated, service_role;

-- 5. Loyalty: rewards always cost points; admins cannot credit or reward themselves.
ALTER TABLE public.loyalty_rewards
  ADD CONSTRAINT loyalty_rewards_points_cost_positive CHECK (points_cost > 0);

DROP POLICY IF EXISTS loyalty_points_admin_insert ON public.loyalty_points;
CREATE POLICY loyalty_points_admin_insert ON public.loyalty_points
  FOR INSERT TO authenticated
  WITH CHECK (public.is_user_admin((SELECT auth.uid())) AND user_id <> (SELECT auth.uid()));

DROP POLICY IF EXISTS loyalty_points_admin_update ON public.loyalty_points;
CREATE POLICY loyalty_points_admin_update ON public.loyalty_points
  FOR UPDATE TO authenticated
  USING (public.is_user_admin((SELECT auth.uid())) AND user_id <> (SELECT auth.uid()))
  WITH CHECK (public.is_user_admin((SELECT auth.uid())) AND user_id <> (SELECT auth.uid()));

DROP POLICY IF EXISTS loyalty_redemptions_insert_admin ON public.loyalty_redemptions;
CREATE POLICY loyalty_redemptions_insert_admin ON public.loyalty_redemptions
  FOR INSERT TO authenticated
  WITH CHECK (public.is_user_admin((SELECT auth.uid())) AND user_id <> (SELECT auth.uid()));

-- 6. Fraud review: an admin cannot decide on their own order.
CREATE OR REPLACE FUNCTION public.override_fraud_assessment(p_order_id uuid, p_action text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID;
  v_order RECORD;
  v_new_status order_status;
BEGIN
  v_user_id := auth.uid();

  IF v_user_id IS NULL OR NOT public.is_admin_user(v_user_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized: Admin access required');
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Order not found');
  END IF;

  IF v_order.user_id IS NOT NULL AND v_order.user_id = v_user_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'You cannot review your own order. Another administrator must decide.');
  END IF;

  v_new_status := CASE p_action
    WHEN 'approve' THEN 'validated'::order_status
    WHEN 'reject' THEN 'cancelled'::order_status
    ELSE NULL
  END;

  IF v_new_status IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid action. Use approve or reject.');
  END IF;

  UPDATE public.fraud_assessments
  SET manual_override = true,
      override_by = v_user_id,
      override_reason = p_reason,
      override_at = now()
  WHERE order_id = p_order_id;

  UPDATE public.orders
  SET order_status = v_new_status,
      requires_attention = false,
      attention_reason = NULL,
      updated_at = now()
  WHERE id = p_order_id;

  INSERT INTO public.order_status_history (
    order_id, previous_status, new_status, changed_by,
    changed_by_user_id, reason_code, reason_message
  ) VALUES (
    p_order_id, v_order.order_status, v_new_status, 'admin',
    v_user_id,
    CASE p_action WHEN 'approve' THEN 'FRAUD_OVERRIDE_APPROVE' ELSE 'FRAUD_OVERRIDE_REJECT' END,
    p_reason
  );

  IF p_action = 'approve' THEN
    UPDATE public.order_anomalies
    SET resolved_at = now(),
        resolved_by = v_user_id,
        resolution_notes = p_reason,
        resolution_action = 'Manual approval by admin',
        updated_at = now()
    WHERE order_id = p_order_id
      AND anomaly_type = 'fraud'
      AND resolved_at IS NULL;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'order_id', p_order_id,
    'new_status', v_new_status::text,
    'overridden_by', v_user_id
  );
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.override_fraud_assessment(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.override_fraud_assessment(uuid, text, text) TO authenticated, service_role;

-- 7. A/B counters: only running experiments accept counts.
CREATE OR REPLACE FUNCTION public.increment_ab_counter(test_id uuid, variant text, counter_type text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF test_id IS NULL OR variant NOT IN ('a', 'b') OR counter_type NOT IN ('view', 'add_to_cart', 'checkout') THEN
    RETURN;
  END IF;
  UPDATE public.ab_theme_tests SET
    variant_a_views = variant_a_views + (variant = 'a' AND counter_type = 'view')::int,
    variant_a_add_to_cart = variant_a_add_to_cart + (variant = 'a' AND counter_type = 'add_to_cart')::int,
    variant_a_checkout = variant_a_checkout + (variant = 'a' AND counter_type = 'checkout')::int,
    variant_b_views = variant_b_views + (variant = 'b' AND counter_type = 'view')::int,
    variant_b_add_to_cart = variant_b_add_to_cart + (variant = 'b' AND counter_type = 'add_to_cart')::int,
    variant_b_checkout = variant_b_checkout + (variant = 'b' AND counter_type = 'checkout')::int,
    updated_at = now()
  WHERE id = test_id AND is_active = true;
END;
$function$;