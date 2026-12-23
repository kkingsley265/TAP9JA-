import {
  CheckCircle2,
  Loader2,
  MailCheck,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch, type AdminUserAbuseDetails } from '../lib/api';

interface AdminUserAbuseModalProps {
  userId: string | null;
  onClose: () => void;
  onUpdated: () => Promise<void>;
  onMessage: (msg: string) => void;
}

export function AdminUserAbuseModal({
  userId,
  onClose,
  onUpdated,
  onMessage,
}: AdminUserAbuseModalProps) {
  const [details, setDetails] = useState<AdminUserAbuseDetails | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyAction, setBusyAction] = useState<'verify' | 'reset' | 'restrict' | null>(null);
  const [restrictReason, setRestrictReason] = useState('');

  const loadDetails = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<AdminUserAbuseDetails>(
        `/api/admin/users/${encodeURIComponent(userId)}/abuse-events`,
        { authMode: 'admin' }
      );
      setDetails(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load user anti-abuse details.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setDetails(null);
      setRestrictReason('');
      setError('');
      return;
    }
    loadDetails();
  }, [userId, loadDetails]);

  useEffect(() => {
    if (!userId) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyAction) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [userId, busyAction, onClose]);

  if (!userId) return null;

  const runAction = async (
    action: 'verify' | 'reset' | 'restrict',
    endpoint: string,
    successText: string,
    body?: Record<string, unknown>
  ) => {
    setBusyAction(action);
    setError('');
    try {
      await apiFetch(endpoint, {
        method: 'POST',
        authMode: 'admin',
        body: body ? JSON.stringify(body) : undefined,
      });
      if (action === 'restrict') setRestrictReason('');
      onMessage(successText);
      await Promise.all([loadDetails(), onUpdated()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const target = details?.user;
  const status = details?.account_status ?? 'normal';
  const score = details?.abuse_score ?? 0;
  const emailVerified = details?.email_verified ?? false;
  const reasons = details?.abuse_reasons ?? [];
  const events = details?.abuse_events ?? [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="abuse-modal-title"
      onClick={() => {
        if (!busyAction) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-3xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`h-10 w-10 rounded-2xl flex items-center justify-center shrink-0 ${
                status === 'restricted'
                  ? 'bg-red-50 text-red-600'
                  : status === 'suspect'
                    ? 'bg-amber-50 text-amber-700'
                    : 'bg-emerald-50 text-emerald-700'
              }`}
            >
              {status === 'normal' ? <ShieldCheck className="h-5 w-5" /> : <ShieldAlert className="h-5 w-5" />}
            </div>
            <div className="min-w-0">
              <h3 id="abuse-modal-title" className="text-base font-display font-bold text-slate-950 truncate">
                Anti-Abuse Inspection {target ? `· @${target.username}` : ''}
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {target ? `${target.email} · ${target.is_pro ? 'Pro Plan' : 'Free Plan'}` : 'Loading account details...'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={onClose}
            aria-label="Close anti-abuse modal"
            className="h-8 w-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          {loading && !details ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
            </div>
          ) : details && target ? (
            <>
              {/* Status Snapshot */}
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">Email Status</p>
                  <p
                    className={`text-sm font-bold mt-1 ${
                      emailVerified ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {emailVerified ? 'Verified' : 'Unverified'}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">Account Status</p>
                  <p
                    className={`text-sm font-bold mt-1 capitalize ${
                      status === 'restricted'
                        ? 'text-red-700'
                        : status === 'suspect'
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                    }`}
                  >
                    {status}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">Abuse Score</p>
                  <p className="text-sm font-bold font-mono-nums text-slate-950 mt-1">{score}</p>
                </div>
              </div>

              {/* Reasons */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Flagged Reasons ({reasons.length})
                </h4>
                {reasons.length === 0 ? (
                  <p className="text-xs text-slate-500">No abuse reasons recorded on this account.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {reasons.map((r) => (
                      <span
                        key={r}
                        className="px-2.5 py-1 rounded-lg bg-red-50 border border-red-200 text-[11px] font-mono font-semibold text-red-700"
                      >
                        {r}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Admin Controls */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">Quick Actions</h4>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    disabled={emailVerified || Boolean(busyAction)}
                    onClick={() =>
                      runAction(
                        'verify',
                        `/api/admin/users/${encodeURIComponent(target.id)}/verify-email`,
                        `Marked @${target.username}'s email as verified.`
                      )
                    }
                    className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
                  >
                    {busyAction === 'verify' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <MailCheck className="h-3.5 w-3.5" />
                    )}
                    <span>{emailVerified ? 'Email Verified' : 'Verify Email'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={(score === 0 && status === 'normal' && reasons.length === 0) || Boolean(busyAction)}
                    onClick={() =>
                      runAction(
                        'reset',
                        `/api/admin/users/${encodeURIComponent(target.id)}/reset-abuse`,
                        `Cleared abuse flag for @${target.username}.`
                      )
                    }
                    className="h-9 px-3.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
                  >
                    {busyAction === 'reset' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5" />
                    )}
                    <span>Clear Flag (Reset to 0)</span>
                  </button>
                </div>

                {!target.is_pro && (
                  <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-200/70">
                    <input
                      type="text"
                      maxLength={120}
                      value={restrictReason}
                      onChange={(e) => setRestrictReason(e.target.value)}
                      placeholder="Restriction reason (e.g. duplicate promo spam)"
                      className="flex-1 h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-red-500/30"
                    />
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() =>
                        runAction(
                          'restrict',
                          `/api/admin/users/${encodeURIComponent(target.id)}/restrict`,
                          `Restricted @${target.username}.`,
                          { reason: restrictReason.trim() || 'admin_manual_restriction' }
                        )
                      }
                      className="h-9 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer shrink-0"
                    >
                      {busyAction === 'restrict' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5" />
                      )}
                      <span>Restrict Account</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Event Log */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Abuse &amp; Audit Events ({events.length})
                </h4>
                {events.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-6 text-center space-y-1">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600 mx-auto" />
                    <p className="text-xs text-slate-600">No abuse events recorded for this account.</p>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                    {events.map((ev) => (
                      <div key={ev.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-900">{ev.event_type}</span>
                            <span className="font-mono text-slate-600 break-all">{ev.reason}</span>
                          </div>
                          <p className="text-[11px] font-mono-nums text-slate-400">
                            {new Date(ev.created_at).toLocaleString('en-NG')}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 font-mono-nums shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded-md font-bold ${
                              ev.score_delta > 0
                                ? 'bg-red-50 text-red-700'
                                : ev.score_delta < 0
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {ev.score_delta > 0 ? `+${ev.score_delta}` : ev.score_delta}
                          </span>
                          <span className="text-slate-500">→ {ev.score_after}</span>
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
    </div>
  );
}
