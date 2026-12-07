import { supabase } from '@/integrations/supabase/client';

export async function fetchLoyaltyPointsRow(userId: string) {
  const { data, error } = await supabase
    .from('loyalty_points')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function initLoyaltyAccountRpc(userId: string): Promise<void> {
  const { error } = await supabase.rpc('init_loyalty_account', {
    p_user_id: userId,
  });
  if (error) throw error;
}

export async function fetchLoyaltyTransactions(userId: string, limit = 10) {
  const { data, error } = await supabase
    .from('loyalty_transactions')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

export async function fetchActiveLoyaltyRewards() {
  const { data, error } = await supabase
    .from('loyalty_rewards')
    .select('*')
    .eq('is_active', true)
    .order('points_cost', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

/** Redeems a reward for the signed-in user; balance and cost are checked on the server. */
export async function redeemLoyaltyRewardRpc(
  rewardId: string
): Promise<{ success: boolean; error?: string }> {
  const { data, error } = await supabase.rpc('redeem_loyalty_reward', {
    p_reward_id: rewardId,
  });
  if (error) throw error;
  return (data ?? { success: false }) as { success: boolean; error?: string };
}
