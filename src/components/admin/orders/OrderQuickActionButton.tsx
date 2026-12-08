import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useUpdateOrderStatus } from '@/hooks/useOrderManagement';
import { getOrderQuickAction } from '@/lib/admin/orderWorkflow';
import { ORDER_STATUS_CONFIG } from '@/types/order.types';

interface OrderQuickActionButtonProps {
  orderId: string;
  status: string | null | undefined;
}

/** Next workflow step (Valider, Préparer, Expédier, Livrer) for one order. */
export function OrderQuickActionButton({
  orderId,
  status,
}: OrderQuickActionButtonProps) {
  const [open, setOpen] = useState(false);
  const updateStatus = useUpdateOrderStatus();
  const action = getOrderQuickAction(status);

  if (!action) return null;

  const reference = orderId.slice(0, 8).toUpperCase();
  const targetLabel = ORDER_STATUS_CONFIG[action.target].labelFr;

  return (
    <div onClick={(event) => event.stopPropagation()}>
      <Button
        size="sm"
        className="min-h-9"
        disabled={updateStatus.isPending}
        aria-label={`${action.label} la commande ${reference}`}
        onClick={() => setOpen(true)}
      >
        {updateStatus.isPending && (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        )}
        {action.label}
      </Button>

      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {action.label} la commande {reference} ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              La commande passera au statut « {targetLabel} ».
              {action.notifiesCustomer
                ? ' Le client sera prévenu par e-mail.'
                : ' Aucun e-mail ne sera envoyé au client à cette étape.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                updateStatus.mutate({ orderId, newStatus: action.target })
              }
            >
              {action.label}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
