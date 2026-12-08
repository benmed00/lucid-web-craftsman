import { useEffect, useMemo, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import {
  useCustomerDirectory,
  useLinkOrderToCustomer,
} from '@/hooks/admin/useOrderCustomers';
import { suggestCustomerForOrder } from '@/lib/admin/orderWorkflow';

interface LinkOrderCustomerDialogProps {
  orderId: string | null;
  /** Contact email entered at checkout, used to suggest an account. */
  orderEmail: string | null;
  onClose: () => void;
}

const MAX_RESULTS = 30;

export function LinkOrderCustomerDialog({
  orderId,
  orderEmail,
  onClose,
}: LinkOrderCustomerDialogProps) {
  const { customers, isLoading, error } = useCustomerDirectory();
  const linkOrder = useLinkOrderToCustomer();
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const suggestion = useMemo(
    () => suggestCustomerForOrder(orderEmail, customers),
    [orderEmail, customers]
  );

  useEffect(() => {
    if (orderId) {
      setSearch('');
      setSelectedId(suggestion?.id ?? null);
    }
  }, [orderId, suggestion]);

  const results = useMemo(() => {
    const term = search.trim().toLowerCase();
    const matches = term
      ? customers.filter(
          (c) =>
            c.full_name?.toLowerCase().includes(term) ||
            c.email?.toLowerCase().includes(term)
        )
      : customers;
    const sorted = suggestion
      ? [suggestion, ...matches.filter((c) => c.id !== suggestion.id)]
      : matches;
    return sorted.slice(0, MAX_RESULTS);
  }, [customers, search, suggestion]);

  const reference = orderId?.slice(0, 8).toUpperCase();

  const handleConfirm = () => {
    if (!orderId || !selectedId) return;
    linkOrder.mutate({ orderId, userId: selectedId }, { onSuccess: onClose });
  };

  return (
    <Dialog open={!!orderId} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            Rattacher la commande {reference} à un client
          </DialogTitle>
          <DialogDescription>
            Le client verra cette commande, son adresse de livraison et son
            suivi dans « Mes commandes ». Vérifiez qu'il s'agit bien de la bonne
            personne.
            {orderEmail ? ` E-mail saisi à la commande : ${orderEmail}.` : ''}
          </DialogDescription>
        </DialogHeader>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Rechercher un client"
            placeholder="Nom ou e-mail du client"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-12 pl-9"
          />
        </div>

        <div
          role="radiogroup"
          aria-label="Clients"
          className="max-h-72 space-y-1 overflow-y-auto"
        >
          {isLoading && (
            <p className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Chargement des clients…
            </p>
          )}
          {error && (
            <p role="alert" className="p-3 text-sm text-destructive">
              La liste des clients n'a pas pu être chargée.
            </p>
          )}
          {!isLoading && !error && results.length === 0 && (
            <p className="p-3 text-sm text-muted-foreground">
              Aucun compte client ne correspond. Le client doit d'abord créer
              son compte sur la boutique.
            </p>
          )}
          {results.map((customer) => {
            const selected = customer.id === selectedId;
            return (
              <button
                key={customer.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setSelectedId(customer.id)}
                className={cn(
                  'flex min-h-12 w-full flex-col items-start rounded-md border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  selected
                    ? 'border-primary bg-primary/10'
                    : 'border-transparent hover:bg-muted'
                )}
              >
                <span className="text-sm font-medium">
                  {customer.full_name || 'Client sans nom'}
                  {suggestion?.id === customer.id && (
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      même e-mail que la commande
                    </span>
                  )}
                </span>
                <span className="text-xs text-muted-foreground">
                  {customer.email || 'E-mail indisponible'}
                </span>
              </button>
            );
          })}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Annuler
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={!selectedId || linkOrder.isPending}
          >
            {linkOrder.isPending && (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            )}
            Rattacher
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
