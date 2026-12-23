import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  apiFetch,
  type AdminErrorLog,
  type AdminHealthPayload,
} from '../lib/api';

interface AdminHealthErrorsPanelProps {
  onOpenCountChange?: (count: number) => void;
  onMessage?: (msg: string) => void;
}

type SourceFilter = 'all' | 'frontend' | 'api' | 'payment' | 'webhook' | 'email';
type StatusFilter = 'all' | 'open' | 'resolved';

const SOURCE_LABELS: Record<SourceFilter, string> = {
  all: 'All Sources',
  frontend: 'Frontend',
  api: 'API',
  payment: 'Payment',
  webhook: 'Webhook',
  email: 'Email',
};

function HealthCheckRow({
  label,
  ok,
  note,
}: {
  label: string;
  ok: boolean;
  note?: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-slate-900 truncate">{label}</p>
        {note && <p className="text-[11px] text-slate-500 mt-0.5 truncate">{note}</p>}
      </div>
      <span
        className={`inline-flex items-center gap-1 text-xs font-bold shrink-0 ${
          ok ? 'text-emerald-700' : 'text-red-600'
        }`}
      >
        {ok ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
        <span>{ok ? 'OK' : 'Issue'}</span>
      </span>
    </div>
  );
}

export function AdminHealthErrorsPanel({
  onOpenCountChange,
  onMessage,
}: AdminHealthErrorsPanelProps) {
  const [health, setHealth] = useState<AdminHealthPayload | null>(null);
  const [errors, setErrors] = useState<AdminErrorLog[]>([]);
  const [openCount, setOpenCount] = useState(0);
  const [resolvedCount, setResolvedCount] = useState(0);
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('open');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadPanel = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (sourceFilter !== 'all') qs.set('source', sourceFilter);
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      const [healthRes, errorsRes] = await Promise.all([
        apiFetch<AdminHealthPayload>('/api/admin/health', { authMode: 'admin' }),
        apiFetch<{ errors: AdminErrorLog[]; openCount: number; resolvedCount: number }>(
          `/api/admin/errors?${qs.toString()}`,
          { authMode: 'admin' }
        ),
      ]);
      setHealth(healthRes);
      setErrors(errorsRes.errors || []);
      setOpenCount(errorsRes.openCount ?? 0);
      setResolvedCount(errorsRes.resolvedCount ?? 0);
      onOpenCountChange?.(errorsRes.openCount ?? 0);
    } catch (err) {
      onMessage?.(err instanceof Error ? err.message : 'Failed to load health and error logs.');
    } finally {
      setLoading(false);
    }
  }, [sourceFilter, statusFilter, onOpenCountChange, onMessage]);

  useEffect(() => {
    loadPanel();
  }, [loadPanel]);

  const handleToggleResolve = async (errItem: AdminErrorLog) => {
    setBusyId(errItem.id);
    try {
      await apiFetch(`/api/admin/errors/${encodeURIComponent(errItem.id)}/toggle-resolve`, {
        method: 'POST',
        authMode: 'admin',
      });
      await loadPanel();
    } catch (err) {
      onMessage?.(err instanceof Error ? err.message : 'Could not update error status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleClearResolved = async () => {
    setClearing(true);
    try {
      const res = await apiFetch<{ deleted: number }>('/api/admin/errors/clear-resolved', {
        method: 'DELETE',
        authMode: 'admin',
      });
      setConfirmClear(false);
      onMessage?.(`Cleared ${res.deleted} resolved error log(s).`);
      await loadPanel();
    } catch (err) {
      onMessage?.(err instanceof Error ? err.message : 'Could not clear resolved logs.');
    } finally {
      setClearing(false);
    }
  };

  const formatContext = (raw: string) => {
    if (!raw || raw === '{}') return '';
    try {
      return JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      return raw;
    }
  };

  return (
    <div className="space-y-6">
      {/* System Health Status */}
      <div className="rounded-3xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-emerald-700" />
            <div>
              <h2 className="text-base font-display font-bold text-slate-950">System Health Checks</h2>
              <p className="text-xs text-slate-500">
                Live configuration checks (booleans only — secret values are never exposed).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={loadPanel}
            disabled={loading}
            className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {health ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <HealthCheckRow label="D1 Database Ping" ok={health.checks.dbOk} />
            <HealthCheckRow
              label="Paystack Public Key"
              ok={health.checks.paystackPublicKeyConfigured}
              note={health.paystackMode !== 'unconfigured' ? `Mode: ${health.paystackMode.toUpperCase()}` : 'Not set'}
            />
            <HealthCheckRow label="Paystack Secret Key" ok={health.checks.paystackSecretKeyConfigured} />
            <HealthCheckRow
              label="Paystack Mode Match"
              ok={health.checks.paystackKeyModeMatch}
              note={health.checks.paystackKeyModeMatch ? 'Public & Secret match' : 'Mismatch detected'}
            />
            <HealthCheckRow label="Resend Email API" ok={health.checks.resendApiKeyConfigured} />
            <HealthCheckRow label="JWT Secret Configured" ok={health.checks.jwtSecretConfigured} />
            <HealthCheckRow label="Admin Email Set" ok={health.checks.adminEmailConfigured} />
            <HealthCheckRow label="Admin Password Set" ok={health.checks.adminPasswordConfigured} />
          </div>
        ) : (
          <div className="py-6 flex justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
          </div>
        )}
      </div>

      {/* Error Logs */}
      <div className="rounded-3xl bg-white border border-slate-200 overflow-hidden">
        <div className="p-5 border-b border-slate-200 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className={`h-5 w-5 ${openCount > 0 ? 'text-amber-600' : 'text-slate-400'}`} />
              <div>
                <h2 className="text-base font-display font-bold text-slate-950">
                  Whole-Site Error Logs ({errors.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Open: <strong className="text-slate-900">{openCount}</strong> · Resolved:{' '}
                  <strong className="text-slate-900">{resolvedCount}</strong>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {confirmClear ? (
                <>
                  <button
                    type="button"
                    disabled={clearing}
                    onClick={handleClearResolved}
                    className="h-9 px-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {clearing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                    <span>Confirm Clear ({resolvedCount})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="h-9 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={resolvedCount === 0}
                  onClick={() => setConfirmClear(true)}
                  className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-red-50 hover:text-red-700 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 disabled:opacity-45"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear Resolved</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter errors by source"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as SourceFilter)}
              className="h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
            >
              {(Object.keys(SOURCE_LABELS) as SourceFilter[]).map((src) => (
                <option key={src} value={src}>
                  {SOURCE_LABELS[src]}
                </option>
              ))}
            </select>

            <div className="inline-flex rounded-xl bg-slate-100 p-0.5">
              {(
                [
                  { id: 'open', label: `Open (${openCount})` },
                  { id: 'resolved', label: `Resolved (${resolvedCount})` },
                  { id: 'all', label: 'All' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold transition-colors ${
                    statusFilter === opt.id
                      ? 'bg-white text-slate-950 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading && errors.length === 0 ? (
          <div className="py-12 flex justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
          </div>
        ) : errors.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-1.5">
            <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-900">No matching error logs</p>
            <p className="text-xs text-slate-500">Everything looks healthy for this filter.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {errors.map((err) => {
              const ctx = formatContext(err.context_json);
              const isOpen = expandedId === err.id;
              return (
                <div key={err.id} className="p-4 sm:p-5 hover:bg-slate-50/70 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase">
                        <span
                          className={`px-2 py-0.5 rounded-md ${
                            err.severity === 'warning'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {err.severity}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                          {err.source}
                        </span>
                        {err.path && (
                          <span className="font-mono normal-case text-slate-500 truncate max-w-xs">
                            {err.path}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-medium text-slate-900 break-words">{err.message}</p>
                      <p className="text-[11px] font-mono-nums text-slate-500">
                        {new Date(err.created_at).toLocaleString('en-NG')}
                        {err.resolved_at
                          ? ` · Resolved ${new Date(err.resolved_at).toLocaleString('en-NG')}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {ctx && (
                        <button
                          type="button"
                          onClick={() => setExpandedId(isOpen ? null : err.id)}
                          className="h-8 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {isOpen ? 'Hide details' : 'Details'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === err.id}
                        onClick={() => handleToggleResolve(err)}
                        className={`h-8 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 ${
                          err.status === 'open'
                            ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {busyId === err.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        <span>{err.status === 'open' ? 'Mark Resolved' : 'Reopen'}</span>
                      </button>
                    </div>
                  </div>

                  {isOpen && ctx && (
                    <pre className="rounded-2xl bg-slate-900 text-slate-100 p-3.5 text-[11px] font-mono overflow-x-auto">
                      {ctx}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
