import {
  Activity,
  Ban,
  CheckCircle2,
  CreditCard,
  Crown,
  Download,
  Eye,
  LifeBuoy,
  Loader2,
  LogOut,
  Megaphone,
  MousePointerClick,
  Palette,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AdminAuditLogPanel } from '../components/AdminAuditLogPanel';
import { AdminHealthErrorsPanel } from '../components/AdminHealthErrorsPanel';
import { AdminPromoManager } from '../components/AdminPromoManager';
import { AdminSiteSettingsPanel } from '../components/AdminSiteSettingsPanel';
import { AdminSupportTicketsPanel } from '../components/AdminSupportTicketsPanel';
import { AdminUserAbuseModal } from '../components/AdminUserAbuseModal';
import { AdminUserDetailsDrawer } from '../components/AdminUserDetailsDrawer';
import { BrandMark } from '../components/BrandMark';
import { ConfirmModal } from '../components/ConfirmModal';
import { PasswordInput } from '../components/PasswordInput';
import {
  apiFetch,
  getAdminToken,
  setAdminToken,
  type AdminHealthPayload,
  type AdminPromoOverview,
  type SiteAnnouncement,
  type UserProfile,
} from '../lib/api';
import { usePageResumeRefresh } from '../lib/usePageResumeRefresh';
import { formatNairaFromKobo, PRODUCT_TYPES, THEMES, type ProductType, type ThemeId } from '../shared/platforms';

type AdminTab = 'stats' | 'users' | 'products' | 'tips' | 'payouts' | 'pro' | 'ads' | 'promo' | 'support' | 'settings' | 'health';

interface AdminOverview {
  stats: {
    totalUsers: number;
    freeUsers: number;
    proUsers: number;
    totalTipsVolumeKobo: number;
    totalCommissionKobo: number;
    totalPendingPayoutKobo: number;
    totalProRevenueKobo: number;
    totalProPaymentsCount: number;
    totalPlatformSupportKobo?: number;
    totalPlatformSupportCount?: number;
  };
  users: Array<UserProfile & { abuse_reasons?: string[] }>;
  tips: Array<{
    id: string;
    to_username: string;
    from_name: string;
    from_email: string;
    message: string;
    amount_kobo: number;
    commission_kobo: number;
    net_kobo: number;
    paystack_reference: string;
    created_at: string;
  }>;
  proPayments: Array<{
    id: string;
    username: string;
    amount_kobo: number;
    paystack_reference: string;
    expires_at: string;
    created_at: string;
  }>;
  payoutQueue: UserProfile[];
  storeStats?: {
    totalProducts: number;
    activeProducts: number;
    totalSales: number;
    totalStoreRevenueKobo: number;
    totalStoreCommissionKobo: number;
    freeThemeUsers: number;
    premiumThemeUsers: number;
    themeCounts: Record<string, number>;
  };
  recentProductSales?: Array<{
    id: string;
    product_id: string;
    product_title: string;
    product_type: ProductType;
    seller_username: string;
    buyer_email_masked: string;
    amount_kobo: number;
    commission_kobo: number;
    net_kobo: number;
    paystack_reference: string;
    created_at: string;
  }>;
  payoutHistory: Array<{
    id: string;
    username: string;
    bank_code: string;
    bank_name: string;
    account_number: string;
    account_name: string;
    amount_kobo: number;
    paid_at: string;
  }>;
  platformSupports?: Array<{
    id: string;
    supporter_name: string;
    supporter_email_masked: string;
    source_username: string;
    amount_kobo: number;
    paystack_reference: string;
    receipt_sent: boolean;
    created_at: string;
  }>;
}

