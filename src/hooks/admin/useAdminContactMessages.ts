import { useEffect, useMemo } from 'react';
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  fetchMaskedContactMessages,
  updateContactMessageStatus,
  type ContactMessageListItem,
  type ContactMessageStatus,
} from '@/services/adminContactMessagesApi';
import { handleSupabaseError } from '@/lib/supabaseErrorHandler';

export const ADMIN_CONTACT_MESSAGES_QUERY_KEY = [
  'admin',
  'contact-messages',
] as const;
export const CONTACT_MESSAGE_BATCH_SIZE = 100;

export function useAdminContactMessages() {
  const queryClient = useQueryClient();
  const query = useInfiniteQuery({
    queryKey: ADMIN_CONTACT_MESSAGES_QUERY_KEY,
    queryFn: ({ pageParam }) =>
      fetchMaskedContactMessages(CONTACT_MESSAGE_BATCH_SIZE, pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length === CONTACT_MESSAGE_BATCH_SIZE
        ? allPages.length * CONTACT_MESSAGE_BATCH_SIZE
        : undefined,
  });

  useEffect(() => {
    if (query.error) {
      handleSupabaseError(query.error, 'AdminContactMessages.fetch');
    }
  }, [query.error]);

  const messages = useMemo(() => {
    const seen = new Set<string>();
    return (query.data?.pages.flat() ?? []).filter((message) => {
      if (seen.has(message.id)) return false;
      seen.add(message.id);
      return true;
    });
  }, [query.data]);

  const statusMutation = useMutation({
    mutationFn: ({
      messageId,
      status,
    }: {
      messageId: string;
      status: ContactMessageStatus;
    }) => updateContactMessageStatus(messageId, status),
    onSuccess: (_, { messageId, status }) => {
      queryClient.setQueriesData<
        InfiniteData<ContactMessageListItem[], number>
      >({ queryKey: ADMIN_CONTACT_MESSAGES_QUERY_KEY }, (current) => {
        if (!current) return current;
        return {
          ...current,
          pages: current.pages.map((page) =>
            page.map((message) =>
              message.id === messageId ? { ...message, status } : message
            )
          ),
        };
      });
    },
    onError: (error) => {
      if (!handleSupabaseError(error, 'AdminContactMessages.updateStatus')) {
        toast.error('Impossible de modifier le statut du message');
      }
    },
  });

  return {
    messages,
    isLoading: query.isLoading,
    error: query.error,
    refresh: query.refetch,
    isRefreshing: query.isRefetching,
    hasMore: query.hasNextPage,
    loadMore: query.fetchNextPage,
    isLoadingMore: query.isFetchingNextPage,
    updateStatus: statusMutation.mutateAsync,
    isUpdatingStatus: statusMutation.isPending,
  };
}
