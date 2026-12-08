import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { CheckCircle, Circle, ExternalLink, AlertTriangle } from 'lucide-react';
import SEOHelmet from '@/components/seo/SEOHelmet';
import PageFooter from '@/components/PageFooter';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { customerOrderPresentation } from '@/lib/customerOrderStatus';
import { buildOrderJourney } from '@/lib/orderJourney';
import {
  OrderTrackingError,
  trackOrder,
  type TrackedOrder,
} from '@/services/orderTrackingApi';

function useDateFormatter() {
  const { i18n } = useTranslation();
  const locale = i18n.language?.startsWith('en') ? 'en-GB' : 'fr-FR';
  return {
    locale,
    day: (iso: string) =>
      new Date(iso).toLocaleDateString(locale, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
    dayTime: (iso: string) =>
      new Date(iso).toLocaleString(locale, {
        day: 'numeric',
        month: 'long',
        hour: '2-digit',
        minute: '2-digit',
      }),
  };
}

function TrackedOrderCard({ order }: { order: TrackedOrder }) {
  const { t } = useTranslation('pages');
  const format = useDateFormatter();
  const presentation = customerOrderPresentation(order);
  const journey = buildOrderJourney(order);
  const total = new Intl.NumberFormat(format.locale, {
    style: 'currency',
    currency: order.currency.toUpperCase(),
  }).format(order.total_minor / 100);

  return (
    <section
      aria-labelledby="tracked-order-title"
      className="bg-card rounded-lg shadow border border-border p-6 space-y-6"
    >
      <div>
        <h2
          id="tracked-order-title"
          className="text-xl font-serif font-bold text-foreground"
        >
          {t('orderTracking.orderTitle', { reference: order.reference })}
        </h2>
        <p className="text-base text-muted-foreground">
          {t('orderTracking.placedOn', { date: format.day(order.created_at) })}
        </p>
      </div>

      <div
        className={`rounded-lg p-4 text-base ${
          journey.offTrack
            ? 'bg-destructive/10 text-foreground'
            : 'bg-muted text-foreground'
        }`}
      >
        <p className="flex items-start gap-2 font-medium">
          {journey.offTrack && (
            <AlertTriangle className="h-5 w-5 mt-0.5 shrink-0" aria-hidden />
          )}
          {t(`orders.progress.${presentation.reason}`)}
        </p>
        {presentation.paymentDueOnDelivery && (
          <p className="mt-2">
            {t('orders.progress.paymentDueOnDelivery')} ({total})
          </p>
        )}
      </div>

      <ol className="space-y-0" aria-label={t('orderTracking.journeyLabel')}>
        {journey.steps.map((step, index) => {
          const isDone = step.state === 'done';
          const isLast = index === journey.steps.length - 1;
          return (
            <li key={step.id} className="flex gap-3">
              <div className="flex flex-col items-center">
                {isDone ? (
                  <CheckCircle
                    className="h-6 w-6 text-primary shrink-0"
                    aria-hidden
                  />
                ) : (
                  <Circle
                    className="h-6 w-6 text-muted-foreground/50 shrink-0"
                    aria-hidden
                  />
                )}
                {!isLast && (
                  <span
                    className={`w-0.5 flex-1 min-h-8 ${
                      journey.steps[index + 1].state === 'done'
                        ? 'bg-primary'
                        : 'bg-border'
                    }`}
                    aria-hidden
                  />
                )}
              </div>
              <div className="pb-5">
                <p
                  className={`text-base ${
                    isDone
                      ? 'font-medium text-foreground'
                      : 'text-muted-foreground'
                  }`}
                >
                  {t(`orderTracking.steps.${step.id}`)}
                  <span className="sr-only">
                    {' — '}
                    {t(
                      isDone
                        ? 'orderTracking.stepDone'
                        : 'orderTracking.stepUpcoming'
                    )}
                  </span>
                </p>
                <p className="text-sm text-muted-foreground">
                  {step.at
                    ? format.dayTime(step.at)
                    : isDone
                      ? t('orderTracking.stepDone')
                      : t('orderTracking.stepUpcoming')}
                </p>
              </div>
            </li>
          );
        })}
      </ol>

      {(order.tracking || order.estimated_delivery) && (
        <div className="rounded-lg bg-muted p-4 text-base space-y-1">
          {order.tracking && (
            <>
              <p>
                {t('orderTracking.carrier')}{' '}
                <span className="font-medium">
                  {order.tracking.carrier || '—'}
                </span>
              </p>
              <p>
                {t('orderTracking.trackingNumber')}{' '}
                <span className="font-mono">
                  {order.tracking.tracking_number}
                </span>
              </p>
              {order.tracking.tracking_url && (
                <Button asChild variant="outline" className="min-h-12 mt-2">
                  <a
                    href={order.tracking.tracking_url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink className="h-4 w-4 mr-2" aria-hidden />
                    {t('orderTracking.trackParcel')}
                  </a>
                </Button>
              )}
            </>
          )}
          {order.estimated_delivery && (
            <p>
              {t('orderTracking.estimatedDelivery', {
                date: format.day(order.estimated_delivery),
              })}
            </p>
          )}
        </div>
      )}

      <div>
        <h3 className="text-base font-bold text-foreground mb-2">
          {t('orderTracking.items')}
        </h3>
        <ul className="text-base text-muted-foreground space-y-1">
          {order.items.map((item, index) => (
            <li key={`${item.name}-${index}`}>
              {item.quantity} × {item.name || t('orderTracking.unnamedItem')}
            </li>
          ))}
        </ul>
        <p className="text-base font-medium text-foreground mt-3">
          {t('orderTracking.total', { total })}
        </p>
      </div>
    </section>
  );
}

const OrderTracking = () => {
  const { t } = useTranslation('pages');
  const [searchParams] = useSearchParams();
  const orderId = searchParams.get('order_id');
  const [reference, setReference] = useState(searchParams.get('ref') ?? '');
  const [email, setEmail] = useState('');

  const owned = useQuery({
    queryKey: ['order-tracking', orderId],
    queryFn: () => trackOrder({ order_id: orderId as string }),
    enabled: !!orderId,
    retry: false,
  });
  const lookup = useMutation({
    mutationFn: () => trackOrder({ reference, email }),
  });

  const order = lookup.data ?? (lookup.isIdle ? owned.data : null) ?? null;
  const failure = lookup.error ?? (lookup.isIdle ? owned.error : null);
  const notFound =
    !failure &&
    !order &&
    (lookup.isSuccess || (lookup.isIdle && owned.isSuccess));
  const message = failure
    ? t(
        failure instanceof OrderTrackingError && failure.code !== 'failed'
          ? `orderTracking.errors.${failure.code}`
          : 'orderTracking.errors.failed'
      )
    : notFound
      ? t(
          orderId && lookup.isIdle
            ? 'orderTracking.notOwned'
            : 'orderTracking.notFound'
        )
      : '';

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    lookup.mutate();
  };

  return (
    <div className="min-h-dvh bg-background flex flex-col">
      <SEOHelmet
        title={t('orderTracking.seo.title')}
        description={t('orderTracking.seo.description')}
        url="/suivi-commande"
        type="website"
        noindex
      />
      <main className="flex-1 container mx-auto px-4 py-12">
        <div className="max-w-2xl mx-auto space-y-6">
          <div>
            <h1 className="text-3xl font-serif font-bold text-primary mb-2">
              {t('orderTracking.heading')}
            </h1>
            <p className="text-base text-muted-foreground">
              {t('orderTracking.intro')}
            </p>
          </div>

          <form
            onSubmit={onSubmit}
            className="bg-card rounded-lg shadow border border-border p-6 space-y-4"
          >
            <div className="space-y-2">
              <Label htmlFor="tracking-reference" className="text-base">
                {t('orderTracking.referenceLabel')}
              </Label>
              <Input
                id="tracking-reference"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="006FB793"
                autoComplete="off"
                required
                minLength={8}
                maxLength={48}
                aria-describedby="tracking-reference-help"
                className="min-h-12 text-base uppercase"
              />
              <p
                id="tracking-reference-help"
                className="text-sm text-muted-foreground"
              >
                {t('orderTracking.referenceHelp')}
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="tracking-email" className="text-base">
                {t('orderTracking.emailLabel')}
              </Label>
              <Input
                id="tracking-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
                className="min-h-12 text-base"
              />
            </div>
            <Button
              type="submit"
              className="min-h-12 w-full sm:w-auto"
              disabled={lookup.isPending}
            >
              {lookup.isPending
                ? t('orderTracking.searching')
                : t('orderTracking.submit')}
            </Button>
          </form>

          <div aria-live="polite">
            {message && (
              <p
                role="alert"
                className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-base text-foreground"
              >
                {message}{' '}
                <Link to="/contact" className="underline text-primary">
                  {t('orderTracking.contactLink')}
                </Link>
              </p>
            )}
            {owned.isLoading && lookup.isIdle && (
              <Skeleton className="h-64 w-full" />
            )}
            {order && <TrackedOrderCard order={order} />}
          </div>

          <p className="text-base text-muted-foreground">
            {t('orderTracking.accountHint')}{' '}
            <Link to="/orders" className="underline text-primary">
              {t('orderTracking.accountLink')}
            </Link>
          </p>
        </div>
      </main>
      <PageFooter />
    </div>
  );
};

export default OrderTracking;
