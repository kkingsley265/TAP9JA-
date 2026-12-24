import { CheckCircle2, ExternalLink, LifeBuoy, Loader2, RefreshCw, RotateCcw, Search, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch, type SupportTicket, type SupportTicketType } from '../lib/api';
import { ConfirmModal } from './ConfirmModal';

const TYPE_LABELS: Record<SupportTicketType, string> = {
  support: 'Support',
  payout_help: 'Payout Help',
  report_profile: 'Profile Report',
};

export function AdminSupportTicketsPanel({
  onOpenCountChange,
  onMessage,
}: {
  onOpenCountChange?: (count: number) => void;
  onMessage?: (msg: string) => void;
}) {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | SupportTicketType>('all');
  const [search, setSearch] = useState('');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SupportTicket | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ tickets: SupportTicket[]; openCount: number }>(
        '/api/admin/support-tickets',
        { authMode: 'admin' }
      );
      const list = res.tickets || [];
      setTickets(list);
      setNoteDrafts((prev) => {
        const next = { ...prev };
        for (const t of list) {
          if (next[t.id] === undefined) next[t.id] = t.admin_note || '';
        }
        return next;
      });
      onOpenCountChange?.(res.openCount ?? list.filter((t) => t.status === 'open').length);
    } catch (err) {
      onMessage?.(err instanceof Error ? err.message : 'Failed to load support tickets.');
    } finally {
      setLoading(false);
    }
  }, [onOpenCountChange, onMessage]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (typeFilter !== 'all' && t.ticket_type !== typeFilter) return false;
      if (
        q &&
        !t.subject.toLowerCase().includes(q) &&
        !t.message.toLowerCase().includes(q) &&
        !t.name.toLowerCase().includes(q) &&
        !t.email.toLowerCase().includes(q) &&
        !(t.target_username || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [tickets, statusFilter, typeFilter, search]);

  const updateTicket = async (ticket: SupportTicket, updates: { status?: 'open' | 'resolved'; admin_note?: string }) => {
    setSavingId(ticket.id);
    try {
      const res = await apiFetch<{ ticket: SupportTicket }>(`/api/admin/support-tickets/${ticket.id}`, {
        method: 'PUT',
        authMode: 'admin',
        body: JSON.stringify(updates),
      });
      const updated = res.ticket;
      setTickets((prev) => {
        const next = prev.map((item) => (item.id === updated.id ? updated : item));
        onOpenCountChange?.(next.filter((i) => i.status === 'open').length);
        return next;
      });
      setNoteDrafts((prev) => ({ ...prev, [updated.id]: updated.admin_note || '' }));
      onMessage?.(
        updates.status
          ? updates.status === 'resolved'
            ? `Marked "${ticket.subject}" as resolved.`
            : `Reopened "${ticket.subject}".`
          : `Saved internal note on "${ticket.subject}".`
      );
    } catch (err) {
      onMessage?.(err instanceof Error ? err.message : 'Failed to update ticket.');
    } finally {
      setSavingId(null);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/admin/support-tickets/${pendingDelete.id}`, {
        method: 'DELETE',
        authMode: 'admin',
      });
      setTickets((prev) => {
        const next = prev.filter((item) => item.id !== pendingDelete.id);
        onOpenCountChange?.(next.filter((i) => i.status === 'open').length);
        return next;
      });
      onMessage?.(`Deleted ticket "${pendingDelete.subject}".`);
      setPendingDelete(null);
    } catch (err) {
      onMessage?.(err instanceof Error ? err.message : 'Failed to delete ticket.');
    } finally {
      setDeleting(false);
    }
  };

  const openTotal = tickets.filter((t) => t.status === 'open').length;

  return (
    <div className="rounded-3xl bg-white border border-slate-200 overflow-hidden">
      <div className="p-5 border-b border-slate-200 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <LifeBuoy className="h-5 w-5 text-emerald-700 shrink-0" />
            <div>
              <h2 className="text-base font-display font-bold text-slate-950">
                Support &amp; Reports Inbox
              </h2>
              <p className="text-xs text-slate-500">
                {openTotal} open · {tickets.length} total submissions
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={loadTickets}
            className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer self-start sm:self-center"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100">
              {(
                [
                  { id: 'all', label: `All (${tickets.length})` },
                  { id: 'open', label: `Open (${openTotal})` },
                  { id: 'resolved', label: `Resolved (${tickets.length - openTotal})` },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStatusFilter(item.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    statusFilter === item.id
                      ? 'bg-white text-slate-950 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter by request type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | SupportTicketType)}
              className="h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
            >
              <option value="all">All types</option>
              <option value="support">Support</option>
              <option value="payout_help">Payout Help</option>
              <option value="report_profile">Profile Report</option>
            </select>
          </div>

          <div className="relative w-full md:w-72">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search subject, email, @user..."
              className="w-full h-9 pl-10 pr-4 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
            />
          </div>
        </div>
      </div>

      {loading && tickets.length === 0 ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
        </div>
      ) : filteredTickets.length === 0 ? (
        <div className="py-12 px-6 text-center text-sm text-slate-500">
          {tickets.length === 0
            ? 'No support requests or profile reports submitted yet.'
            : 'No tickets match your current filters.'}
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {filteredTickets.map((ticket) => {
            const isOpen = ticket.status === 'open';
            const isBusy = savingId === ticket.id;
            const draft = noteDrafts[ticket.id] ?? ticket.admin_note ?? '';
            const noteDirty = draft !== (ticket.admin_note || '');

            return (
              <div key={ticket.id} className="p-5 space-y-3 hover:bg-slate-50/50 transition-colors">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span
                        className={`font-bold ${
                          isOpen ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {isOpen ? 'Open' : 'Resolved'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-semibold ${
                          ticket.ticket_type === 'report_profile' ? 'text-red-700' : 'text-slate-700'
                        }`}
                      >
                        {TYPE_LABELS[ticket.ticket_type] || ticket.ticket_type}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-nums">{new Date(ticket.created_at).toLocaleString('en-NG')}</span>
                      {ticket.target_username && (
                        <>
                          <span aria-hidden="true">·</span>
                          <Link
                            to={`/u/${ticket.target_username}`}
                            target="_blank"
                            className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
                          >
                            @{ticket.target_username}
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        </>
                      )}
                    </div>
                    <h3 className="text-sm sm:text-base font-display font-bold text-slate-950">
                      {ticket.subject}
                    </h3>
                    <p className="text-xs text-slate-600">
                      From <span className="font-semibold text-slate-900">{ticket.name}</span> ({ticket.email})
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => updateTicket(ticket, { status: isOpen ? 'resolved' : 'open' })}
                      className={`h-8 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors ${
                        isOpen
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'border border-slate-200 bg-white hover:bg-slate-100 text-slate-700'
                      }`}
                    >
                      {isOpen ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Mark Resolved</span>
                        </>
                      ) : (
                        <>
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Reopen</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setPendingDelete(ticket)}
                      aria-label={`Delete ticket ${ticket.subject}`}
                      className="h-8 px-3 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>

                <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5">
                  {ticket.message}
                </p>

                <div className="flex flex-col sm:flex-row sm:items-end gap-2">
                  <div className="flex-1">
                    <label
                      htmlFor={`ticket-note-${ticket.id}`}
                      className="block text-[11px] font-semibold text-slate-600 mb-1"
                    >
                      Internal Admin Note (never visible to user)
                    </label>
                    <input
                      id={`ticket-note-${ticket.id}`}
                      type="text"
                      maxLength={1000}
                      value={draft}
                      onChange={(e) =>
                        setNoteDrafts((prev) => ({ ...prev, [ticket.id]: e.target.value }))
                      }
                      placeholder="Add investigation or resolution notes..."
                      className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={isBusy || !noteDirty}
                    onClick={() => updateTicket(ticket, { admin_note: draft })}
                    className="h-9 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {isBusy ? 'Saving...' : 'Save Note'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingDelete)}
        title="Delete Support Ticket"
        message={
          pendingDelete
            ? `Delete "${pendingDelete.subject}" permanently? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete Ticket"
        tone="danger"
        loading={deleting}
        onConfirm={confirmDelete}
        onCancel={() => {
          if (!deleting) setPendingDelete(null);
        }}
      />
    </div>
  );
}
