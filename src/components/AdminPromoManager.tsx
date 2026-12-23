import {
  BarChart3,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Eye,
  Film,
  Image as ImageIcon,
  Loader2,
  MousePointerClick,
  PauseCircle,
  PlayCircle,
  Plus,
  Power,
  Trash2,
  Trophy,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { apiFetch, type AdminPromoOverview, type AdminPromoProductRecord } from '../lib/api';
import {
  ADMIN_PROMO_MAX_PRODUCTS,
  parsePromoVideoEmbed,
  sanitizeHttpUrl,
} from '../shared/platforms';
import { ConfirmModal } from './ConfirmModal';

interface AdminPromoManagerProps {
  promoData: AdminPromoOverview | null;
  onRefresh: () => Promise<void>;
  onMessage: (msg: string) => void;
}

function PromoTrendChart({
  data,
}: {
  data: AdminPromoOverview['dailySeries'];
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <div className="h-48 flex items-center justify-center text-sm text-slate-400">
        No promo impressions or clicks recorded yet.
      </div>
    );
  }

  const width = 640;
  const height = 210;
  const padLeft = 40;
  const padRight = 18;
  const padTop = 20;
  const padBottom = 34;
  const maxVal = Math.max(4, ...data.map((d) => Math.max(d.impressions, d.clicks)));
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const coords = data.map((d, idx) => {
    const x = padLeft + (data.length === 1 ? chartW / 2 : (idx / (data.length - 1)) * chartW);
    const yImp = padTop + chartH - (d.impressions / maxVal) * chartH;
    const yClk = padTop + chartH - (d.clicks / maxVal) * chartH;
    return { ...d, x, yImp, yClk };
  });

  const impPath = coords.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yImp.toFixed(1)}`).join(' ');
  const clkPath = coords.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yClk.toFixed(1)}`).join(' ');
  const yTicks = [0, Math.round(maxVal / 2), maxVal];

  return (
    <div className="w-full">
      <div className="flex items-center justify-end gap-4 text-xs mb-2">
        <span className="inline-flex items-center gap-1.5 text-slate-600 font-medium">
          <span className="h-2.5 w-2.5 rounded-full bg-purple-600" />
          Impressions
        </span>
        <span className="inline-flex items-center gap-1.5 text-slate-600 font-medium">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
          Clicks
        </span>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-52 overflow-visible" role="img" aria-label="14-day promo impressions and clicks">
        {yTicks.map((tick) => {
          const y = padTop + chartH - (tick / maxVal) * chartH;
          return (
            <g key={tick}>
              <line x1={padLeft} x2={width - padRight} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
              <text x={padLeft - 8} y={y + 4} textAnchor="end" className="fill-slate-400 text-[11px] font-mono-nums">
                {tick}
              </text>
            </g>
          );
        })}

        <path d={impPath} fill="none" stroke="#7c3aed" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d={clkPath} fill="none" stroke="#059669" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

        {coords.map((pt, idx) => (
          <g
            key={pt.date}
            onMouseEnter={() => setHoveredIdx(idx)}
            onMouseLeave={() => setHoveredIdx(null)}
            className="cursor-pointer"
          >
            <circle cx={pt.x} cy={pt.yImp} r={hoveredIdx === idx ? 5.5 : 3.5} className="fill-white stroke-purple-600" strokeWidth={2} />
            <circle cx={pt.x} cy={pt.yClk} r={hoveredIdx === idx ? 5.5 : 3.5} className="fill-white stroke-emerald-600" strokeWidth={2} />
            {(idx % 2 === 0 || idx === coords.length - 1) && (
              <text x={pt.x} y={height - 10} textAnchor="middle" className="fill-slate-500 text-[10px]">
                {pt.label}
              </text>
            )}
            {hoveredIdx === idx && (
              <g transform={`translate(${Math.min(Math.max(pt.x - 62, 8), width - 132)}, ${Math.max(Math.min(pt.yImp, pt.yClk) - 44, 2)})`}>
                <rect width="124" height="36" rx="8" className="fill-slate-900" />
                <text x="62" y="15" textAnchor="middle" className="fill-zinc-300 text-[10px] font-medium">
                  {pt.label}
                </text>
                <text x="62" y="29" textAnchor="middle" className="fill-white text-[10px] font-mono-nums font-bold">
                  {pt.impressions} views · {pt.clicks} clicks
                </text>
              </g>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

export function AdminPromoManager({ promoData, onRefresh, onMessage }: AdminPromoManagerProps) {
  const [savingSettings, setSavingSettings] = useState(false);

  // Add / Edit Form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [mediaType, setMediaType] = useState<'image' | 'video'>('image');
  const [mediaUrl, setMediaUrl] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [sortBy, setSortBy] = useState<'clicks' | 'order'>('clicks');
  const [pendingDelete, setPendingDelete] = useState<AdminPromoProductRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const enabled = promoData?.enabled ?? false;
  const cooldownSeconds = promoData?.cooldownSeconds ?? 15;
  const products = promoData?.products ?? [];
  const summary = promoData?.summary ?? {
    totalProducts: 0,
    activeProducts: 0,
    totalImpressions: 0,
    totalClicks: 0,
    overallCtr: 0,
    today: { impressions: 0, clicks: 0 },
    week: { impressions: 0, clicks: 0 },
    month: { impressions: 0, clicks: 0 },
  };

  const atLimit = !editingId && products.length >= ADMIN_PROMO_MAX_PRODUCTS;

  const sortedProducts = useMemo(() => {
    const copy = [...products];
    if (sortBy === 'clicks') {
      copy.sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions || a.position - b.position);
    } else {
      copy.sort((a, b) => a.position - b.position);
    }
    return copy;
  }, [products, sortBy]);

  const topProduct = useMemo(() => {
    if (products.length === 0) return null;
    return [...products].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)[0];
  }, [products]);

  const maxProductClicks = useMemo(() => Math.max(1, ...products.map((p) => p.clicks)), [products]);
  const videoPreviewMeta = mediaType === 'video' && mediaUrl.trim() ? parsePromoVideoEmbed(mediaUrl) : null;
  const safeImagePreview = mediaType === 'image' ? sanitizeHttpUrl(mediaUrl) : '';

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setTargetUrl('');
    setMediaType('image');
    setMediaUrl('');
    setIsActive(true);
    setFormError('');
  };

  const startEdit = (item: AdminPromoProductRecord) => {
    setEditingId(item.id);
    setTitle(item.title);
    setTargetUrl(item.target_url);
    setMediaType(item.media_type);
    setMediaUrl(item.media_url);
    setIsActive(item.is_active);
    setFormError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleUpdateSettings = async (nextEnabled: boolean, nextCooldown: number) => {
    setSavingSettings(true);
    try {
      await apiFetch('/api/admin/promo-settings', {
        method: 'PUT',
        authMode: 'admin',
        body: JSON.stringify({ enabled: nextEnabled, cooldownSeconds: nextCooldown }),
      });
      await onRefresh();
      onMessage(
        nextEnabled
          ? 'Admin Product Promo is now ON across all free creator links and free digital store Buy Now buttons.'
          : 'Admin Product Promo is now OFF. No admin products will display anywhere.'
      );
    } catch (err) {
      onMessage(err instanceof Error ? err.message : 'Failed to update promo settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSubmitProduct = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanTarget = sanitizeHttpUrl(targetUrl);
    if (!cleanTarget) {
      setFormError('Product Link is compulsory and must start with https:// or http://.');
      return;
    }

    const cleanMedia = sanitizeHttpUrl(mediaUrl);
    if (!cleanMedia) {
      setFormError(`Please enter a valid https:// or http:// embed link for your ${mediaType}.`);
      return;
    }

    setSubmitting(true);
    try {
      if (editingId) {
        await apiFetch(`/api/admin/promo-products/${editingId}`, {
          method: 'PUT',
          authMode: 'admin',
          body: JSON.stringify({
            title: title.trim(),
            targetUrl: cleanTarget,
            mediaType,
            mediaUrl: cleanMedia,
            isActive,
          }),
        });
        onMessage('Admin promo product updated successfully.');
      } else {
        await apiFetch('/api/admin/promo-products', {
          method: 'POST',
          authMode: 'admin',
          body: JSON.stringify({
            title: title.trim(),
            targetUrl: cleanTarget,
            mediaType,
            mediaUrl: cleanMedia,
            isActive,
          }),
        });
        onMessage('Admin promo product added to rotation.');
      }
      resetForm();
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save product.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleProductActive = async (item: AdminPromoProductRecord) => {
    try {
      await apiFetch(`/api/admin/promo-products/${item.id}`, {
        method: 'PUT',
        authMode: 'admin',
        body: JSON.stringify({ isActive: !item.is_active }),
      });
      await onRefresh();
      onMessage(item.is_active ? `Paused "${item.title}".` : `Activated "${item.title}" in rotation.`);
    } catch (err) {
      onMessage(err instanceof Error ? err.message : 'Failed to update product status.');
    }
  };

  const handleDeleteProduct = (item: AdminPromoProductRecord) => {
    setPendingDelete(item);
  };

  const confirmDeleteProduct = async () => {
    if (!pendingDelete) return;
    const item = pendingDelete;
    setDeleting(true);
    try {
      await apiFetch(`/api/admin/promo-products/${item.id}`, {
        method: 'DELETE',
        authMode: 'admin',
      });
      if (editingId === item.id) resetForm();
      setPendingDelete(null);
      await onRefresh();
      onMessage(`Deleted "${item.title}".`);
    } catch (err) {
      onMessage(err instanceof Error ? err.message : 'Failed to delete product.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Master ON/OFF Control & Delay Rule */}
      <section className="rounded-3xl bg-white border border-slate-200 p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-lg font-display font-bold text-slate-950">
                Admin Product Promo Interstitial
              </h2>
              <span
                className={`px-2.5 py-0.5 rounded-lg text-[11px] font-bold font-mono-nums ${
                  enabled && summary.activeProducts > 0
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {products.length}/{ADMIN_PROMO_MAX_PRODUCTS} Products
              </span>
            </div>
            <p className="text-sm text-slate-600 mt-1">
              Rotates 1 product full-screen (10s countdown) on all free creator links &amp; free digital store Buy Now
              clicks. Automatically skipped for Pro users, Tip Jar, Auth, and when 0 products or switched OFF.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-2xl px-3 h-11">
              <span>Delay:</span>
              <select
                value={cooldownSeconds}
                disabled={savingSettings}
                onChange={(e) => handleUpdateSettings(enabled, Number(e.target.value))}
                className="bg-transparent font-semibold text-slate-900 focus:outline-none cursor-pointer"
              >
                <option value={0}>No delay (every click)</option>
                <option value={10}>10s cooldown</option>
                <option value={15}>15s (Recommended)</option>
                <option value={30}>30s cooldown</option>
                <option value={60}>1 min cooldown</option>
                <option value={300}>5 min cooldown</option>
              </select>
            </label>

            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              disabled={savingSettings}
              onClick={() => handleUpdateSettings(!enabled, cooldownSeconds)}
              className={`h-11 px-5 rounded-2xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-60 ${
                enabled
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-slate-200 text-slate-800 hover:bg-slate-300'
              }`}
            >
              {savingSettings ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}
              <span>{enabled ? 'Product Promo: ON' : 'Product Promo: OFF'}</span>
            </button>
          </div>
        </div>

        {/* Analytics KPI Summary */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
          {[
            {
              label: 'Total Impressions',
              value: summary.totalImpressions.toLocaleString('en-NG'),
              sub: 'All-time views',
              icon: Eye,
              accent: 'text-purple-700',
            },
            {
              label: 'Total Clicks',
              value: summary.totalClicks.toLocaleString('en-NG'),
              sub: 'Offer link taps',
              icon: MousePointerClick,
              accent: 'text-emerald-700',
            },
            {
              label: 'Overall CTR',
              value: `${summary.overallCtr.toFixed(1)}%`,
              sub: 'Clicks / Impressions',
              icon: BarChart3,
              accent: 'text-slate-900',
            },
            {
              label: 'Today',
              value: `${summary.today.clicks.toLocaleString('en-NG')} clicks`,
              sub: `${summary.today.impressions.toLocaleString('en-NG')} impressions`,
              icon: CheckCircle2,
              accent: 'text-emerald-700',
            },
            {
              label: 'This Week (7d)',
              value: `${summary.week.clicks.toLocaleString('en-NG')} clicks`,
              sub: `${summary.week.impressions.toLocaleString('en-NG')} impressions`,
              icon: CheckCircle2,
              accent: 'text-slate-900',
            },
            {
              label: 'This Month (30d)',
              value: `${summary.month.clicks.toLocaleString('en-NG')} clicks`,
              sub: `${summary.month.impressions.toLocaleString('en-NG')} impressions`,
              icon: CheckCircle2,
              accent: 'text-slate-900',
            },
          ].map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div key={kpi.label} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-slate-500">{kpi.label}</p>
                  <Icon className="h-3.5 w-3.5 text-slate-400" />
                </div>
                <p className={`text-xl font-display font-extrabold font-mono-nums mt-1.5 ${kpi.accent}`}>
                  {kpi.value}
                </p>
                <p className="text-[11px] font-mono-nums text-slate-500 mt-0.5">{kpi.sub}</p>
              </div>
            );
          })}
        </div>

        {topProduct && topProduct.clicks > 0 && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Trophy className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                  Top Performing Product
                </p>
                <p className="text-sm font-display font-bold text-slate-950 truncate">{topProduct.title}</p>
              </div>
            </div>
            <div className="flex items-center gap-4 text-xs font-mono-nums">
              <span className="text-slate-600">
                <strong className="text-slate-950">{topProduct.impressions.toLocaleString('en-NG')}</strong> views
              </span>
              <span className="text-emerald-800 font-bold">
                <strong>{topProduct.clicks.toLocaleString('en-NG')}</strong> clicks ({topProduct.ctr.toFixed(1)}% CTR)
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Post / Edit Form & 14-Day Trend Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Post / Edit Product Form */}
        <form
          onSubmit={handleSubmitProduct}
          className="lg:col-span-5 rounded-3xl bg-white border border-slate-200 p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <h3 className="text-base font-display font-bold text-slate-950">
              {editingId ? 'Edit Promo Product' : 'Post New Promo Product'}
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-semibold text-slate-500 hover:text-slate-900"
              >
                Cancel Edit
              </button>
            )}
          </div>

          {atLimit && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900">
              Maximum of <strong>{ADMIN_PROMO_MAX_PRODUCTS} products</strong> reached. Edit or delete an existing
              product before adding another.
            </div>
          )}

          <div>
            <label htmlFor="promo-title" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Product Name (For Analytics)
            </label>
            <input
              id="promo-title"
              type="text"
              maxLength={100}
              disabled={atLimit || submitting}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Jumia Oraimo 20,000mAh Power Bank"
              className="w-full h-11 px-4 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:bg-slate-100"
            />
          </div>

          <div>
            <label htmlFor="promo-target-url" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Product Link <span className="text-red-600">* Compulsory</span>
            </label>
            <input
              id="promo-target-url"
              type="url"
              required
              disabled={atLimit || submitting}
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder="https://jforce.jumia.com.ng/s/..."
              className="w-full h-11 px-4 rounded-2xl border border-slate-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:bg-slate-100"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Where the buyer lands immediately when they tap your product image or video.
            </p>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-1.5">
              Display Media Type (Choose Only One)
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={atLimit || submitting}
                onClick={() => {
                  setMediaType('image');
                  if (editingId && mediaType !== 'image') setMediaUrl('');
                }}
                className={`h-11 px-4 rounded-2xl border text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  mediaType === 'image'
                    ? 'bg-slate-950 text-white border-slate-950'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <ImageIcon className="h-4 w-4" />
                <span>Image Embed</span>
              </button>
              <button
                type="button"
                disabled={atLimit || submitting}
                onClick={() => {
                  setMediaType('video');
                  if (editingId && mediaType !== 'video') setMediaUrl('');
                }}
                className={`h-11 px-4 rounded-2xl border text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  mediaType === 'video'
                    ? 'bg-slate-950 text-white border-slate-950'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Film className="h-4 w-4" />
                <span>Video Embed</span>
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="promo-media-url" className="block text-xs font-semibold text-slate-700 mb-1.5">
              {mediaType === 'image' ? 'Image Embed URL (https://...)' : 'Video Embed URL (YouTube, Vimeo, Loom, MP4...)'}
              <span className="text-red-600"> *</span>
            </label>
            <input
              id="promo-media-url"
              type="url"
              required
              disabled={atLimit || submitting}
              value={mediaUrl}
              onChange={(e) => setMediaUrl(e.target.value)}
              placeholder={
                mediaType === 'image'
                  ? 'https://i.imgur.com/... or direct image link'
                  : 'https://youtu.be/... or https://.../promo.mp4'
              }
              className="w-full h-11 px-4 rounded-2xl border border-slate-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:bg-slate-100"
            />
            {mediaType === 'image' && safeImagePreview && (
              <div className="mt-2.5 flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-2">
                <img
                  src={safeImagePreview}
                  alt="Preview"
                  referrerPolicy="no-referrer"
                  className="h-12 w-12 rounded-xl object-cover bg-slate-200 shrink-0"
                />
                <span className="text-xs text-slate-600 truncate">Image embed link ready</span>
              </div>
            )}
            {mediaType === 'video' && videoPreviewMeta && (
              <div className="mt-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-emerald-800 inline-flex items-center gap-1.5">
                <Film className="h-3.5 w-3.5" />
                <span>Detected: {videoPreviewMeta.providerLabel}</span>
              </div>
            )}
          </div>

          <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              disabled={atLimit || submitting}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 rounded accent-emerald-600"
            />
            <span>Active in visitor rotation immediately</span>
          </label>

          {formError && (
            <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700">
              {formError}
            </div>
          )}

          <button
            type="submit"
            disabled={atLimit || submitting}
            className="w-full h-11 rounded-2xl bg-gradient-to-r from-emerald-600 to-purple-700 text-white text-sm font-semibold hover:opacity-95 transition-opacity inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            <span>{editingId ? 'Save Product Changes' : 'Post Promo Product'}</span>
          </button>
        </form>

        {/* 14-Day Trend Chart */}
        <div className="lg:col-span-7 rounded-3xl bg-white border border-slate-200 p-6 flex flex-col justify-between">
          <div>
            <h3 className="text-base font-display font-bold text-slate-950">
              Impressions &amp; Clicks Over Last 14 Days
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Hover over any day to inspect total impressions vs actual affiliate/product clicks.
            </p>
          </div>
          <div className="mt-4">
            <PromoTrendChart data={promoData?.dailySeries ?? []} />
          </div>
        </div>
      </div>

      {/* Posted Products & Per-Product Analytics Table */}
      <section className="rounded-3xl bg-white border border-slate-200 overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-display font-bold text-slate-950">
              Promo Products Performance ({products.length} / {ADMIN_PROMO_MAX_PRODUCTS})
            </h3>
            <p className="text-xs text-slate-500">
              Compare impressions, clicks, CTR %, Today, 7-day, and 30-day performance for every posted product.
            </p>
          </div>

          <div className="inline-flex items-center rounded-xl border border-slate-200 p-1 bg-slate-50 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setSortBy('clicks')}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                sortBy === 'clicks' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600'
              }`}
            >
              Top Clicks First
            </button>
            <button
              type="button"
              onClick={() => setSortBy('order')}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                sortBy === 'order' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600'
              }`}
            >
              Rotation Order
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">Product</th>
                <th className="px-4 py-3 font-semibold">Type</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Impressions</th>
                <th className="px-4 py-3 font-semibold text-right">Clicks</th>
                <th className="px-4 py-3 font-semibold text-right">CTR</th>
                <th className="px-4 py-3 font-semibold text-right">Today</th>
                <th className="px-4 py-3 font-semibold text-right">7d</th>
                <th className="px-4 py-3 font-semibold text-right">30d</th>
                <th className="px-5 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedProducts.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-5 py-10 text-center text-slate-500">
                    No admin products posted yet. Add up to {ADMIN_PROMO_MAX_PRODUCTS} affiliate or promo products above —
                    nothing displays on user pages while empty.
                  </td>
                </tr>
              ) : (
                sortedProducts.map((item, idx) => {
                  const pctBar = item.clicks > 0 ? Math.max(6, Math.round((item.clicks / maxProductClicks) * 100)) : 0;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5 max-w-[260px]">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono-nums font-bold text-slate-400 shrink-0">
                            #{idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-slate-900 truncate">{item.title}</p>
                            <a
                              href={item.target_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] font-mono text-emerald-700 hover:underline inline-flex items-center gap-1 max-w-full truncate"
                            >
                              <span className="truncate">{item.target_url}</span>
                              <ExternalLink className="h-3 w-3 shrink-0" />
                            </a>
                            <div className="h-1.5 w-full rounded-full bg-slate-100 mt-1.5 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-purple-600"
                                style={{ width: `${pctBar}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs font-semibold">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 uppercase text-[10px]">
                          {item.media_type === 'video' ? (
                            <Film className="h-3 w-3" />
                          ) : (
                            <ImageIcon className="h-3 w-3" />
                          )}
                          {item.media_type}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs font-semibold">
                        {item.is_active ? (
                          <span className="text-emerald-700">Active</span>
                        ) : (
                          <span className="text-slate-400">Paused</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono-nums text-slate-700">
                        {item.impressions.toLocaleString('en-NG')}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono-nums font-bold text-emerald-700">
                        {item.clicks.toLocaleString('en-NG')}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono-nums text-slate-700">
                        {item.ctr.toFixed(1)}%
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono-nums text-xs text-slate-600">
                        {item.today_clicks}/{item.today_impressions}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono-nums text-xs text-slate-600">
                        {item.week_clicks}/{item.week_impressions}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono-nums text-xs text-slate-600">
                        {item.month_clicks}/{item.month_impressions}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleProductActive(item)}
                          title={item.is_active ? 'Pause product' : 'Resume product'}
                          className="h-8 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          {item.is_active ? <PauseCircle className="h-3.5 w-3.5" /> : <PlayCircle className="h-3.5 w-3.5" />}
                          <span>{item.is_active ? 'Pause' : 'Resume'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => startEdit(item)}
                          className="h-8 px-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteProduct(item)}
                          className="h-8 px-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmModal
        open={Boolean(pendingDelete)}
        title="Delete Promo Product"
        message={
          pendingDelete
            ? `Delete "${pendingDelete.title}" and its click/impression history? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete Product"
        tone="danger"
        loading={deleting}
        onConfirm={confirmDeleteProduct}
        onCancel={() => {
          if (!deleting) setPendingDelete(null);
        }}
      />
    </div>
  );
}
