import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Sparkles, Check } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { Product } from '@/shared/interfaces/Iproduct.interface';
import {
  generateProductDescription,
  ProductDescriptionError,
  productDescriptionInputSchema,
} from '@/services/productDescriptionApi';

interface Props {
  product: Partial<Product>;
  onApply: (description: string) => void;
  onBusyChange?: (busy: boolean) => void;
}

const errorKeys: Record<string, string> = {
  unauthorized: 'unauthorized',
  forbidden: 'forbidden',
  payment_required: 'credits',
  rate_limited: 'rateLimit',
  authentication_error: 'unavailable',
  configuration_error: 'unavailable',
  permission_denied: 'unavailable',
  refused: 'refused',
  incomplete: 'incomplete',
};

export function ProductDescriptionGenerator({
  product,
  onApply,
  onBusyChange,
}: Props) {
  const { t } = useTranslation('aiProduct', { lng: 'fr' });
  const id = useId();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState('');
  const [details, setDetails] = useState({
    technique: '',
    origin: '',
    productionTime: '',
    facts: '',
  });

  const generate = async () => {
    if (running.current) return;
    const parsed = productDescriptionInputSchema.safeParse({
      name: product.name ?? '',
      category: product.category ?? '',
      material: product.material ?? '',
      artisan: product.artisan ?? '',
      color: product.color ?? '',
      dimensions: product.dimensions_cm ?? '',
      care: product.care ?? '',
      ...details,
      facts: [product.details, product.artisan_story, details.facts]
        .filter(Boolean)
        .join('\n'),
    });
    if (!parsed.success) {
      setError(t('required'));
      return;
    }
    running.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setError('');
    setDraft('');
    setComplete(false);
    try {
      const result = await generateProductDescription(parsed.data, setDraft);
      setDraft(result);
      setComplete(true);
    } catch (failure) {
      const key =
        failure instanceof ProductDescriptionError
          ? errorKeys[failure.code]
          : undefined;
      setError(t(key ?? 'failed'));
    } finally {
      running.current = false;
      setBusy(false);
      onBusyChange?.(false);
    }
  };

  return (
    <section className="space-y-4 border-t pt-4" aria-busy={busy}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {(['technique', 'origin', 'productionTime'] as const).map((field) => (
          <div key={field} className="space-y-2">
            <Label htmlFor={`${id}-${field}`}>{t(field)}</Label>
            <Input
              id={`${id}-${field}`}
              value={details[field]}
              maxLength={2000}
              disabled={busy}
              className="min-h-12 text-base"
              onChange={(event) =>
                setDetails((previous) => ({
                  ...previous,
                  [field]: event.target.value,
                }))
              }
            />
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-facts`}>{t('facts')}</Label>
        <Textarea
          id={`${id}-facts`}
          value={details.facts}
          maxLength={2000}
          disabled={busy}
          className="text-base"
          rows={3}
          onChange={(event) =>
            setDetails((previous) => ({
              ...previous,
              facts: event.target.value,
            }))
          }
        />
      </div>
      <Button
        type="button"
        variant="outline"
        disabled={busy}
        onClick={generate}
        className="min-h-12 h-auto w-full whitespace-normal py-3 sm:w-auto"
      >
        {busy ? (
          <Loader2
            className="h-4 w-4 animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />
        ) : (
          <Sparkles className="h-4 w-4" aria-hidden="true" />
        )}
        {t(busy ? 'generating' : 'generate')}
      </Button>
      {busy && (
        <p role="status" className="text-base text-muted-foreground">
          {t('generating')}
        </p>
      )}
      {error && (
        <p role="alert" className="text-base text-destructive">
          {error}
        </p>
      )}
      {(draft || complete) && (
        <div className="space-y-3">
          <Label htmlFor={`${id}-preview`}>{t('preview')}</Label>
          <Textarea
            id={`${id}-preview`}
            value={draft}
            readOnly={busy}
            rows={9}
            className="text-base"
            onChange={(event) => setDraft(event.target.value)}
          />
          <Button
            type="button"
            disabled={busy || !complete || !draft.trim()}
            className="min-h-12"
            onClick={() => {
              onApply(draft);
              toast.success(t('applied'));
            }}
          >
            <Check className="h-4 w-4" aria-hidden="true" />
            {t('apply')}
          </Button>
        </div>
      )}
    </section>
  );
}
