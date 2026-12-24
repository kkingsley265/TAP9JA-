import {
  Crown,
  ExternalLink,
  Eye,
  EyeOff,
  Link2,
  Loader2,
  ShieldAlert,
  ShoppingBag,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch, type AdminUserDetails } from '../lib/api';
import { formatNairaFromKobo, PRODUCT_TYPES } from '../shared/platforms';
import { ConfirmModal } from './ConfirmModal';

interface AdminUserDetailsDrawerProps {
  userId: string | null;
  onClose: () => void;
  onUpdated: () => Promise<void>;
  onMessage: (msg: string) => void;
  onInspectAbuse?: (userId: string) => void;
}

type ConfirmAction =
  | { kind: 'revoke_pro'; label: string }
  | { kind: 'delete_link'; id: string; title: string }
  | { kind: 'delete_product'; id: string; title: string }
  | null;

export function AdminUserDetailsDrawer({
  userId,
  onClose,
  onUpdated,
  onMessage,
  onInspectAbuse,
}: AdminUserDetailsDrawerProps) {
  const [details, setDetails] = useState<AdminUserDetails | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [customDays, setCustomDays] = useState('30');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);

  const loadDetails = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<AdminUserDetails>(
        `/api/admin/users/${encodeURIComponent(userId)}/details`,
        { authMode: 'admin' }
      );
      setDetails(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load creator details.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setDetails(null);
      setError('');
      setConfirmAction(null);
      return;
    }
    loadDetails();
  }, [userId, loadDetails]);

  useEffect(() => {
    if (!userId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyKey && !confirmAction) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [userId, busyKey, confirmAction, onClose]);

  if (!userId) return null;

  const handleGrantPro = async (days: number) => {
    if (!details) return;
    const safeDays = Math.round(days);
    if (!Number.isFinite(safeDays) || safeDays < 1 || safeDays > 365) {
      setError('Enter a whole number of days between 1 and 365.');
      return;
    }
    setBusyKey('grant_pro');
    setError('');
    try {
      const res = await apiFetch<{ pro_expires_at: string }>(
        `/api/admin/users/${encodeURIComponent(details.user.id)}/grant-pro`,
        {
          method: 'POST',
          authMode: 'admin',
          body: JSON.stringify({ days: safeDays }),
        }
      );
      onMessage(
        `Granted +${safeDays} Pro day(s) to @${details.user.username} (expires ${new Date(
          res.pro_expires_at
        ).toLocaleDateString('en-NG')}).`
      );
      await Promise.all([loadDetails(), onUpdated()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to grant Pro.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleLink = async (linkId: string, currentlyActive: boolean) => {
    setBusyKey(`link:${linkId}`);
    setError('');
    try {
      await apiFetch(`/api/admin/links/${encodeURIComponent(linkId)}/toggle`, {
        method: 'POST',
        authMode: 'admin',
      });
      onMessage(currentlyActive ? 'Link hidden from public profile.' : 'Link restored to public profile.');
      await Promise.all([loadDetails(), onUpdated()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle link visibility.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleProduct = async (productId: string, currentlyActive: boolean) => {
    setBusyKey(`prod:${productId}`);
    setError('');
    try {
      await apiFetch(`/api/admin/products/${encodeURIComponent(productId)}/toggle`, {
        method: 'POST',
        authMode: 'admin',
      });
      onMessage(currentlyActive ? 'Product hidden from public store.' : 'Product restored to public store.');
      await Promise.all([loadDetails(), onUpdated()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle product visibility.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleExecuteConfirm = async () => {
    if (!confirmAction || !details) return;
    setBusyKey('confirm');
    setError('');
    try {
      if (confirmAction.kind === 'revoke_pro') {
        await apiFetch(`/api/admin/users/${encodeURIComponent(details.user.id)}/revoke-pro`, {
          method: 'POST',
          authMode: 'admin',
        });
        onMessage(`Revoked Pro status from @${details.user.username}.`);
      } else if (confirmAction.kind === 'delete_link') {
        await apiFetch(`/api/admin/links/${encodeURIComponent(confirmAction.id)}`, {
          method: 'DELETE',
          authMode: 'admin',
        });
        onMessage(`Deleted link "${confirmAction.title}".`);
      } else if (confirmAction.kind === 'delete_product') {
        await apiFetch(`/api/admin/products/${encodeURIComponent(confirmAction.id)}`, {
          method: 'DELETE',
          authMode: 'admin',
        });
        onMessage(`Deleted product "${confirmAction.title}".`);
      }
      setConfirmAction(null);
      await Promise.all([loadDetails(), onUpdated()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const user = details?.user;

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-950/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-details-drawer-title"
      onClick={() => {
        if (!busyKey) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl h-full bg-white border-l border-slate-200 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-slate-50/70">
          <div className="min-w-0">
            <h3 id="user-details-drawer-title" className="text-base font-display font-bold text-slate-950 truncate">
              {user ? `@${user.username}` : 'Creator Details'}
            </h3>
            <p className="text-xs text-slate-500 truncate">
              {user ? `${user.name} · ${user.email}` : 'Loading creator profile...'}
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={onClose}
            aria-label="Close creator details"
            className="h-9 w-9 rounded-xl text-slate-500 hover:bg-slate-200/70 inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          {loading && !details ? (
            <div className="py-16 flex justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
            </div>
          ) : details && user ? (
            <>
              {/* Earnings & Stats Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">Pending</p>
                  <p className="text-sm font-display font-extrabold font-mono-nums text-emerald-700 mt-1">
                    {formatNairaFromKobo(user.pending_balance_kobo)}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">Total Earned</p>
                  <p className="text-sm font-display font-extrabold font-mono-nums text-slate-950 mt-1">
                    {formatNairaFromKobo(user.total_earnings_kobo)}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">Tips ({details.stats.tipsCount})</p>
                  <p className="text-sm font-display font-bold font-mono-nums text-purple-700 mt-1">
                    {formatNairaFromKobo(details.stats.tipEarningsKobo)}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">Sales ({details.stats.salesCount})</p>
                  <p className="text-sm font-display font-bold font-mono-nums text-emerald-700 mt-1">
                    {formatNairaFromKobo(details.stats.storeEarningsKobo)}
                  </p>
                </div>
              </div>

              {/* Anti-Abuse Quick Summary */}
              <div className="rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`px-2 py-0.5 rounded-md font-bold ${
                      details.antiAbuse.email_verified
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {details.antiAbuse.email_verified ? 'Email Verified' : 'Unverified'}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-md font-bold capitalize ${
                      details.antiAbuse.account_status === 'restricted'
                        ? 'bg-red-100 text-red-700'
                        : details.antiAbuse.account_status === 'suspect'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {details.antiAbuse.account_status}
                  </span>
                  <span className="font-mono-nums font-semibold text-slate-600">
                    Score: {details.antiAbuse.abuse_score} · Events: {details.antiAbuse.eventsCount}
                  </span>
                </div>
                {onInspectAbuse && (
                  <button
                    type="button"
                    onClick={() => onInspectAbuse(user.id)}
                    className="h-8 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Inspect Anti-Abuse
                  </button>
                )}
              </div>

              {/* Pro Membership Controls */}
              <div className="rounded-2xl border border-purple-200 bg-purple-50/50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Crown className="h-4 w-4 text-purple-700" />
                    <h4 className="text-sm font-display font-bold text-slate-950">Pro Membership Controls</h4>
                  </div>
                  <span className="text-xs font-semibold text-purple-800">
                    {user.is_pro && user.pro_expires_at
                      ? `Active · Expires ${new Date(user.pro_expires_at).toLocaleDateString('en-NG')}`
                      : 'Free Plan'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={Boolean(busyKey)}
                    onClick={() => handleGrantPro(30)}
                    className="h-9 px-3.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    {busyKey === 'grant_pro' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>+30 Days</span>
                  </button>
                  <div className="inline-flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={customDays}
                      onChange={(e) => setCustomDays(e.target.value)}
                      aria-label="Custom Pro days"
                      className="h-9 w-20 px-2.5 rounded-xl border border-slate-200 bg-white text-xs font-mono-nums focus:outline-none focus:ring-2 focus:ring-purple-500/30"
                    />
                    <button
                      type="button"
                      disabled={Boolean(busyKey)}
                      onClick={() => handleGrantPro(Number(customDays))}
                      className="h-9 px-3 rounded-xl bg-white border border-purple-200 hover:bg-purple-100 text-purple-800 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      Grant Days
                    </button>
                  </div>
                  {user.is_pro && (
                    <button
                      type="button"
                      disabled={Boolean(busyKey)}
                      onClick={() =>
                        setConfirmAction({
                          kind: 'revoke_pro',
                          label: `Revoke Pro membership from @${user.username}? They will revert to the Free plan immediately.`,
                        })
                      }
                      className="h-9 px-3.5 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-xs font-semibold ml-auto disabled:opacity-50 cursor-pointer"
                    >
                      Revoke Pro
                    </button>
                  )}
                </div>
              </div>

              {/* Links Moderation */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <Link2 className="h-4 w-4 text-slate-600" />
                  <h4 className="text-sm font-display font-bold text-slate-950">
                    Links ({details.links.length})
                  </h4>
                </div>
                {details.links.length === 0 ? (
                  <p className="text-xs text-slate-500 rounded-2xl border border-slate-200 px-4 py-5 text-center">
                    No links created yet.
                  </p>
                ) : (
                  <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                    {details.links.map((link) => (
                      <div key={link.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-xs font-bold text-slate-900 truncate">{link.title}</p>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                link.is_active
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-200 text-slate-600'
                              }`}
                            >
                              {link.is_active ? 'Visible' : 'Hidden'}
                            </span>
                          </div>
                          <a
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] font-mono text-slate-500 hover:text-emerald-700 inline-flex items-center gap-1 max-w-full truncate"
                          >
                            <span className="truncate">{link.url}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                          <p className="text-[10px] font-mono-nums text-slate-400 mt-0.5">
                            {link.platform} · {link.clicks} clicks
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={busyKey === `link:${link.id}`}
                            onClick={() => handleToggleLink(link.id, link.is_active)}
                            className="h-8 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            {link.is_active ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            <span>{link.is_active ? 'Hide' : 'Show'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(busyKey)}
                            onClick={() =>
                              setConfirmAction({
                                kind: 'delete_link',
                                id: link.id,
                                title: link.title,
                              })
                            }
                            className="h-8 px-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Products Moderation (Strictly NO delivery links) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShoppingBag className="h-4 w-4 text-slate-600" />
                    <h4 className="text-sm font-display font-bold text-slate-950">
                      Digital Store Products ({details.products.length})
                    </h4>
                  </div>
                  <span className="text-[11px] font-medium text-slate-400">
                    Delivery links stay hidden
                  </span>
                </div>
                {details.products.length === 0 ? (
                  <p className="text-xs text-slate-500 rounded-2xl border border-slate-200 px-4 py-5 text-center">
                    No digital products listed yet.
                  </p>
                ) : (
                  <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                    {details.products.map((p) => (
                      <div key={p.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-xs font-bold text-slate-900 truncate">{p.title}</p>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                p.is_active
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-200 text-slate-600'
                              }`}
                            >
                              {p.is_active ? 'Visible' : 'Hidden'}
                            </span>
                          </div>
                          <p className="text-[11px] font-mono-nums text-slate-500 mt-0.5">
                            {PRODUCT_TYPES[p.product_type]?.shortLabel || p.product_type} ·{' '}
                            {formatNairaFromKobo(p.price_kobo)} · {p.sales_count} sale(s)
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={busyKey === `prod:${p.id}`}
                            onClick={() => handleToggleProduct(p.id, p.is_active)}
                            className="h-8 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            {p.is_active ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            <span>{p.is_active ? 'Hide' : 'Show'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(busyKey)}
                            onClick={() =>
                              setConfirmAction({
                                kind: 'delete_product',
                                id: p.id,
                                title: p.title,
                              })
                            }
                            className="h-8 px-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Creator Payout History */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-slate-600" />
                  <h4 className="text-sm font-display font-bold text-slate-950">
                    Payout History ({details.payouts.length})
                  </h4>
                </div>
                {details.payouts.length === 0 ? (
                  <p className="text-xs text-slate-500 rounded-2xl border border-slate-200 px-4 py-5 text-center">
                    No completed payouts for this creator yet.
                  </p>
                ) : (
                  <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                    {details.payouts.map((pay) => (
                      <div key={pay.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 truncate">
                            {pay.bank_name} · <span className="font-mono-nums">{pay.account_number}</span>
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">{pay.account_name}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono-nums font-bold text-emerald-700">
                            {formatNairaFromKobo(pay.amount_kobo)}
                          </p>
                          <p className="text-[10px] font-mono-nums text-slate-400">
                            {new Date(pay.paid_at).toLocaleDateString('en-NG')}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>

      <ConfirmModal
        open={Boolean(confirmAction)}
        title={
          confirmAction?.kind === 'revoke_pro'
            ? 'Revoke Pro Membership'
            : confirmAction?.kind === 'delete_link'
              ? 'Delete Link'
              : 'Delete Product'
        }
        message={
          confirmAction?.kind === 'revoke_pro'
            ? confirmAction.label
            : confirmAction?.kind === 'delete_link'
              ? `Permanently delete link "${confirmAction.title}"? This cannot be undone.`
              : confirmAction?.kind === 'delete_product'
                ? `Permanently delete product "${confirmAction.title}"? This cannot be undone.`
                : ''
        }
        confirmLabel={confirmAction?.kind === 'revoke_pro' ? 'Revoke Pro' : 'Delete'}
        tone="danger"
        loading={busyKey === 'confirm'}
        onConfirm={handleExecuteConfirm}
        onCancel={() => {
          if (busyKey !== 'confirm') setConfirmAction(null);
        }}
      />
    </div>
  );
}
