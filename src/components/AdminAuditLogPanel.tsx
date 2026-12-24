import { ClipboardList, Loader2, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch, type AdminAuditLog } from '../lib/api';

export function AdminAuditLogPanel({ onMessage }: { onMessage?: (msg: string) => void }) {
  const [logs, setLogs] = useState<AdminAuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ logs: AdminAuditLog[] }>('/api/admin/audit-logs', {
        authMode: 'admin',
      });
      setLogs(res.logs || []);
    } catch (err) {
      onMessage?.(err instanceof Error ? err.message : 'Failed to load admin audit logs.');
    } finally {
      setLoading(false);
    }
  }, [onMessage]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const formatDetails = (raw: string) => {
    if (!raw || raw === '{}') return '';
    try {
      return JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      return raw;
    }
  };

  return (
    <div className="rounded-3xl bg-white border border-slate-200 overflow-hidden">
      <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ClipboardList className="h-5 w-5 text-purple-700" />
          <div>
            <h2 className="text-base font-display font-bold text-slate-950">
              Admin Audit Log ({logs.length})
            </h2>
            <p className="text-xs text-slate-500">
              Latest 200 sensitive admin actions (blocks, deletions, Pro changes, payouts, moderation &amp; settings).
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={loadLogs}
          className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {loading && logs.length === 0 ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-purple-700" />
        </div>
      ) : logs.length === 0 ? (
        <div className="py-10 px-6 text-center text-xs text-slate-500">
          No admin actions recorded yet.
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {logs.map((entry) => {
            const details = formatDetails(entry.details_json);
            const isOpen = expandedId === entry.id;
            return (
              <div key={entry.id} className="px-5 py-3.5 hover:bg-slate-50/70 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="px-2 py-0.5 rounded-md bg-purple-50 text-purple-800 font-mono font-bold">
                        {entry.action}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 uppercase text-[10px] font-bold">
                        {entry.target_type}
                      </span>
                      {entry.target_label && (
                        <span className="font-semibold text-slate-900 truncate">{entry.target_label}</span>
                      )}
                    </div>
                    <p className="text-[11px] font-mono-nums text-slate-400">
                      {new Date(entry.created_at).toLocaleString('en-NG')}
                      {entry.target_id ? ` · ID: ${entry.target_id}` : ''}
                    </p>
                  </div>
                  {details && (
                    <button
                      type="button"
                      onClick={() => setExpandedId(isOpen ? null : entry.id)}
                      className="h-8 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shrink-0 self-start sm:self-center cursor-pointer"
                    >
                      {isOpen ? 'Hide details' : 'Details'}
                    </button>
                  )}
                </div>
                {isOpen && details && (
                  <pre className="rounded-2xl bg-slate-900 text-slate-100 p-3 text-[11px] font-mono overflow-x-auto">
                    {details}
                  </pre>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