export default function AdminPage() {
  const [token, setToken] = useState<string | null>(getAdminToken());
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [tab, setTab] = useState<AdminTab>('stats');
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  // Filters
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'free' | 'pro' | 'blocked' | 'flagged' | 'unverified'>('all');
  const [inspectUserId, setInspectUserId] = useState<string | null>(null);
  const [detailsUserId, setDetailsUserId] = useState<string | null>(null);
  const [tipSearch, setTipSearch] = useState('');
  const [tipDateFilter, setTipDateFilter] = useState('');
  const [tipMinNgn, setTipMinNgn] = useState('');
  const [selectedPayoutIds, setSelectedPayoutIds] = useState<string[]>([]);
  const [markingPaid, setMarkingPaid] = useState(false);
  const [payoutHistorySearch, setPayoutHistorySearch] = useState('');
  const [salesSearch, setSalesSearch] = useState('');
  const [proSearch, setProSearch] = useState('');
  const [supportsSearch, setSupportsSearch] = useState('');
  const [exportingType, setExportingType] = useState<string | null>(null);
  const [usersLimit, setUsersLimit] = useState(25);
  const [tipsLimit, setTipsLimit] = useState(25);
  const [salesLimit, setSalesLimit] = useState(25);
  const [proLimit, setProLimit] = useState(25);
  const [supportsLimit, setSupportsLimit] = useState(25);
  const [pendingDeleteUser, setPendingDeleteUser] = useState<{ id: string; username: string } | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);

  // Ad Settings state (stored in DB; NEVER rendered/executed inside Admin Console)
  const [adsEnabled, setAdsEnabled] = useState(false);
  const [adCode, setAdCode] = useState('');
  const [adUpdatedAt, setAdUpdatedAt] = useState<string | null>(null);
  const [savingAds, setSavingAds] = useState(false);

  // Admin Product Promo & Analytics state
  const [promoData, setPromoData] = useState<AdminPromoOverview | null>(null);

  // Admin System Health & Error Tracking badge count
  const [openErrorsCount, setOpenErrorsCount] = useState(0);
  const [openTicketsCount, setOpenTicketsCount] = useState(0);

  // Admin Broadcast Announcement state
  const [annEnabled, setAnnEnabled] = useState(false);
  const [annMessage, setAnnMessage] = useState('');
  const [annTone, setAnnTone] = useState<'info' | 'success' | 'warning'>('info');
  const [annUpdatedAt, setAnnUpdatedAt] = useState<string | null>(null);
  const [savingAnnouncement, setSavingAnnouncement] = useState(false);

  const lastLoadedAtRef = useRef<number>(0);

  const loadOverview = useCallback(async (options?: { silent?: boolean }) => {
    const silent = Boolean(options?.silent);
    if (!getAdminToken()) return;
    if (!silent) setLoading(true);
    try {
      const [res, adRes, promoRes, healthRes, annRes, ticketRes] = await Promise.all([
        apiFetch<AdminOverview>('/api/admin/overview', { authMode: 'admin' }),
        apiFetch<{ adsEnabled: boolean; adCode: string; updatedAt: string | null }>('/api/admin/ad-settings', {
          authMode: 'admin',
        }),
        apiFetch<AdminPromoOverview>('/api/admin/promo-products', { authMode: 'admin' }),
        apiFetch<AdminHealthPayload>('/api/admin/health', { authMode: 'admin' }).catch(() => null),
        apiFetch<SiteAnnouncement>('/api/announcement', { authMode: 'none' }).catch(() => null),
        apiFetch<{ openCount: number }>('/api/admin/support-tickets?status=open', { authMode: 'admin' }).catch(() => null),
      ]);
      lastLoadedAtRef.current = Date.now();
      setData(res);
      setAdsEnabled(adRes.adsEnabled);
      setAdCode(adRes.adCode);
      setAdUpdatedAt(adRes.updatedAt);
      setPromoData(promoRes);
      if (healthRes) {
        setOpenErrorsCount(healthRes.openErrorsCount ?? 0);
      }
      if (annRes) {
        setAnnEnabled(Boolean(annRes.enabled));
        setAnnMessage(annRes.message || '');
        setAnnTone(annRes.tone || 'info');
        setAnnUpdatedAt(annRes.updatedAt || null);
      }
      if (ticketRes) {
        setOpenTicketsCount(ticketRes.openCount ?? 0);
      }
    } catch (err) {
      const status = (err as Error & { status?: number })?.status;
      if (status === 401 || status === 403) {
        setAdminToken(null);
        setToken(null);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (token) loadOverview();
  }, [token, loadOverview]);

  const handleResumeRefresh = useCallback(async () => {
    if (!token) return;
    await loadOverview({ silent: true });
  }, [token, loadOverview]);

  usePageResumeRefresh(handleResumeRefresh, { enabled: Boolean(token), minIntervalMs: 2500 });

  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => {
      document.head.removeChild(meta);
    };
  }, []);

  const handleAdminLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setLoggingIn(true);
    try {
      const res = await apiFetch<{ token: string }>('/api/admin/login', {
        method: 'POST',
        authMode: 'none',
        body: JSON.stringify({ email: email.trim(), password }),
      });
      setAdminToken(res.token);
      setToken(res.token);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Admin login failed.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = () => {
    setAdminToken(null);
    setToken(null);
    setData(null);
  };

  const handleToggleBlock = async (userId: string) => {
    await apiFetch(`/api/admin/users/${userId}/toggle-block`, { method: 'POST', authMode: 'admin' });
    await loadOverview();
  };

  const handleDeleteUser = (userId: string, username: string) => {
    setPendingDeleteUser({ id: userId, username });
  };

  const confirmDeleteUser = async () => {
    if (!pendingDeleteUser) return;
    const { id, username } = pendingDeleteUser;
    setDeletingUser(true);
    try {
      await apiFetch(`/api/admin/users/${id}`, { method: 'DELETE', authMode: 'admin' });
      setPendingDeleteUser(null);
      setMessage(`Deleted @${username} and their links.`);
      await loadOverview();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to delete user.');
    } finally {
      setDeletingUser(false);
    }
  };

  const handleMarkPaid = async () => {
    if (selectedPayoutIds.length === 0) return;
    setMarkingPaid(true);
    try {
      const res = await apiFetch<{ processedCount: number }>('/api/admin/payouts/mark-paid', {
        method: 'POST',
        authMode: 'admin',
        body: JSON.stringify({ userIds: selectedPayoutIds }),
      });
      setSelectedPayoutIds([]);
      setMessage(`Marked ${res.processedCount} creator payout(s) as paid.`);
      await loadOverview();
    } finally {
      setMarkingPaid(false);
    }
  };

  const handleSaveAdSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingAds(true);
    setMessage('');
    try {
      const res = await apiFetch<{ adsEnabled: boolean; adCode: string; updatedAt: string | null }>(
        '/api/admin/ad-settings',
        {
          method: 'PUT',
          authMode: 'admin',
          body: JSON.stringify({ adsEnabled, adCode }),
        }
      );
      setAdsEnabled(res.adsEnabled);
      setAdCode(res.adCode);
      setAdUpdatedAt(res.updatedAt);
      setMessage(
        res.adsEnabled
          ? 'Free Plan Ads enabled and saved. Ads will run only on Free creator dashboards and Free link clicks.'
          : 'Free Plan Ads disabled and settings saved.'
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to save ad settings.');
    } finally {
      setSavingAds(false);
    }
  };

  const handleSaveAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    setSavingAnnouncement(true);
    setMessage('');
    try {
      const res = await apiFetch<SiteAnnouncement>('/api/admin/announcement', {
        method: 'PUT',
        authMode: 'admin',
        body: JSON.stringify({
          enabled: annEnabled,
          message: annMessage.trim(),
          tone: annTone,
        }),
      });
      setAnnEnabled(res.enabled);
      setAnnMessage(res.message);
      setAnnTone(res.tone);
      setAnnUpdatedAt(res.updatedAt);
      setMessage(
        res.enabled && res.message
          ? 'Creator broadcast announcement published and visible on creator dashboards.'
          : 'Creator broadcast announcement saved (currently hidden).'
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to save announcement.');
    } finally {
      setSavingAnnouncement(false);
    }
  };

  const sortedPayoutQueue = useMemo(() => {
    if (!data) return [];
    return [...data.payoutQueue].sort((a, b) => {
      const aReq = a.payout_requested_at ? Date.parse(a.payout_requested_at) : NaN;
      const bReq = b.payout_requested_at ? Date.parse(b.payout_requested_at) : NaN;
      const aHas = Number.isFinite(aReq);
      const bHas = Number.isFinite(bReq);
      if (aHas && !bHas) return -1;
      if (!aHas && bHas) return 1;
      if (aHas && bHas) return aReq - bReq;
      return b.pending_balance_kobo - a.pending_balance_kobo;
    });
  }, [data]);

  const filteredPayoutHistory = useMemo(() => {
    if (!data) return [];
    const q = payoutHistorySearch.trim().toLowerCase();
    if (!q) return data.payoutHistory;
    return data.payoutHistory.filter(
      (p) =>
        (p.username || '').toLowerCase().includes(q) ||
        (p.bank_name || '').toLowerCase().includes(q) ||
        (p.bank_code || '').toLowerCase().includes(q) ||
        (p.account_number || '').toLowerCase().includes(q) ||
        (p.account_name || '').toLowerCase().includes(q)
    );
  }, [data, payoutHistorySearch]);

  const handleExportCsv = () => {
    if (!data) return;
    const rows = [
      ['username', 'bank_code', 'bank_name', 'account_number', 'account_name', 'amount_ngn', 'requested_at'],
      ...sortedPayoutQueue.map((u) => [
        u.username,
        u.bank_code || '',
        u.bank_name || '',
        u.account_number || '',
        u.account_name || u.name,
        (u.pending_balance_kobo / 100).toFixed(2),
        u.payout_requested_at || '',
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tap9ja-payouts-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPayoutHistoryCsv = () => {
    if (filteredPayoutHistory.length === 0) return;
    const rows = [
      ['username', 'bank_code', 'bank_name', 'account_number', 'account_name', 'amount_ngn', 'paid_at'],
      ...filteredPayoutHistory.map((p) => [
        p.username || '',
        p.bank_code || '',
        p.bank_name || '',
        p.account_number || '',
        p.account_name || '',
        (Number(p.amount_kobo) / 100).toFixed(2),
        p.paid_at || '',
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tap9ja-payout-history-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadAdminCsv = async (
    type: 'users' | 'tips' | 'sales' | 'pro' | 'supports' | 'payouts'
  ) => {
    const adminJwt = getAdminToken();
    if (!adminJwt) return;
    setExportingType(type);
    try {
      const res = await fetch(`/api/admin/export/${type}`, {
        headers: {
          Authorization: `Bearer ${adminJwt}`,
        },
        cache: 'no-store',
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(errText || `Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tap9ja-${type}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setMessage((err as Error)?.message || `Failed to export ${type} CSV.`);
    } finally {
      setExportingType(null);
    }
  };

  const userFilterCounts = useMemo(() => {
    const users = data?.users || [];
    return {
      all: users.length,
      free: users.filter((u) => !u.is_pro).length,
      pro: users.filter((u) => u.is_pro).length,
      blocked: users.filter((u) => u.is_blocked).length,
      flagged: users.filter((u) => u.account_status === 'suspect' || u.account_status === 'restricted').length,
      unverified: users.filter((u) => u.email_verified === false).length,
    };
  }, [data]);

  const filteredUsers = useMemo(() => {
    if (!data) return [];
    const q = userSearch.trim().toLowerCase();
    return data.users.filter((u) => {
      if (userFilter === 'free' && u.is_pro) return false;
      if (userFilter === 'pro' && !u.is_pro) return false;
      if (userFilter === 'blocked' && !u.is_blocked) return false;
      if (userFilter === 'flagged' && u.account_status !== 'suspect' && u.account_status !== 'restricted') return false;
      if (userFilter === 'unverified' && u.email_verified !== false) return false;
      if (
        q &&
        !u.username.toLowerCase().includes(q) &&
        !u.email.toLowerCase().includes(q) &&
        !u.name.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data, userSearch, userFilter]);

  const filteredTips = useMemo(() => {
    if (!data) return [];
    const q = tipSearch.trim().toLowerCase();
    const minKobo = tipMinNgn ? Number(tipMinNgn) * 100 : 0;
    return data.tips.filter((t) => {
      if (q && !t.from_name.toLowerCase().includes(q) && !t.to_username.toLowerCase().includes(q)) return false;
      if (tipDateFilter && !t.created_at.startsWith(tipDateFilter)) return false;
      if (minKobo > 0 && t.amount_kobo < minKobo) return false;
      return true;
    });
  }, [data, tipSearch, tipDateFilter, tipMinNgn]);

  const filteredSupports = useMemo(() => {
    const rows = data?.platformSupports || [];
    const q = supportsSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (s) =>
        (s.supporter_name || '').toLowerCase().includes(q) ||
        (s.supporter_email_masked || '').toLowerCase().includes(q) ||
        (s.source_username || '').toLowerCase().includes(q) ||
        (s.paystack_reference || '').toLowerCase().includes(q)
    );
  }, [data, supportsSearch]);

  const filteredSales = useMemo(() => {
    const rows = data?.recentProductSales || [];
    const q = salesSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (s) =>
        (s.product_title || '').toLowerCase().includes(q) ||
        (s.seller_username || '').toLowerCase().includes(q) ||
        (s.buyer_email_masked || '').toLowerCase().includes(q) ||
        (s.paystack_reference || '').toLowerCase().includes(q)
    );
  }, [data, salesSearch]);

  const filteredProPayments = useMemo(() => {
    const rows = data?.proPayments || [];
    const q = proSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (p) =>
        (p.username || '').toLowerCase().includes(q) ||
        (p.paystack_reference || '').toLowerCase().includes(q)
    );
  }, [data, proSearch]);

  if (!token) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl bg-zinc-900 border border-white/10 p-7 sm:p-8 shadow-2xl">
          <div className="flex items-center justify-between mb-6">
            <BrandMark lightText />
            <span className="text-xs font-semibold text-emerald-400 inline-flex items-center gap-1">
              <ShieldCheck className="h-4 w-4" /> Admin
            </span>
          </div>

          <h1 className="text-2xl font-display font-bold">TAP9JA Admin</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Authorized administrator sign-in only.
          </p>

          <form onSubmit={handleAdminLogin} className="mt-6 space-y-4">
            <div>
              <label htmlFor="admin-email" className="block text-xs font-semibold text-zinc-300 mb-1.5">
                Admin Email
              </label>
              <input
                id="admin-email"
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter admin email"
                className="w-full h-11 px-4 rounded-2xl bg-zinc-950 border border-white/15 text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            </div>
            <div>
              <label htmlFor="admin-password" className="block text-xs font-semibold text-zinc-300 mb-1.5">
                Admin Password
              </label>
              <PasswordInput
                id="admin-password"
                variant="dark"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>

            {loginError && (
              <div className="rounded-2xl bg-red-500/15 border border-red-400/30 px-4 py-3 text-xs text-red-200">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={loggingIn}
              className="w-full h-12 rounded-2xl bg-gradient-to-r from-emerald-500 to-purple-600 text-white text-sm font-semibold hover:opacity-95 transition-opacity inline-flex items-center justify-center gap-2"
            >
              {loggingIn && <Loader2 className="h-4 w-4 animate-spin" />}
              Sign In to Admin
            </button>
          </form>

          <div className="mt-6 text-center">
            <Link to="/" className="text-xs text-zinc-400 hover:text-white">
              ← Return to TAP9JA
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <Link to="/">
            <BrandMark size="sm" />
          </Link>
          <span className="text-xs font-semibold text-slate-500">Admin Console</span>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="h-10 px-4 rounded-2xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 inline-flex items-center gap-2"
        >
          <LogOut className="h-4 w-4" />
          Log out
        </button>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Segmented Tab Bar */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {[
            { id: 'stats' as AdminTab, label: 'Overview Stats', icon: Users },
            { id: 'users' as AdminTab, label: 'Users', icon: Users },
            { id: 'products' as AdminTab, label: 'Products & Themes', icon: ShoppingBag },
            { id: 'tips' as AdminTab, label: 'Tips', icon: CreditCard },
            { id: 'payouts' as AdminTab, label: `Payouts (${data?.payoutQueue.length ?? 0})`, icon: Wallet },
            { id: 'pro' as AdminTab, label: 'Pro Payments', icon: Crown },
            { id: 'ads' as AdminTab, label: 'Ad Settings', icon: Megaphone },
            {
              id: 'promo' as AdminTab,
              label: `Product Promo (${promoData?.products.length ?? 0}/10)`,
              icon: MousePointerClick,
            },
            {
              id: 'support' as AdminTab,
              label: 'Support & Reports',
              icon: LifeBuoy,
              badge: openTicketsCount > 0 ? openTicketsCount : 0,
            },
            {
              id: 'settings' as AdminTab,
              label: 'Site Settings',
              icon: Settings,
            },
            {
              id: 'health' as AdminTab,
              label: 'Health & Errors',
              icon: Activity,
              badge: openErrorsCount > 0 ? openErrorsCount : 0,
            },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            const badgeCount = 'badge' in item ? item.badge ?? 0 : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  if (token && Date.now() - lastLoadedAtRef.current > 5000) {
                    loadOverview({ silent: true });
                  }
                }}
                className={`h-10 px-4 rounded-2xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-gradient-to-r from-emerald-600 to-purple-700 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
                {badgeCount > 0 && (
                  <span
                    className={`min-w-5 h-5 px-1.5 rounded-full text-[11px] font-bold inline-flex items-center justify-center ${
                      active ? 'bg-white text-red-600' : 'bg-red-600 text-white'
                    }`}
                  >
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {message && (
          <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-900">
            {message}
          </div>
        )}

        {loading && !data ? (
          <div className="py-20 flex justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-emerald-600" />
          </div>
        ) : data ? (
          <>
            {/* TAB A: STATS */}
            {tab === 'stats' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {[
                    { label: 'Total Users', value: data.stats.totalUsers.toLocaleString('en-NG') },
                    { label: 'Free Users', value: data.stats.freeUsers.toLocaleString('en-NG') },
                    { label: 'Active Pro Users', value: data.stats.proUsers.toLocaleString('en-NG') },
                    { label: 'Total Tips Volume', value: formatNairaFromKobo(data.stats.totalTipsVolumeKobo) },
                    { label: 'Total Commission (10%)', value: formatNairaFromKobo(data.stats.totalCommissionKobo) },
                    { label: 'Total Pending Payout', value: formatNairaFromKobo(data.stats.totalPendingPayoutKobo) },
                    {
                      label: 'Total Pro Payments',
                      value: `${formatNairaFromKobo(data.stats.totalProRevenueKobo)} (${data.stats.totalProPaymentsCount})`,
                    },
                    {
                      label: 'TAP9JA Support (100% Admin)',
                      value: `${formatNairaFromKobo(data.stats.totalPlatformSupportKobo ?? 0)} (${data.stats.totalPlatformSupportCount ?? 0})`,
                    },
                  ].map((stat) => (
                    <div key={stat.label} className="rounded-3xl bg-white border border-slate-200 p-6">
                      <p className="text-xs font-medium text-slate-500">{stat.label}</p>
                      <p className="text-2xl font-display font-extrabold font-mono-nums text-slate-950 mt-2">
                        {stat.value}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Broadcast Announcement Editor for Creator Dashboards */}
                <form
                  onSubmit={handleSaveAnnouncement}
                  className="rounded-3xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-display font-bold text-slate-950 flex items-center gap-2">
                        <Megaphone className="h-4 w-4 text-emerald-600" />
                        Creator Broadcast Announcement
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Show a live banner message at the top of every creator&apos;s dashboard.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={annEnabled}
                      onClick={() => setAnnEnabled((prev) => !prev)}
                      className={`h-10 px-4 rounded-2xl text-xs font-bold transition-colors shrink-0 cursor-pointer ${
                        annEnabled
                          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                          : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                      }`}
                    >
                      {annEnabled ? 'Banner: ON' : 'Banner: OFF'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-9">
                      <label htmlFor="admin-ann-msg" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Message (max 400 characters)
                      </label>
                      <textarea
                        id="admin-ann-msg"
                        rows={2}
                        maxLength={400}
                        value={annMessage}
                        onChange={(e) => setAnnMessage(e.target.value)}
                        placeholder="e.g. Friday payouts will be processed by 4:00 PM WAT. Make sure your bank details are up to date!"
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 resize-none"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label htmlFor="admin-ann-tone" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Style
                      </label>
                      <select
                        id="admin-ann-tone"
                        value={annTone}
                        onChange={(e) => setAnnTone(e.target.value as 'info' | 'success' | 'warning')}
                        className="w-full h-11 px-3 rounded-2xl border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                      >
                        <option value="info">Info (Slate / Blue)</option>
                        <option value="success">Success (Emerald)</option>
                        <option value="warning">Alert (Amber)</option>
                      </select>
                      <p className="text-[11px] text-slate-400 mt-1.5 font-mono-nums">{annMessage.length}/400</p>
                    </div>
                  </div>

                  {annMessage.trim() && (
                    <div
                      className={`rounded-2xl border px-4 py-2.5 text-xs font-medium ${
                        annTone === 'success'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : annTone === 'warning'
                            ? 'bg-amber-50 border-amber-300 text-amber-950'
                            : 'bg-sky-50 border-sky-200 text-sky-950'
                      }`}
                    >
                      <span className="font-bold mr-1.5">Preview:</span>
                      {annMessage.trim()}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">
                      {annUpdatedAt ? `Last updated: ${new Date(annUpdatedAt).toLocaleString('en-NG')}` : 'Not saved yet'}
                    </span>
                    <button
                      type="submit"
                      disabled={savingAnnouncement}
                      className="h-10 px-5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-55 cursor-pointer"
                    >
                      {savingAnnouncement && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      Save Announcement
                    </button>
                  </div>
                </form>

                {/* TAP9JA Platform Support Donations (100% Admin) */}
                <div className="rounded-3xl bg-white border border-slate-200 overflow-hidden">
                  <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-display font-bold text-slate-950">
                        Support TAP9JA Contributions ({filteredSupports.length})
                      </h2>
                      <p className="text-xs text-slate-500">
                        100% of Support TAP9JA ❤️ contributions go directly to Admin earnings.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="relative w-full sm:w-64">
                        <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={supportsSearch}
                          onChange={(e) => {
                            setSupportsSearch(e.target.value);
                            setSupportsLimit(25);
                          }}
                          placeholder="Search supporter, @user, ref..."
                          className="w-full h-10 pl-10 pr-4 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDownloadAdminCsv('supports')}
                        disabled={exportingType === 'supports' || (data.platformSupports?.length ?? 0) === 0}
                        className="h-10 px-4 rounded-2xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2 disabled:opacity-45 cursor-pointer"
                      >
                        <Download className="h-4 w-4" />
                        {exportingType === 'supports' ? 'Exporting...' : 'Export CSV'}
                      </button>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500">
                        <tr>
                          <th className="px-5 py-3 font-semibold">Supporter</th>
                          <th className="px-5 py-3 font-semibold">Email (Masked)</th>
                          <th className="px-5 py-3 font-semibold">Source Page</th>
                          <th className="px-5 py-3 font-semibold text-right">Amount</th>
                          <th className="px-5 py-3 font-semibold">Receipt</th>
                          <th className="px-5 py-3 font-semibold">Reference</th>
                          <th className="px-5 py-3 font-semibold text-right">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredSupports.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-5 py-8 text-center text-slate-500">
                              {supportsSearch.trim()
                                ? 'No support contributions match your search.'
                                : 'No TAP9JA support contributions recorded yet.'}
                            </td>
                          </tr>
                        ) : (
                          filteredSupports.slice(0, supportsLimit).map((sup) => (
                            <tr key={sup.id} className="hover:bg-slate-50/70">
                              <td className="px-5 py-3 font-medium text-slate-900">{sup.supporter_name}</td>
                              <td className="px-5 py-3 font-mono-nums text-xs text-slate-600">
                                {sup.supporter_email_masked}
                              </td>
                              <td className="px-5 py-3 text-xs font-semibold text-emerald-700">
                                {sup.source_username ? `@${sup.source_username}` : '—'}
                              </td>
                              <td className="px-5 py-3 text-right font-mono-nums font-bold text-purple-700">
                                {formatNairaFromKobo(sup.amount_kobo)}
                              </td>
                              <td className="px-5 py-3 text-xs">
                                {sup.receipt_sent ? (
                                  <span className="text-emerald-700 font-semibold">Email Sent</span>
                                ) : (
                                  <span className="text-slate-500">Paystack Receipt</span>
                                )}
                              </td>
                              <td className="px-5 py-3 font-mono-nums text-xs text-slate-500">
                                {sup.paystack_reference}
                              </td>
                              <td className="px-5 py-3 text-right font-mono-nums text-xs text-slate-500">
                                {new Date(sup.created_at).toLocaleString('en-NG')}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  {filteredSupports.length > supportsLimit && (
                    <div className="p-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                      <span>
                        Showing {Math.min(supportsLimit, filteredSupports.length)} of {filteredSupports.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSupportsLimit((prev) => prev + 25)}
                        className="h-9 px-4 rounded-xl border border-slate-200 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Show more
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB B: USERS */}
            {tab === 'users' && (
              <div className="rounded-3xl bg-white border border-slate-200 overflow-hidden">
                <div className="p-5 border-b border-slate-200 space-y-3.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <h2 className="text-base font-display font-bold">All Creators ({filteredUsers.length})</h2>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="relative w-full sm:w-72">
                        <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={userSearch}
                          onChange={(e) => {
                            setUserSearch(e.target.value);
                            setUsersLimit(25);
                          }}
                          placeholder="Search username or email..."
                          className="w-full h-10 pl-10 pr-4 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDownloadAdminCsv('users')}
                        disabled={exportingType === 'users' || data.users.length === 0}
                        className="h-10 px-4 rounded-2xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2 disabled:opacity-45 cursor-pointer"
                      >
                        <Download className="h-4 w-4" />
                        {exportingType === 'users' ? 'Exporting...' : 'Export CSV'}
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        { id: 'all', label: `All (${userFilterCounts.all})` },
                        { id: 'free', label: `Free (${userFilterCounts.free})` },
                        { id: 'pro', label: `Pro (${userFilterCounts.pro})` },
                        { id: 'blocked', label: `Blocked (${userFilterCounts.blocked})` },
                        { id: 'flagged', label: `Flagged (${userFilterCounts.flagged})` },
                        { id: 'unverified', label: `Unverified (${userFilterCounts.unverified})` },
                      ] as const
                    ).map((pill) => (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => {
                          setUserFilter(pill.id);
                          setUsersLimit(25);
                        }}
                        className={`h-8 px-3 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                          userFilter === pill.id
                            ? pill.id === 'flagged'
                              ? 'bg-red-600 text-white'
                              : 'bg-slate-950 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {pill.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-semibold">Username</th>
                        <th className="px-5 py-3 font-semibold">Email</th>
                        <th className="px-4 py-3 font-semibold">Verified</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 font-semibold text-right">Score</th>
                        <th className="px-4 py-3 font-semibold">Pro</th>
                        <th className="px-4 py-3 font-semibold text-right">Pending</th>
                        <th className="px-4 py-3 font-semibold text-right">Earnings</th>
                        <th className="px-4 py-3 font-semibold text-right">Views</th>
                        <th className="px-4 py-3 font-semibold">Joined</th>
                        <th className="px-5 py-3 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredUsers.length === 0 ? (
                        <tr>
                          <td colSpan={11} className="px-5 py-8 text-center text-slate-500">
                            No creators match this filter.
                          </td>
                        </tr>
                      ) : (
                        filteredUsers.slice(0, usersLimit).map((u) => {
                          const acctStatus = u.account_status || 'normal';
                          const verified = u.email_verified !== false;
                          const score = Number(u.abuse_score ?? 0);
                          return (
                            <tr key={u.id} className="hover:bg-slate-50/70">
                              <td className="px-5 py-3 font-semibold">
                                <Link to={`/u/${u.username}`} target="_blank" className="text-emerald-700 hover:underline">
                                  @{u.username}
                                </Link>
                              </td>
                              <td className="px-5 py-3 text-slate-600">{u.email}</td>
                              <td className="px-4 py-3 text-[11px] font-bold whitespace-nowrap">
                                {verified ? (
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700">
                                    Verified
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800">
                                    Unverified
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-[11px] font-bold whitespace-nowrap">
                                {acctStatus === 'restricted' ? (
                                  <span className="px-2 py-0.5 rounded-md bg-red-100 text-red-700">
                                    Restricted
                                  </span>
                                ) : acctStatus === 'suspect' ? (
                                  <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800">
                                    Suspect
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600">
                                    Normal
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-right font-mono-nums text-xs font-bold text-slate-700">
                                {score}
                              </td>
                              <td className="px-4 py-3 text-xs font-semibold">
                                {u.is_pro ? (
                                  <span className="text-purple-700">Pro</span>
                                ) : (
                                  <span className="text-slate-500">Free</span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-right font-mono-nums">
                                {formatNairaFromKobo(u.pending_balance_kobo)}
                              </td>
                              <td className="px-4 py-3 text-right font-mono-nums">
                                {formatNairaFromKobo(u.total_earnings_kobo)}
                              </td>
                              <td className="px-4 py-3 text-right font-mono-nums">{u.total_views}</td>
                              <td className="px-4 py-3 text-xs font-mono-nums text-slate-500">
                                {new Date(u.created_at).toLocaleDateString('en-NG')}
                              </td>
                              <td className="px-5 py-3 text-right space-x-1.5 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setDetailsUserId(u.id)}
                                  className="h-8 px-2.5 rounded-xl bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  Details
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setInspectUserId(u.id)}
                                  className={`h-8 px-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                                    acctStatus !== 'normal' || !verified
                                      ? 'bg-red-50 text-red-700 hover:bg-red-100'
                                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                  }`}
                                >
                                  <ShieldAlert className="h-3.5 w-3.5" />
                                  Inspect
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleBlock(u.id)}
                                  className={`h-8 px-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                                    u.is_blocked
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-amber-50 text-amber-800'
                                  }`}
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                  {u.is_blocked ? 'Unblock' : 'Block'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteUser(u.id, u.username)}
                                  className="h-8 px-2.5 rounded-xl bg-red-50 text-red-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  Delete
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                {filteredUsers.length > usersLimit && (
                  <div className="p-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                    <span>
                      Showing {Math.min(usersLimit, filteredUsers.length)} of {filteredUsers.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => setUsersLimit((prev) => prev + 25)}
                      className="h-9 px-4 rounded-xl border border-slate-200 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Show more
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* TAB B2: DIGITAL PRODUCTS & THEME STATS */}
            {tab === 'products' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {[
                    {
                      label: 'Total Products',
                      value: `${(data.storeStats?.totalProducts ?? 0).toLocaleString('en-NG')} (${data.storeStats?.activeProducts ?? 0} active)`,
                    },
                    {
                      label: 'Total Store Sales',
                      value: (data.storeStats?.totalSales ?? 0).toLocaleString('en-NG'),
                    },
                    {
                      label: 'Total Store Revenue',
                      value: formatNairaFromKobo(data.storeStats?.totalStoreRevenueKobo ?? 0),
                    },
                    {
                      label: 'Platform Store Commission (10%)',
                      value: formatNairaFromKobo(data.storeStats?.totalStoreCommissionKobo ?? 0),
                    },
                  ].map((kpi) => (
                    <div key={kpi.label} className="rounded-3xl bg-white border border-slate-200 p-6">
                      <p className="text-xs font-medium text-slate-500">{kpi.label}</p>
                      <p className="text-2xl font-display font-extrabold font-mono-nums text-slate-950 mt-2">
                        {kpi.value}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Theme Usage Breakdown */}
                <div className="rounded-3xl bg-white border border-slate-200 p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Palette className="h-5 w-5 text-purple-700" />
                      <h2 className="text-base font-display font-bold text-slate-950">Theme Usage Stats</h2>
                    </div>
                    <div className="flex items-center gap-3 text-xs font-semibold">
                      <span className="px-3 py-1 rounded-xl bg-slate-100 text-slate-700">
                        Free Themes: {data.storeStats?.freeThemeUsers ?? 0}
                      </span>
                      <span className="px-3 py-1 rounded-xl bg-purple-100 text-purple-800">
                        Premium Themes: {data.storeStats?.premiumThemeUsers ?? 0}
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                    {(Object.values(THEMES) as Array<(typeof THEMES)[ThemeId]>).map((t) => {
                      const count = data.storeStats?.themeCounts?.[t.id] ?? 0;
                      return (
                        <div key={t.id} className="rounded-2xl border border-slate-200 p-3 bg-slate-50">
                          <p className="text-[10px] font-bold uppercase text-slate-500">{t.tag}</p>
                          <p className="text-xs font-bold text-slate-900 truncate mt-0.5">{t.name}</p>
                          <p className="text-lg font-display font-extrabold font-mono-nums text-slate-950 mt-1">
                            {count}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Recent Product Sales (Masked Buyer Email & NO external product links) */}
                <div className="rounded-3xl bg-white border border-slate-200 overflow-hidden">
                  <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-display font-bold text-slate-950">
                        Recent Product Sales ({filteredSales.length})
                      </h2>
                      <p className="text-xs text-slate-500">
                        Buyer emails are privacy-masked and product delivery links are never shown in Admin.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="relative w-full sm:w-64">
                        <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={salesSearch}
                          onChange={(e) => {
                            setSalesSearch(e.target.value);
                            setSalesLimit(25);
                          }}
                          placeholder="Search product, @seller, ref..."
                          className="w-full h-10 pl-10 pr-4 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDownloadAdminCsv('sales')}
                        disabled={exportingType === 'sales' || (data.recentProductSales?.length ?? 0) === 0}
                        className="h-10 px-4 rounded-2xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2 disabled:opacity-45 cursor-pointer"
                      >
                        <Download className="h-4 w-4" />
                        {exportingType === 'sales' ? 'Exporting...' : 'Export CSV'}
                      </button>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500">
                        <tr>
                          <th className="px-5 py-3 font-semibold">Product</th>
                          <th className="px-5 py-3 font-semibold">Seller</th>
                          <th className="px-5 py-3 font-semibold">Buyer (Masked)</th>
                          <th className="px-5 py-3 font-semibold text-right">Amount</th>
                          <th className="px-5 py-3 font-semibold text-right">Fee (10%)</th>
                          <th className="px-5 py-3 font-semibold text-right">Creator Net</th>
                          <th className="px-5 py-3 font-semibold">Reference</th>
                          <th className="px-5 py-3 font-semibold text-right">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredSales.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="px-5 py-8 text-center text-slate-500">
                              {salesSearch.trim()
                                ? 'No product sales match your search.'
                                : 'No digital product sales recorded yet.'}
                            </td>
                          </tr>
                        ) : (
                          filteredSales.slice(0, salesLimit).map((sale) => (
                            <tr key={sale.id} className="hover:bg-slate-50/70">
                              <td className="px-5 py-3">
                                <p className="font-semibold text-slate-900">{sale.product_title}</p>
                                <p className="text-[11px] text-slate-500">
                                  {PRODUCT_TYPES[sale.product_type]?.shortLabel || sale.product_type}
                                </p>
                              </td>
                              <td className="px-5 py-3 font-semibold text-emerald-700">@{sale.seller_username}</td>
                              <td className="px-5 py-3 font-mono-nums text-xs text-slate-600">
                                {sale.buyer_email_masked}
                              </td>
                              <td className="px-5 py-3 text-right font-mono-nums">
                                {formatNairaFromKobo(sale.amount_kobo)}
                              </td>
                              <td className="px-5 py-3 text-right font-mono-nums text-purple-700">
                                {formatNairaFromKobo(sale.commission_kobo)}
                              </td>
                              <td className="px-5 py-3 text-right font-mono-nums font-semibold">
                                {formatNairaFromKobo(sale.net_kobo)}
                              </td>
                              <td className="px-5 py-3 font-mono-nums text-xs text-slate-500">
                                {sale.paystack_reference}
                              </td>
                              <td className="px-5 py-3 text-right font-mono-nums text-xs text-slate-500">
                                {new Date(sale.created_at).toLocaleString('en-NG')}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  {filteredSales.length > salesLimit && (
                    <div className="p-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                      <span>
                        Showing {Math.min(salesLimit, filteredSales.length)} of {filteredSales.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSalesLimit((prev) => prev + 25)}
                        className="h-9 px-4 rounded-xl border border-slate-200 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Show more
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB C: TIPS */}
            {tab === 'tips' && (
              <div className="rounded-3xl bg-white border border-slate-200 overflow-hidden">
                <div className="p-5 border-b border-slate-200 flex flex-wrap items-center gap-3">
                  <input
                    type="text"
                    value={tipSearch}
                    onChange={(e) => {
                      setTipSearch(e.target.value);
                      setTipsLimit(25);
                    }}
                    placeholder="Filter from_name or to_username..."
                    className="h-10 px-4 rounded-2xl border border-slate-200 text-sm flex-1 min-w-[200px]"
                  />
                  <input
                    type="date"
                    value={tipDateFilter}
                    onChange={(e) => {
                      setTipDateFilter(e.target.value);
                      setTipsLimit(25);
                    }}
                    className="h-10 px-3.5 rounded-2xl border border-slate-200 text-sm"
                  />
                  <input
                    type="number"
                    value={tipMinNgn}
                    onChange={(e) => {
                      setTipMinNgn(e.target.value);
                      setTipsLimit(25);
                    }}
                    placeholder="Min ₦"
                    className="h-10 w-28 px-3.5 rounded-2xl border border-slate-200 text-sm font-mono-nums"
                  />
                  <button
                    type="button"
                    onClick={() => handleDownloadAdminCsv('tips')}
                    disabled={exportingType === 'tips' || data.tips.length === 0}
                    className="h-10 px-4 rounded-2xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2 disabled:opacity-45 cursor-pointer"
                  >
                    <Download className="h-4 w-4" />
                    {exportingType === 'tips' ? 'Exporting...' : 'Export CSV'}
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-semibold">From</th>
                        <th className="px-5 py-3 font-semibold">To Creator</th>
                        <th className="px-5 py-3 font-semibold text-right">Amount</th>
                        <th className="px-5 py-3 font-semibold text-right">Fee (10%)</th>
                        <th className="px-5 py-3 font-semibold text-right">Creator Net</th>
                        <th className="px-5 py-3 font-semibold">Reference</th>
                        <th className="px-5 py-3 font-semibold text-right">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredTips.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-5 py-8 text-center text-slate-500">
                            No tip transactions match your filter.
                          </td>
                        </tr>
                      ) : (
                        filteredTips.slice(0, tipsLimit).map((t) => (
                          <tr key={t.id} className="hover:bg-slate-50/70">
                            <td className="px-5 py-3 font-medium">{t.from_name}</td>
                            <td className="px-5 py-3 font-semibold text-emerald-700">@{t.to_username}</td>
                            <td className="px-5 py-3 text-right font-mono-nums">{formatNairaFromKobo(t.amount_kobo)}</td>
                            <td className="px-5 py-3 text-right font-mono-nums text-purple-700">
                              {formatNairaFromKobo(t.commission_kobo)}
                            </td>
                            <td className="px-5 py-3 text-right font-mono-nums font-semibold">
                              {formatNairaFromKobo(t.net_kobo)}
                            </td>
                            <td className="px-5 py-3 font-mono-nums text-xs text-slate-500">{t.paystack_reference}</td>
                            <td className="px-5 py-3 text-right font-mono-nums text-xs text-slate-500">
                              {new Date(t.created_at).toLocaleString('en-NG')}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                {filteredTips.length > tipsLimit && (
                  <div className="p-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                    <span>
                      Showing {Math.min(tipsLimit, filteredTips.length)} of {filteredTips.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => setTipsLimit((prev) => prev + 25)}
                      className="h-9 px-4 rounded-xl border border-slate-200 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Show more
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* TAB D: PAYOUTS */}
            {tab === 'payouts' && (
              <div className="space-y-6">
                <div className="rounded-3xl bg-white border border-slate-200 overflow-hidden">
                  <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-display font-bold">
                        Pending Creator Payouts ({sortedPayoutQueue.length})
                      </h2>
                      <p className="text-xs text-slate-500">
                        Creators who requested payout are sorted to the top. Select after transferring via your bank
                        app, then click Mark as Paid.
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleExportCsv}
                        disabled={sortedPayoutQueue.length === 0}
                        className="h-10 px-4 rounded-2xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2 disabled:opacity-45"
                      >
                        <Download className="h-4 w-4" />
                        Export CSV
                      </button>
                      <button
                        type="button"
                        onClick={handleMarkPaid}
                        disabled={selectedPayoutIds.length === 0 || markingPaid}
                        className="h-10 px-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-purple-700 text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-45"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        {markingPaid ? 'Processing...' : `Mark as Paid (${selectedPayoutIds.length})`}
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500">
                        <tr>
                          <th className="px-5 py-3 w-10">
                            <input
                              type="checkbox"
                              aria-label="Select all payouts"
                              checked={
                                sortedPayoutQueue.length > 0 && selectedPayoutIds.length === sortedPayoutQueue.length
                              }
                              onChange={(e) =>
                                setSelectedPayoutIds(e.target.checked ? sortedPayoutQueue.map((u) => u.id) : [])
                              }
                            />
                          </th>
                          <th className="px-5 py-3 font-semibold">Username</th>
                          <th className="px-5 py-3 font-semibold">Requested</th>
                          <th className="px-5 py-3 font-semibold">Bank Code / Name</th>
                          <th className="px-5 py-3 font-semibold">Account Number</th>
                          <th className="px-5 py-3 font-semibold">Account Name</th>
                          <th className="px-5 py-3 font-semibold text-right">Amount to Pay</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {sortedPayoutQueue.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-5 py-8 text-center text-slate-500">
                              No pending payouts right now.
                            </td>
                          </tr>
                        ) : (
                          sortedPayoutQueue.map((u) => {
                            const checked = selectedPayoutIds.includes(u.id);
                            return (
                              <tr key={u.id} className="hover:bg-slate-50/70">
                                <td className="px-5 py-3">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) =>
                                      setSelectedPayoutIds((prev) =>
                                        e.target.checked ? [...prev, u.id] : prev.filter((id) => id !== u.id)
                                      )
                                    }
                                  />
                                </td>
                                <td className="px-5 py-3 font-semibold">@{u.username}</td>
                                <td className="px-5 py-3 whitespace-nowrap">
                                  {u.payout_requested_at ? (
                                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-emerald-100 text-emerald-800">
                                      Requested {new Date(u.payout_requested_at).toLocaleDateString('en-NG')}
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-500">
                                      Not requested yet
                                    </span>
                                  )}
                                </td>
                                <td className="px-5 py-3 text-slate-600">
                                  {u.bank_code ? `${u.bank_code} · ${u.bank_name}` : 'Bank not set'}
                                </td>
                                <td className="px-5 py-3 font-mono-nums">{u.account_number || '—'}</td>
                                <td className="px-5 py-3">{u.account_name || u.name}</td>
                                <td className="px-5 py-3 text-right font-mono-nums font-bold text-emerald-700">
                                  {formatNairaFromKobo(u.pending_balance_kobo)}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Completed Payout History Table */}
                <div className="rounded-3xl bg-white border border-slate-200 overflow-hidden">
                  <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-display font-bold">
                        Completed Payout History ({filteredPayoutHistory.length}
                        {payoutHistorySearch.trim() ? ` of ${data.payoutHistory.length}` : ''})
                      </h2>
                      <p className="text-xs text-slate-500">
                        Record of all creator payouts marked as paid.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="relative">
                        <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={payoutHistorySearch}
                          onChange={(e) => setPayoutHistorySearch(e.target.value)}
                          placeholder="Search user, bank, acct..."
                          className="h-10 pl-9 pr-3 w-56 rounded-2xl border border-slate-200 bg-slate-50 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleExportPayoutHistoryCsv}
                        disabled={filteredPayoutHistory.length === 0}
                        className="h-10 px-4 rounded-2xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2 disabled:opacity-45"
                      >
                        <Download className="h-4 w-4" />
                        Export CSV
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500">
                        <tr>
                          <th className="px-5 py-3 font-semibold">Username</th>
                          <th className="px-5 py-3 font-semibold">Bank Code / Name</th>
                          <th className="px-5 py-3 font-semibold">Account Number</th>
                          <th className="px-5 py-3 font-semibold">Account Name</th>
                          <th className="px-5 py-3 font-semibold text-right">Amount Paid</th>
                          <th className="px-5 py-3 font-semibold text-right">Paid Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredPayoutHistory.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                              {payoutHistorySearch.trim()
                                ? 'No completed payouts match your search.'
                                : 'No completed payouts recorded yet.'}
                            </td>
                          </tr>
                        ) : (
                          filteredPayoutHistory.map((p) => (
                            <tr key={p.id} className="hover:bg-slate-50/70">
                              <td className="px-5 py-3 font-semibold">@{p.username}</td>
                              <td className="px-5 py-3 text-slate-600">
                                {p.bank_code ? `${p.bank_code} · ${p.bank_name}` : p.bank_name || '—'}
                              </td>
                              <td className="px-5 py-3 font-mono-nums">{p.account_number || '—'}</td>
                              <td className="px-5 py-3">{p.account_name || '—'}</td>
                              <td className="px-5 py-3 text-right font-mono-nums font-bold text-emerald-700">
                                {formatNairaFromKobo(p.amount_kobo)}
                              </td>
                              <td className="px-5 py-3 text-right text-xs font-mono-nums text-slate-500">
                                {new Date(p.paid_at).toLocaleDateString('en-NG')}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* TAB E: PRO PAYMENTS */}
            {tab === 'pro' && (
              <div className="rounded-3xl bg-white border border-slate-200 overflow-hidden">
                <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h2 className="text-base font-display font-bold">
                    Pro Subscription Payments ({filteredProPayments.length})
                  </h2>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="relative w-full sm:w-64">
                      <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={proSearch}
                        onChange={(e) => {
                          setProSearch(e.target.value);
                          setProLimit(25);
                        }}
                        placeholder="Search @username or reference..."
                        className="w-full h-10 pl-10 pr-4 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDownloadAdminCsv('pro')}
                      disabled={exportingType === 'pro' || data.proPayments.length === 0}
                      className="h-10 px-4 rounded-2xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2 disabled:opacity-45 cursor-pointer"
                    >
                      <Download className="h-4 w-4" />
                      {exportingType === 'pro' ? 'Exporting...' : 'Export CSV'}
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-semibold">Username</th>
                        <th className="px-5 py-3 font-semibold text-right">Amount</th>
                        <th className="px-5 py-3 font-semibold">Paystack Reference</th>
                        <th className="px-5 py-3 font-semibold text-right">Paid Date</th>
                        <th className="px-5 py-3 font-semibold text-right">Expires At</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredProPayments.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                            {proSearch.trim()
                              ? 'No Pro payments match your search.'
                              : 'No Pro subscription payments recorded yet.'}
                          </td>
                        </tr>
                      ) : (
                        filteredProPayments.slice(0, proLimit).map((p) => (
                          <tr key={p.id} className="hover:bg-slate-50/70">
                            <td className="px-5 py-3 font-semibold text-purple-700">@{p.username}</td>
                            <td className="px-5 py-3 text-right font-mono-nums font-semibold">
                              {formatNairaFromKobo(p.amount_kobo)}
                            </td>
                            <td className="px-5 py-3 font-mono-nums text-xs text-slate-500">{p.paystack_reference}</td>
                            <td className="px-5 py-3 text-right font-mono-nums text-xs text-slate-500">
                              {new Date(p.created_at).toLocaleDateString('en-NG')}
                            </td>
                            <td className="px-5 py-3 text-right font-mono-nums text-xs text-slate-700">
                              {new Date(p.expires_at).toLocaleDateString('en-NG')}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                {filteredProPayments.length > proLimit && (
                  <div className="p-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                    <span>
                      Showing {Math.min(proLimit, filteredProPayments.length)} of {filteredProPayments.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => setProLimit((prev) => prev + 25)}
                      className="h-9 px-4 rounded-xl border border-slate-200 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Show more
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* TAB F: AD SETTINGS */}
            {tab === 'ads' && (
              <form onSubmit={handleSaveAdSettings} className="rounded-3xl bg-white border border-slate-200 p-6 sm:p-8 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
                  <div>
                    <h2 className="text-lg font-display font-bold text-slate-950">Free Plan Ad Settings</h2>
                    <p className="text-sm text-slate-600 mt-1">
                      100% of ad revenue goes to admin. Active Pro users and their supporters see zero ads.
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={adsEnabled}
                    onClick={() => setAdsEnabled((prev) => !prev)}
                    className={`h-11 px-5 rounded-2xl text-xs font-bold inline-flex items-center gap-2 transition-colors shrink-0 ${
                      adsEnabled
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                    }`}
                  >
                    <span>{adsEnabled ? 'Free Plan Ads: ON' : 'Free Plan Ads: OFF'}</span>
                  </button>
                </div>

                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-600 space-y-1.5">
                  <p className="font-semibold text-slate-800">Where this ad code loads:</p>
                  <p>• Free / Expired Pro public bio links: 5-second interstitial once every 30 minutes per visitor.</p>
                  <p>• Free / Expired Pro creator dashboard: 6-second auto-closing break every 5 minutes.</p>
                  <p>• Never loads on Landing, Login, Register, Forgot Password, Paystack Tip Jar, Admin, or Pro profiles.</p>
                </div>

                <div>
                  <label htmlFor="admin-ad-code" className="block text-xs font-semibold text-slate-700 mb-2">
                    Monetag or Google AdSense Snippet (HTML / Script)
                  </label>
                  <textarea
                    id="admin-ad-code"
                    rows={8}
                    value={adCode}
                    onChange={(e) => setAdCode(e.target.value)}
                    placeholder="Paste your Monetag or Google AdSense banner/interstitial script tag here..."
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  />
                  <p className="text-[11px] text-slate-500 mt-1.5">
                    Stored safely in the database and never executed inside the Admin Console.
                    {adUpdatedAt ? ` Last updated: ${new Date(adUpdatedAt).toLocaleString('en-NG')}.` : ''}
                  </p>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingAds}
                    className="h-11 px-7 rounded-2xl bg-gradient-to-r from-emerald-600 to-purple-700 text-white text-sm font-semibold hover:opacity-95 transition-opacity inline-flex items-center gap-2 disabled:opacity-60"
                  >
                    {savingAds && <Loader2 className="h-4 w-4 animate-spin" />}
                    Save Ad Settings
                  </button>
                </div>
              </form>
            )}

            {/* TAB G: ADMIN PRODUCT PROMO & CLICK ANALYTICS */}
            {tab === 'promo' && (
              <AdminPromoManager
                promoData={promoData}
                onRefresh={loadOverview}
                onMessage={setMessage}
              />
            )}

            {/* TAB H: SUPPORT & REPORTS INBOX */}
            {tab === 'support' && (
              <AdminSupportTicketsPanel
                onOpenCountChange={setOpenTicketsCount}
                onMessage={setMessage}
              />
            )}

            {/* TAB I: SITE SETTINGS */}
            {tab === 'settings' && (
              <AdminSiteSettingsPanel onMessage={setMessage} />
            )}

            {/* TAB J: SYSTEM HEALTH, ERROR TRACKING & AUDIT LOG */}
            {tab === 'health' && (
              <div className="space-y-6">
                <AdminHealthErrorsPanel
                  onOpenCountChange={setOpenErrorsCount}
                  onMessage={setMessage}
                />
                <AdminAuditLogPanel onMessage={setMessage} />
              </div>
            )}
          </>
        ) : (
          <div className="rounded-3xl bg-white border border-slate-200 p-8 text-center space-y-4">
            <p className="text-sm font-medium text-slate-700">
              Network connection interrupted. Your admin session is safe — please retry.
            </p>
            <button
              type="button"
              onClick={() => loadOverview({ silent: false })}
              className="h-10 px-5 rounded-2xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
            >
              Retry
            </button>
          </div>
        )}
      </div>

      <ConfirmModal
        open={Boolean(pendingDeleteUser)}
        title="Delete User Account"
        message={
          pendingDeleteUser
            ? `Delete @${pendingDeleteUser.username} and all their links permanently? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete Permanently"
        tone="danger"
        loading={deletingUser}
        onConfirm={confirmDeleteUser}
        onCancel={() => {
          if (!deletingUser) setPendingDeleteUser(null);
        }}
      />

      <AdminUserAbuseModal
        userId={inspectUserId}
        onClose={() => setInspectUserId(null)}
        onUpdated={() => loadOverview({ silent: true })}
        onMessage={setMessage}
      />

      <AdminUserDetailsDrawer
        userId={detailsUserId}
        onClose={() => setDetailsUserId(null)}
        onUpdated={() => loadOverview({ silent: true })}
        onMessage={setMessage}
        onInspectAbuse={(uid) => {
          setInspectUserId(uid);
        }}
      />
    </div>
  );
}
