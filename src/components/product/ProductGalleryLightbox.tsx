import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ProductImage } from '@/components/ui/GlobalImage';
import { cn } from '@/lib/utils';

interface ProductGalleryLightboxProps {
  images: string[];
  productName: string;
  /** Short text shown under the photo. */
  description?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  index: number;
  onIndexChange: (index: number) => void;
}

/**
 * Enlarged product gallery: one photo at a time with zoom (tap or button,
 * then scroll/drag to pan), previous/next, thumbnails and a description.
 */
export const ProductGalleryLightbox = ({
  images,
  productName,
  description,
  open,
  onOpenChange,
  index,
  onIndexChange,
}: ProductGalleryLightboxProps) => {
  const { t } = useTranslation('pages');
  const [zoomed, setZoomed] = useState(false);
  const total = images.length;
  const current = Math.min(Math.max(index, 0), Math.max(total - 1, 0));

  // A new photo, or reopening the gallery, always starts unzoomed.
  useEffect(() => {
    setZoomed(false);
  }, [current, open]);

  const go = useCallback(
    (step: number) => {
      if (total < 2) return;
      onIndexChange((current + step + total) % total);
    },
    [current, total, onIndexChange]
  );

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowRight') go(1);
    if (event.key === 'ArrowLeft') go(-1);
  };

  if (total === 0) return null;

  const counter = t('productDetail.images.photoCount', {
    current: current + 1,
    total,
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[95vh] w-[calc(100%-1rem)] max-w-5xl flex-col gap-3 p-3 sm:p-5"
        onKeyDown={handleKeyDown}
      >
        <DialogHeader className="pr-10 text-left">
          <DialogTitle className="font-serif text-lg sm:text-xl">
            {productName}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t('productDetail.images.fullSizeDescription')}
          </DialogDescription>
        </DialogHeader>

        <div className="relative">
          <div
            data-testid="gallery-zoom-area"
            className={cn(
              'h-[50vh] rounded-lg bg-muted sm:h-[62vh]',
              zoomed
                ? 'cursor-zoom-out overflow-auto overscroll-contain'
                : 'flex cursor-zoom-in items-center justify-center overflow-hidden'
            )}
            onClick={() => setZoomed((value) => !value)}
          >
            <ProductImage
              key={images[current]}
              src={images[current]}
              alt={`${productName} - ${counter}`}
              className={
                zoomed
                  ? 'h-auto w-[200%] max-w-none'
                  : 'max-h-full max-w-full object-contain'
              }
            />
          </div>

          {total > 1 && (
            <>
              <Button
                type="button"
                variant="ghost"
                className="absolute left-2 top-1/2 h-12 w-12 -translate-y-1/2 rounded-full bg-background/85 p-0 shadow-md hover:bg-background"
                onClick={() => go(-1)}
                aria-label={t('productDetail.images.previous')}
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="absolute right-2 top-1/2 h-12 w-12 -translate-y-1/2 rounded-full bg-background/85 p-0 shadow-md hover:bg-background"
                onClick={() => go(1)}
                aria-label={t('productDetail.images.next')}
              >
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </Button>
            </>
          )}
        </div>

        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground" aria-live="polite">
              {counter}
            </p>
            {description && (
              <p className="mt-1 line-clamp-3 text-base text-muted-foreground">
                {description}
              </p>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-12 shrink-0 gap-2"
            aria-pressed={zoomed}
            onClick={() => setZoomed((value) => !value)}
          >
            {zoomed ? (
              <ZoomOut className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ZoomIn className="h-4 w-4" aria-hidden="true" />
            )}
            {zoomed
              ? t('productDetail.images.zoomOut')
              : t('productDetail.images.zoomIn')}
          </Button>
        </div>

        {total > 1 && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {images.map((image, i) => (
              <button
                key={image + i}
                type="button"
                onClick={() => onIndexChange(i)}
                aria-label={`${t('productDetail.images.viewImage')} ${i + 1}`}
                aria-current={i === current ? 'true' : undefined}
                className={cn(
                  'h-16 w-16 shrink-0 overflow-hidden rounded-md border-2 transition-colors',
                  i === current
                    ? 'border-primary'
                    : 'border-border hover:border-muted-foreground'
                )}
              >
                <ProductImage
                  src={image}
                  alt=""
                  className="h-full w-full object-cover"
                />
              </button>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default ProductGalleryLightbox;
