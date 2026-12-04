import { ArrowRight, Clock, ExternalLink, ShoppingBag } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { PublicPromoProduct } from '../lib/api';
import { parsePromoVideoEmbed, sanitizeHttpUrl } from '../shared/platforms';

export const ADMIN_PROMO_COUNTDOWN_SECONDS = 10;

interface AdminPromoModalProps {
  open: boolean;
  product: PublicPromoProduct | null;
  destinationType: 'link' | 'store';
  destinationLabel: string;
  destinationUrl?: string;
  onImpression: (product: PublicPromoProduct) => void;
  onProductClick: (product: PublicPromoProduct) => void;
  onContinue: () => void;
}

export function AdminPromoModal({
  open,
  product,
  destinationType,
  destinationLabel,
  destinationUrl,
  onImpression,
  onProductClick,
  onContinue,
}: AdminPromoModalProps) {
  const [secondsLeft, setSecondsLeft] = useState(ADMIN_PROMO_COUNTDOWN_SECONDS);
  const [imgError, setImgError] = useState(false);
  const trackedImpressionKeyRef = useRef<string>('');
  const onImpressionRef = useRef(onImpression);

  useEffect(() => {
    onImpressionRef.current = onImpression;
  }, [onImpression]);

  useEffect(() => {
    if (!open || !product) {
      trackedImpressionKeyRef.current = '';
      setImgError(false);
      return;
    }

    setSecondsLeft(ADMIN_PROMO_COUNTDOWN_SECONDS);
    setImgError(false);

    if (trackedImpressionKeyRef.current !== product.id) {
      trackedImpressionKeyRef.current = product.id;
      onImpressionRef.current(product);
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      window.clearInterval(timer);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, product]);

  if (!open || !product) return null;

  const safeOfferUrl = sanitizeHttpUrl(product.target_url) || '#';
  const safeMediaUrl = sanitizeHttpUrl(product.media_url);
  const safeDestUrl = sanitizeHttpUrl(destinationUrl) || '#';
  const videoEmbed = product.media_type === 'video' ? parsePromoVideoEmbed(safeMediaUrl) : null;

  let offerHost = 'Sponsored Product';
  try {
    if (safeOfferUrl !== '#') {
      offerHost = new URL(safeOfferUrl).hostname.replace(/^www\./, '');
    }
  } catch {
    offerHost = 'Sponsored Product';
  }

  const canContinue = secondsLeft <= 0;

  return (
    <div
      className="fixed inset-0 z-[70] w-screen h-screen bg-black text-white flex flex-col select-none"
      role="dialog"
      aria-modal="true"
      aria-label={`Featured Product: ${product.title}`}
    >
      {/* Top Overlay Bar */}
      <header className="relative z-20 shrink-0 px-4 sm:px-6 py-3 bg-gradient-to-b from-black/95 via-black/80 to-black/50 border-b border-white/10 flex items-center justify-between gap-3">
        <div className="min-w-0 flex items-center gap-2.5">
          <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/35 text-[10px] font-bold uppercase tracking-wider text-emerald-300 shrink-0">
            Featured
          </span>
          <p className="text-xs sm:text-sm font-display font-semibold text-white truncate">
            {product.title}
          </p>
        </div>

        <div className="shrink-0">
          {!canContinue ? (
            <div className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 border border-white/15 px-3 py-1.5 text-xs font-mono-nums font-semibold text-zinc-200">
              <Clock className="h-3.5 w-3.5 text-emerald-400 animate-pulse" />
              <span>Continue in {secondsLeft}s</span>
            </div>
          ) : destinationType === 'link' ? (
            <a
              href={safeDestUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onContinue}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white text-slate-950 hover:bg-emerald-50 px-4 py-2 text-xs sm:text-sm font-display font-bold shadow-lg transition-all"
            >
              <span>Continue</span>
              <ArrowRight className="h-4 w-4" />
            </a>
          ) : (
            <button
              type="button"
              onClick={onContinue}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white text-slate-950 hover:bg-emerald-50 px-4 py-2 text-xs sm:text-sm font-display font-bold shadow-lg transition-all cursor-pointer"
            >
              <span>Continue</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {/* Main Full-Screen Media Canvas */}
      <div className="relative flex-1 min-h-0 w-full flex items-center justify-center bg-black overflow-hidden">
        {product.media_type === 'image' ? (
          <a
            href={safeOfferUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onProductClick(product)}
            className="w-full h-full flex items-center justify-center p-2 sm:p-4 group cursor-pointer"
            title={`Open ${product.title} (${offerHost})`}
          >
            {safeMediaUrl && !imgError ? (
              <img
                src={safeMediaUrl}
                alt={product.title}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="max-w-full max-h-full w-full h-full object-contain transition-transform duration-300 group-hover:scale-[1.01]"
              />
            ) : (
              <div className="max-w-md w-full rounded-3xl border border-white/15 bg-zinc-900/90 p-8 text-center space-y-4">
                <div className="mx-auto h-14 w-14 rounded-2xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center">
                  <ShoppingBag className="h-7 w-7" />
                </div>
                <div>
                  <h2 className="text-xl font-display font-bold text-white">{product.title}</h2>
                  <p className="text-xs text-zinc-400 mt-1">{offerHost}</p>
                </div>
                <span className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-500 to-purple-600 px-5 py-3 text-sm font-bold text-white">
                  <span>View Product Offer</span>
                  <ExternalLink className="h-4 w-4" />
                </span>
              </div>
            )}
          </a>
        ) : videoEmbed?.kind === 'video' ? (
          <a
            href={safeOfferUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onProductClick(product)}
            className="w-full h-full flex items-center justify-center bg-black cursor-pointer"
            title={`Open ${product.title} (${offerHost})`}
          >
            <video
              src={videoEmbed.src}
              autoPlay
              muted
              loop
              playsInline
              className="w-full h-full object-contain"
            />
          </a>
        ) : videoEmbed ? (
          <div className="relative w-full h-full flex items-center justify-center bg-black p-2 sm:p-6">
            <a
              href={safeOfferUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onProductClick(product)}
              aria-label={`Open ${product.title}`}
              className="absolute inset-0 z-0 cursor-pointer"
            />
            <div className="relative z-10 w-full h-full max-w-5xl max-h-full flex items-center justify-center">
              <iframe
                src={videoEmbed.src}
                title={product.title}
                className="w-full h-full rounded-xl border-0 bg-black"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            </div>
          </div>
        ) : (
          <a
            href={safeOfferUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onProductClick(product)}
            className="max-w-md w-full mx-4 rounded-3xl border border-white/15 bg-zinc-900 p-8 text-center space-y-4"
          >
            <h2 className="text-xl font-display font-bold text-white">{product.title}</h2>
            <p className="text-xs text-zinc-400">{offerHost}</p>
            <span className="inline-flex items-center gap-2 rounded-2xl bg-emerald-500 px-5 py-3 text-sm font-bold text-slate-950">
              <span>Visit Product</span>
              <ExternalLink className="h-4 w-4" />
            </span>
          </a>
        )}
      </div>

      {/* Bottom Action Bar: Keeps Product Offer clickable + unlocks Continue once countdown finishes */}
      <footer className="relative z-20 shrink-0 px-4 sm:px-6 py-3.5 bg-gradient-to-t from-black via-black/95 to-black/75 border-t border-white/10">
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
          <a
            href={safeOfferUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onProductClick(product)}
            className="flex-1 min-w-0 h-11 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-purple-600 hover:opacity-95 text-white text-xs sm:text-sm font-display font-bold inline-flex items-center justify-between gap-3 transition-opacity"
          >
            <span className="truncate">Tap to Open Offer · {product.title}</span>
            <span className="inline-flex items-center gap-1 text-[11px] bg-black/25 px-2.5 py-1 rounded-lg shrink-0">
              <span>{offerHost}</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </span>
          </a>

          {canContinue ? (
            destinationType === 'link' ? (
              <a
                href={safeDestUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onContinue}
                className="h-11 px-5 rounded-2xl bg-white text-slate-950 hover:bg-emerald-50 text-xs sm:text-sm font-display font-extrabold inline-flex items-center justify-center gap-2 shadow-lg shrink-0 transition-all"
              >
                <span>Continue to {destinationLabel || 'Link'}</span>
                <ArrowRight className="h-4 w-4" />
              </a>
            ) : (
              <button
                type="button"
                onClick={onContinue}
                className="h-11 px-5 rounded-2xl bg-white text-slate-950 hover:bg-emerald-50 text-xs sm:text-sm font-display font-extrabold inline-flex items-center justify-center gap-2 shadow-lg shrink-0 transition-all cursor-pointer"
              >
                <span>Continue to Buy Now</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            )
          ) : (
            <div className="h-11 px-4 rounded-2xl bg-white/10 border border-white/10 text-xs font-mono-nums font-semibold text-zinc-300 inline-flex items-center justify-center gap-2 shrink-0">
              <Clock className="h-3.5 w-3.5 text-emerald-400" />
              <span>Continue button unlocks in {secondsLeft}s</span>
            </div>
          )}
        </div>
      </footer>
    </div>
  );
}
