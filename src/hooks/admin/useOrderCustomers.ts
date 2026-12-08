/**
 * Customer directory, per-status counts and order-to-customer linking for
 * /admin/orders.
 */
import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  fetchOrderStatsProjectionRows,
  updateOrderCustomerLink,
} from '@/services/adminOrdersApi';
import { fetchProfilesIdFullNameOrdered } from '@/services/adminOrderUiApi';
import { rpcGetUserEmailsForAdmin } from '@/services/adminCustomersApi';
import {
  countOrdersByGroup,
  type CustomerDirectoryEntry,
} from '@/lib/admin/orderWorkflow';

export const ADMIN_CUSTOMER_DIRECTORY_KEY = ['admin-customer-directory'];

export function useCustomerDirectory() {
  const query = useQuery({
    queryKey: ADMIN_CUSTOMER_DIRECTORY_KEY,
    queryFn: async (): Promise<CustomerDirectoryEntry[]> => {
      const profiles = await fetchProfilesIdFullNameOrdered();
      const ids = profiles.map((p) => p.id);
      const emails = new Map<string, string>();
      if (ids.length > 0) {
        const { data, error } = await rpcGetUserEmailsForAdmin(ids);
        if (error) throw error;
        for (const row of data ?? []) emails.set(row.user_id, row.email);
      }
      return profiles.map((p) => ({
        id: p.id,
        full_name: p.full_name,
        email: emails.get(p.id) ?? null,
      }));
    },
    staleTime: 5 * 60 * 1000,
  });

  const byId = useMemo(
    () => new Map((query.data ?? []).map((c) => [c.id, c])),
    [query.data]
  );

  return { ...query, customers: query.data ?? [], byId };
}

export function useOrderStatusCounts() {
  return useQuery({
    // Prefix shared with 'order-stats' so status changes refresh the counts.
    queryKey: ['order-stats', 'by-group'],
    queryFn: async () =>
      countOrdersByGroup(await fetchOrderStatsProjectionRows()),
    staleTime: 60 * 1000,
  });
}

export function useLinkOrderToCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, userId }: { orderId: string; userId: string }) =>
      updateOrderCustomerLink(orderId, userId),
    onSuccess: (order) => {
      toast.success('Commande rattachée au client');
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['order', order.id] });
    },
    onError: (error: Error) => {
      toast.error(`Rattachement impossible : ${error.message}`);
    },
  });
}
