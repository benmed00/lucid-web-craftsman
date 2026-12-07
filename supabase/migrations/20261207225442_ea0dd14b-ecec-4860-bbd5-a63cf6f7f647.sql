DROP POLICY IF EXISTS "Anyone can read active AB tests" ON public.ab_theme_tests;
CREATE POLICY "Anyone can read active AB tests"
  ON public.ab_theme_tests
  FOR SELECT
  TO anon, authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS loyalty_rewards_select ON public.loyalty_rewards;
CREATE POLICY loyalty_rewards_select
  ON public.loyalty_rewards
  FOR SELECT
  TO anon, authenticated
  USING (is_active = true OR public.is_user_admin((SELECT auth.uid())));