import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  customerOrderPresentation,
  type CustomerOrderState,
} from '@/lib/customerOrderStatus';

export function CustomerOrderProgress({
  order,
}: {
  order: CustomerOrderState & { id: string };
}) {
  const { t } = useTranslation('pages');
  const presentation = customerOrderPresentation(order);
  return (
    <div className="space-y-2 mt-2">
      <p className="text-base text-muted-foreground">
        {t(`orders.progress.${presentation.reason}`)}
      </p>
      {presentation.paymentDueOnDelivery && (
        <p className="text-base text-muted-foreground">
          {t('orders.progress.paymentDueOnDelivery')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline" className="min-h-12">
          <Link to={`/suivi-commande?order_id=${encodeURIComponent(order.id)}`}>
            {t('orderTracking.trackLink')}
          </Link>
        </Button>
        {presentation.canViewConfirmation && (
          <Button asChild variant="outline" className="min-h-12">
            <Link
              to={`/order-confirmation?order_id=${encodeURIComponent(order.id)}`}
            >
              {t('orders.viewConfirmation')}
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}
