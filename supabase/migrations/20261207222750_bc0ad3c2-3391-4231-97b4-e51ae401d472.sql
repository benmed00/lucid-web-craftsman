-- =====================================================================
-- 0. Private schema (never exposed through the API)
-- =====================================================================
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.guest_token_config (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  secret text NOT NULL
);
INSERT INTO private.guest_token_config (id, secret)
VALUES (true, encode(extensions.gen_random_bytes(32), 'hex'))
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS private.revoked_guest_tokens (
  guest_id text PRIMARY KEY,
  revoked_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON ALL TABLES IN SCHEMA private FROM PUBLIC, anon, authenticated;

-- =====================================================================
-- 1. Guest tokens: private secret, expiry inside the signature, revocation
-- =====================================================================
CREATE OR REPLACE FUNCTION private.guest_signature(_guest_id text, _exp bigint)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT _exp::text || '.' || encode(
    extensions.hmac(
      convert_to(_guest_id || ':' || _exp::text, 'UTF8'),
      convert_to((SELECT secret FROM private.guest_token_config WHERE id), 'UTF8'),
      'sha256'
    ), 'hex')
$$;
REVOKE ALL ON FUNCTION private.guest_signature(text, bigint) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.guest_token_authentic(_guest_id text, _signature text, _grace interval)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  _exp_txt text;
  _exp bigint;
BEGIN
  IF _guest_id IS NULL OR _signature IS NULL OR length(_guest_id) > 100 OR length(_signature) > 200 THEN
    RETURN false;
  END IF;
  _exp_txt := split_part(_signature, '.', 1);
  IF _exp_txt !~ '^[0-9]{1,12}$' THEN
    RETURN false;
  END IF;
  _exp := _exp_txt::bigint;
  IF to_timestamp(_exp) + _grace <= now() THEN
    RETURN false;
  END IF;
  IF EXISTS (SELECT 1 FROM private.revoked_guest_tokens r WHERE r.guest_id = _guest_id) THEN
    RETURN false;
  END IF;
  RETURN private.guest_signature(_guest_id, _exp) = _signature;
END;
$$;
REVOKE ALL ON FUNCTION private.guest_token_authentic(text, text, interval) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.validate_guest_token(_guest_id text, _signature text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.guest_token_authentic(_guest_id, _signature, interval '0')
$$;
REVOKE ALL ON FUNCTION public.validate_guest_token(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validate_guest_token(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.create_guest_token()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  _guest_id text := gen_random_uuid()::text;
  _exp bigint := floor(extract(epoch FROM now() + interval '24 hours'))::bigint;
BEGIN
  RETURN jsonb_build_object(
    'guest_id', _guest_id,
    'signature', private.guest_signature(_guest_id, _exp),
    'expires_at', to_char(to_timestamp(_exp) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rotate_guest_token(_old_guest_id text, _old_signature text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  _new_guest_id text := gen_random_uuid()::text;
  _exp bigint := floor(extract(epoch FROM now() + interval '24 hours'))::bigint;
  _migrated int := 0;
  _valid boolean := false;
BEGIN
  -- A recently expired (but authentic, never rotated) token may still be exchanged once.
  IF _old_guest_id IS NOT NULL AND _old_signature IS NOT NULL THEN
    _valid := private.guest_token_authentic(_old_guest_id, _old_signature, interval '7 days');
  END IF;

  IF _valid THEN
    UPDATE public.checkout_sessions
       SET guest_id = _new_guest_id, updated_at = now()
     WHERE guest_id = _old_guest_id
       AND status NOT IN ('completed', 'abandoned');
    GET DIAGNOSTICS _migrated = ROW_COUNT;

    UPDATE public.orders
       SET metadata = jsonb_set(metadata, '{guest_id}', to_jsonb(_new_guest_id))
     WHERE user_id IS NULL
       AND metadata ->> 'guest_id' = _old_guest_id;

    INSERT INTO private.revoked_guest_tokens (guest_id)
    VALUES (_old_guest_id)
    ON CONFLICT (guest_id) DO NOTHING;
  END IF;

  RETURN jsonb_build_object(
    'guest_id', _new_guest_id,
    'signature', private.guest_signature(_new_guest_id, _exp),
    'expires_at', to_char(to_timestamp(_exp) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'migrated_sessions', _migrated,
    'old_token_valid', _valid
  );
END;
$$;

-- A guest id is only trusted when it comes with a valid, unexpired signature.
CREATE OR REPLACE FUNCTION public.get_request_guest_id()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  _headers json := current_setting('request.headers', true)::json;
  _guest_id text := _headers ->> 'x-guest-id';
  _signature text := _headers ->> 'x-guest-signature';
BEGIN
  IF _guest_id IS NULL OR _signature IS NULL THEN
    RETURN NULL;
  END IF;
  IF NOT private.guest_token_authentic(_guest_id, _signature, interval '0') THEN
    RETURN NULL;
  END IF;
  RETURN _guest_id;
END;
$$;

-- =====================================================================
-- 2. Sensitive functions: move the originals out of the API, expose checked wrappers
-- =====================================================================
ALTER FUNCTION public.update_order_status(uuid, public.order_status, public.status_change_actor, uuid, text, text, jsonb) SET SCHEMA private;
ALTER FUNCTION public.resolve_order_anomaly(uuid, uuid, text, text) SET SCHEMA private;
ALTER FUNCTION public.get_order_customer_view(uuid, uuid, text) SET SCHEMA private;
ALTER FUNCTION public.sync_cart(uuid, jsonb) SET SCHEMA private;
ALTER FUNCTION public.init_loyalty_account(uuid) SET SCHEMA private;
ALTER FUNCTION public.log_user_activity(uuid, text, text, jsonb) SET SCHEMA private;
ALTER FUNCTION public.check_rate_limit(text, text, integer, integer) SET SCHEMA private;
ALTER FUNCTION public.add_loyalty_points(uuid, integer, text, text, text) SET SCHEMA private;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.update_order_status(
  p_order_id uuid,
  p_new_status public.order_status,
  p_actor public.status_change_actor DEFAULT 'system'::public.status_change_actor,
  p_actor_user_id uuid DEFAULT NULL,
  p_reason_code text DEFAULT NULL,
  p_reason_message text DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('anon', 'authenticated') THEN
    IF NOT public.is_user_admin(auth.uid()) THEN
      RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
    END IF;
    p_actor := 'admin';
    p_actor_user_id := auth.uid();
  END IF;
  RETURN private.update_order_status(p_order_id, p_new_status, p_actor, p_actor_user_id, p_reason_code, p_reason_message, p_metadata);
END;
$$;
REVOKE ALL ON FUNCTION public.update_order_status(uuid, public.order_status, public.status_change_actor, uuid, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_order_status(uuid, public.order_status, public.status_change_actor, uuid, text, text, jsonb) TO authenticated, service_role;

CREATE FUNCTION public.resolve_order_anomaly(
  p_anomaly_id uuid,
  p_resolved_by uuid,
  p_resolution_notes text,
  p_resolution_action text DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('anon', 'authenticated') THEN
    IF NOT public.is_user_admin(auth.uid()) THEN
      RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
    END IF;
    p_resolved_by := auth.uid();
  END IF;
  RETURN private.resolve_order_anomaly(p_anomaly_id, p_resolved_by, p_resolution_notes, p_resolution_action);
END;
$$;
REVOKE ALL ON FUNCTION public.resolve_order_anomaly(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_order_anomaly(uuid, uuid, text, text) TO authenticated, service_role;

CREATE FUNCTION public.get_order_customer_view(
  p_order_id uuid,
  p_user_id uuid,
  p_locale text DEFAULT 'fr'
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('anon', 'authenticated') THEN
    IF auth.uid() IS NULL
       OR (p_user_id IS DISTINCT FROM auth.uid() AND NOT public.is_user_admin(auth.uid())) THEN
      RETURN jsonb_build_object('error', 'ORDER_NOT_FOUND');
    END IF;
  END IF;
  RETURN private.get_order_customer_view(p_order_id, p_user_id, p_locale);
END;
$$;
REVOKE ALL ON FUNCTION public.get_order_customer_view(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_order_customer_view(uuid, uuid, text) TO authenticated, service_role;

CREATE FUNCTION public.sync_cart(p_user_id uuid, p_items jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('anon', 'authenticated')
     AND (auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  PERFORM private.sync_cart(p_user_id, p_items);
END;
$$;
REVOKE ALL ON FUNCTION public.sync_cart(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_cart(uuid, jsonb) TO authenticated, service_role;

CREATE FUNCTION public.init_loyalty_account(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('anon', 'authenticated') THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
    END IF;
    p_user_id := auth.uid();
  END IF;
  PERFORM private.init_loyalty_account(p_user_id);
END;
$$;
REVOKE ALL ON FUNCTION public.init_loyalty_account(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.init_loyalty_account(uuid) TO authenticated, service_role;

CREATE FUNCTION public.log_user_activity(
  p_user_id uuid,
  p_activity_type text,
  p_description text DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('anon', 'authenticated') THEN
    IF auth.uid() IS NULL THEN
      RETURN;
    END IF;
    p_user_id := auth.uid();
  END IF;
  PERFORM private.log_user_activity(p_user_id, left(p_activity_type, 100), left(p_description, 2000), p_metadata);
END;
$$;
REVOKE ALL ON FUNCTION public.log_user_activity(uuid, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_user_activity(uuid, text, text, jsonb) TO authenticated, service_role;

-- Visitors can only consume their own rate-limit bucket.
CREATE FUNCTION public.check_rate_limit(
  p_identifier text,
  p_action_type text,
  p_max_attempts integer DEFAULT 5,
  p_window_minutes integer DEFAULT 60
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('anon', 'authenticated') THEN
    p_identifier := coalesce(auth.uid()::text, inet_client_addr()::text, 'unknown');
  END IF;
  RETURN private.check_rate_limit(p_identifier, p_action_type, p_max_attempts, p_window_minutes);
END;
$$;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(text, text, integer, integer) TO anon, authenticated, service_role;

-- Server-only functions
REVOKE ALL ON FUNCTION public.create_order_anomaly(uuid, public.order_anomaly_type, public.anomaly_severity, text, text, public.status_change_actor, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_anomaly(uuid, public.order_anomaly_type, public.anomaly_severity, text, text, public.status_change_actor, jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.get_pending_security_alerts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_pending_security_alerts() TO service_role;
REVOKE ALL ON FUNCTION public.get_security_setting(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_security_setting(text) TO service_role;
REVOKE ALL ON FUNCTION public.edge_rate_limit_consume(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.edge_rate_limit_consume(text, integer, integer) TO service_role;
REVOKE ALL ON FUNCTION public.mark_abandoned_checkout_sessions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_abandoned_checkout_sessions() TO service_role;

-- Loyalty: redemption is validated and charged on the server
CREATE OR REPLACE FUNCTION public.redeem_loyalty_reward(p_reward_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reward public.loyalty_rewards%ROWTYPE;
  v_balance integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_reward
  FROM public.loyalty_rewards
  WHERE id = p_reward_id
    AND is_active
    AND (valid_from IS NULL OR valid_from <= now())
    AND (valid_until IS NULL OR valid_until >= now())
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'REWARD_UNAVAILABLE');
  END IF;
  IF v_reward.usage_limit IS NOT NULL AND v_reward.usage_count >= v_reward.usage_limit THEN
    RETURN jsonb_build_object('success', false, 'error', 'REWARD_UNAVAILABLE');
  END IF;

  SELECT points_balance INTO v_balance
  FROM public.loyalty_points
  WHERE user_id = v_uid
  FOR UPDATE;
  IF v_balance IS NULL OR v_balance < v_reward.points_cost THEN
    RETURN jsonb_build_object('success', false, 'error', 'INSUFFICIENT_POINTS');
  END IF;

  INSERT INTO public.loyalty_redemptions (user_id, reward_id, points_spent, status)
  VALUES (v_uid, p_reward_id, v_reward.points_cost, 'pending');

  UPDATE public.loyalty_rewards SET usage_count = usage_count + 1 WHERE id = p_reward_id;

  PERFORM private.add_loyalty_points(v_uid, -v_reward.points_cost, 'redemption', p_reward_id::text, 'Échange: ' || v_reward.name);

  RETURN jsonb_build_object('success', true);
END;
$$;
REVOKE ALL ON FUNCTION public.redeem_loyalty_reward(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_loyalty_reward(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS loyalty_redemptions_insert_policy ON public.loyalty_redemptions;
CREATE POLICY loyalty_redemptions_insert_admin ON public.loyalty_redemptions
  FOR INSERT TO authenticated
  WITH CHECK (public.is_user_admin((SELECT auth.uid())));

-- =====================================================================
-- 3. Orders: only admins (and server-side payment code) create orders
-- =====================================================================
DROP POLICY IF EXISTS "Users can insert their own orders" ON public.orders;
CREATE POLICY orders_insert_admin_only ON public.orders
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_user((SELECT auth.uid())));

DROP POLICY IF EXISTS "Users can insert their own order items" ON public.order_items;
CREATE POLICY order_items_insert_admin_only ON public.order_items
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_user((SELECT auth.uid())));

-- =====================================================================
-- 4. Reviews: moderation fields are set by admins only
-- =====================================================================
CREATE OR REPLACE FUNCTION public.enforce_review_moderation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('anon', 'authenticated')
     AND NOT public.is_user_admin(auth.uid()) THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_approved := false;
      NEW.is_verified_purchase := false;
    ELSE
      NEW.user_id := OLD.user_id;
      NEW.product_id := OLD.product_id;
      NEW.is_verified_purchase := OLD.is_verified_purchase;
      IF NEW.rating IS DISTINCT FROM OLD.rating
         OR NEW.title IS DISTINCT FROM OLD.title
         OR NEW.comment IS DISTINCT FROM OLD.comment
         OR NEW.photo_urls IS DISTINCT FROM OLD.photo_urls THEN
        NEW.is_approved := false;
      ELSE
        NEW.is_approved := OLD.is_approved;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_review_moderation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_enforce_review_moderation ON public.product_reviews;
CREATE TRIGGER trg_enforce_review_moderation
  BEFORE INSERT OR UPDATE ON public.product_reviews
  FOR EACH ROW EXECUTE FUNCTION public.enforce_review_moderation();

-- =====================================================================
-- 5. Blog, tag translations, A/B tests: active admins only
-- =====================================================================
DROP POLICY IF EXISTS blog_posts_insert_policy ON public.blog_posts;
DROP POLICY IF EXISTS blog_posts_update_policy ON public.blog_posts;
DROP POLICY IF EXISTS blog_posts_delete_policy ON public.blog_posts;
CREATE POLICY blog_posts_insert_policy ON public.blog_posts
  FOR INSERT TO authenticated
  WITH CHECK (public.is_user_admin((SELECT auth.uid())));
CREATE POLICY blog_posts_update_policy ON public.blog_posts
  FOR UPDATE TO authenticated
  USING (public.is_user_admin((SELECT auth.uid())))
  WITH CHECK (public.is_user_admin((SELECT auth.uid())));
CREATE POLICY blog_posts_delete_policy ON public.blog_posts
  FOR DELETE TO authenticated
  USING (public.is_user_admin((SELECT auth.uid())));

DROP POLICY IF EXISTS "Admins can insert tag translations" ON public.tag_translations;
DROP POLICY IF EXISTS "Admins can update tag translations" ON public.tag_translations;
DROP POLICY IF EXISTS "Admins can delete tag translations" ON public.tag_translations;
CREATE POLICY "Admins can insert tag translations" ON public.tag_translations
  FOR INSERT TO authenticated
  WITH CHECK (public.is_user_admin((SELECT auth.uid())));
CREATE POLICY "Admins can update tag translations" ON public.tag_translations
  FOR UPDATE TO authenticated
  USING (public.is_user_admin((SELECT auth.uid())))
  WITH CHECK (public.is_user_admin((SELECT auth.uid())));
CREATE POLICY "Admins can delete tag translations" ON public.tag_translations
  FOR DELETE TO authenticated
  USING (public.is_user_admin((SELECT auth.uid())));

DROP POLICY IF EXISTS "Admins can manage AB tests" ON public.ab_theme_tests;
CREATE POLICY "Admins can manage AB tests" ON public.ab_theme_tests
  FOR ALL TO authenticated
  USING (public.is_user_admin((SELECT auth.uid())))
  WITH CHECK (public.is_user_admin((SELECT auth.uid())));

-- =====================================================================
-- 6. Logs and alerts: no free-form inserts by any signed-in user
-- =====================================================================
DROP POLICY IF EXISTS authenticated_insert_audit_logs ON public.audit_logs;
CREATE POLICY audit_logs_insert_own ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS authenticated_insert_security_events ON public.security_events;
CREATE POLICY security_events_insert_admin ON public.security_events
  FOR INSERT TO authenticated
  WITH CHECK (public.is_user_admin((SELECT auth.uid())));

DROP POLICY IF EXISTS authenticated_insert_security_alerts ON public.security_alerts;
CREATE POLICY security_alerts_insert_admin ON public.security_alerts
  FOR INSERT TO authenticated
  WITH CHECK (public.is_user_admin((SELECT auth.uid())));

DROP POLICY IF EXISTS authenticated_insert_email_logs ON public.email_logs;
CREATE POLICY email_logs_insert_admin ON public.email_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_user_admin((SELECT auth.uid())));

-- =====================================================================
-- 7. Super-admin only areas: error reports and store settings
-- =====================================================================
DROP POLICY IF EXISTS error_reports_select ON public.support_tickets_error_reports;
DROP POLICY IF EXISTS error_reports_update ON public.support_tickets_error_reports;
DROP POLICY IF EXISTS error_reports_delete ON public.support_tickets_error_reports;
CREATE POLICY error_reports_select ON public.support_tickets_error_reports
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.has_role((SELECT auth.uid()), 'super_admin'::public.app_role));
CREATE POLICY error_reports_update ON public.support_tickets_error_reports
  FOR UPDATE TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'super_admin'::public.app_role))
  WITH CHECK (public.has_role((SELECT auth.uid()), 'super_admin'::public.app_role));
CREATE POLICY error_reports_delete ON public.support_tickets_error_reports
  FOR DELETE TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'super_admin'::public.app_role));

DROP POLICY IF EXISTS app_settings_admin_insert ON public.app_settings;
DROP POLICY IF EXISTS app_settings_admin_update ON public.app_settings;
DROP POLICY IF EXISTS app_settings_admin_delete ON public.app_settings;
CREATE POLICY app_settings_admin_insert ON public.app_settings
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role((SELECT auth.uid()), 'super_admin'::public.app_role));
CREATE POLICY app_settings_admin_update ON public.app_settings
  FOR UPDATE TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'super_admin'::public.app_role))
  WITH CHECK (public.has_role((SELECT auth.uid()), 'super_admin'::public.app_role));
CREATE POLICY app_settings_admin_delete ON public.app_settings
  FOR DELETE TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'super_admin'::public.app_role));

-- =====================================================================
-- 8. Storage
-- =====================================================================
-- Product images: active admins only (was: anyone still listed in admin_users)
DROP POLICY IF EXISTS "Admins can upload product images" ON storage.objects;
DROP POLICY IF EXISTS "Admins can update product images" ON storage.objects;
DROP POLICY IF EXISTS "Admins can delete product images" ON storage.objects;
CREATE POLICY "Admins can upload product images" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'product-images' AND public.is_user_admin((SELECT auth.uid())));
CREATE POLICY "Admins can update product images" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'product-images' AND public.is_user_admin((SELECT auth.uid())))
  WITH CHECK (bucket_id = 'product-images' AND public.is_user_admin((SELECT auth.uid())));
CREATE POLICY "Admins can delete product images" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'product-images' AND public.is_user_admin((SELECT auth.uid())));

-- Public buckets stay readable by direct link; listing files is limited to owners/admins.
DROP POLICY IF EXISTS "Product images are publicly accessible" ON storage.objects;
DROP POLICY IF EXISTS "Blog images are publicly accessible" ON storage.objects;
DROP POLICY IF EXISTS "Public can view hero images" ON storage.objects;
DROP POLICY IF EXISTS "Avatar images are publicly accessible" ON storage.objects;
DROP POLICY IF EXISTS "Public can view review photos" ON storage.objects;
CREATE POLICY "Admins can list catalog media" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id IN ('product-images', 'blog-images', 'hero-images', 'avatars', 'review-photos')
         AND public.is_user_admin((SELECT auth.uid())));
CREATE POLICY "Users can list own avatar and review photos" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id IN ('avatars', 'review-photos')
         AND (storage.foldername(name))[1] = ((SELECT auth.uid()))::text);

-- Error screenshots: files go to reports/<own id>/ (or reports/guest-<uuid>/ for visitors)
DROP POLICY IF EXISTS "Users can upload error screenshots" ON storage.objects;
DROP POLICY IF EXISTS "Anonymous users can upload error screenshots" ON storage.objects;
CREATE POLICY "Users can upload error screenshots" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'error-screenshots'
              AND (storage.foldername(name))[1] = 'reports'
              AND (storage.foldername(name))[2] = ((SELECT auth.uid()))::text);
CREATE POLICY "Anonymous users can upload error screenshots" ON storage.objects
  FOR INSERT TO anon
  WITH CHECK (bucket_id = 'error-screenshots'
              AND (storage.foldername(name))[1] = 'reports'
              AND (storage.foldername(name))[2] ~ '^guest-[0-9a-f-]{36}$');