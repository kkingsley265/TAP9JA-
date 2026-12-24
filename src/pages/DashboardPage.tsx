import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Bell,
  Check,
  Copy,
  Crown,
  ExternalLink,
  GripVertical,
  HeartHandshake,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  LogOut,
  MailCheck,
  Megaphone,
  Pencil,
  PlayCircle,
  Plus,
  QrCode,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Trash2,
  UserCog,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ClicksBarChart, ViewsLineChart } from '../components/AnalyticsCharts';
import { Avatar } from '../components/Avatar';
import { BrandMark } from '../components/BrandMark';
import { FreePlanAdModal } from '../components/FreePlanAdModal';
import { PasswordInput } from '../components/PasswordInput';
import { PlatformBadgeIcon, VerifiedBlueTick } from '../components/PlatformIcon';
import { QrModal } from '../components/QrModal';
import {
  apiFetch,
  getUserToken,
  openPaystackPopup,
  setUserToken,
  type CreatorLink,
  type CreatorProduct,
  type NotificationItem,
  type PlanNotice,
  type ProductSaleRecord,
  type ProPaymentHistoryItem,
  type PublicConfig,
  type SiteAnnouncement,
  type UserProfile,
} from '../lib/api';
import { usePageResumeRefresh } from '../lib/usePageResumeRefresh';
import {
  detectPlatform,
  formatNairaFromKobo,
  FREE_THEME_IDS,
  NIGERIAN_BANKS,
  parsePreviewEmbed,
  PRO_THEME_IDS,
  PRODUCT_TYPES,
  THEMES,
  type ProductType,
  type ThemeId,
} from '../shared/platforms';

type TabId = 'links' | 'store' | 'profile' | 'analytics' | 'tips' | 'pro';

interface AnalyticsPayload {
  summary: {
    totalViews: number;
    totalClicks: number;
    totalTipsGrossKobo: number;
    totalTipsCount: number;
    pendingBalanceKobo: number;
    totalEarningsKobo: number;
  };
  clicksPerLink: Array<{ id: string; title: string; platform: string; clicks: number }>;
  viewsLast7Days: Array<{ date: string; label: string; views: number }>;
  recentClicks: Array<{ id: string; link_title: string; platform: string; clicked_at: string }>;
}

interface TipsPayload {
  pendingBalanceKobo: number;
  totalEarningsKobo: number;
  tipEarningsKobo: number;
  storeEarningsKobo: number;
  payoutRequestedAt: string | null;
  tips: Array<{
    id: string;
    from_name: string;
    message: string;
    amount_kobo: number;
    commission_kobo: number;
    net_kobo: number;
    paystack_reference: string;
    created_at: string;
  }>;
  productSales: ProductSaleRecord[];
  payouts: Array<{
    id: string;
    bank_name: string;
    account_number: string;
    account_name: string;
    amount_kobo: number;
    paid_at: string;
  }>;
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<TabId>('links');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [links, setLinks] = useState<CreatorLink[]>([]);
  const [planNotice, setPlanNotice] = useState<PlanNotice | null>(null);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  // Links state
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [addingLink, setAddingLink] = useState(false);
  const [editingLinkId, setEditingLinkId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [draggedId, setDraggedId] = useState<string | null>(null);

  // Store state
  const [products, setProducts] = useState<CreatorProduct[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [prodTitle, setProdTitle] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodPrice, setProdPrice] = useState('2500');
  const [prodType, setProdType] = useState<ProductType>('video');
  const [prodCoverUrl, setProdCoverUrl] = useState('');
  const [prodPreviewUrl, setProdPreviewUrl] = useState('');
  const [prodExternalUrl, setProdExternalUrl] = useState('');
  const [savingProduct, setSavingProduct] = useState(false);

  // Profile form state
  const [pName, setPName] = useState('');
  const [pBio, setPBio] = useState('');
  const [pAvatar, setPAvatar] = useState('');
  const [pYoutube, setPYoutube] = useState('');
  const [pSpotify, setPSpotify] = useState('');
  const [pWhatsapp, setPWhatsapp] = useState('');
  const [pTheme, setPTheme] = useState<ThemeId>('free_theme_1');
  const [lockedThemeUpsell, setLockedThemeUpsell] = useState(false);
  const [pBankCode, setPBankCode] = useState('');
  const [pAccountNumber, setPAccountNumber] = useState('');
  const [pAccountName, setPAccountName] = useState('');
  const [pTipsEnabled, setPTipsEnabled] = useState(true);
  const [pMinTipNgn, setPMinTipNgn] = useState('100');
  const [savingProfile, setSavingProfile] = useState(false);

  // Analytics, Earnings & Pro History state
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null);
  const [tipsData, setTipsData] = useState<TipsPayload | null>(null);
  const [proHistory, setProHistory] = useState<ProPaymentHistoryItem[]>([]);
  const [loadingProHistory, setLoadingProHistory] = useState(false);
  const [earningsFilter, setEarningsFilter] = useState<'all' | 'tips' | 'store'>('all');
  const [requestingPayout, setRequestingPayout] = useState(false);
  const [upgradingPro, setUpgradingPro] = useState(false);

  // Notifications & Broadcast Announcement state
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [markingRead, setMarkingRead] = useState(false);
  const [announcement, setAnnouncement] = useState<SiteAnnouncement | null>(null);
  const [dismissedAnnKey, setDismissedAnnKey] = useState<string>(() => {
    try {
      return window.localStorage.getItem('tap9ja_dismissed_ann') || '';
    } catch {
      return '';
    }
  });

  // Account Security state (Change Password + Delete Own Account)
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  // Free Plan Dashboard Ad state (never runs for active Pro users)
  const [adConfig, setAdConfig] = useState<{ adsEnabled: boolean; adCode: string } | null>(null);
  const [dashAdOpen, setDashAdOpen] = useState(false);

  // Email verification state (for new free accounts)
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyingEmail, setVerifyingEmail] = useState(false);
  const [resendingCode, setResendingCode] = useState(false);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  };

  const lastSyncedProfileRef = useRef<{
    name: string;
    bio: string;
    avatar_url: string;
    youtube_url: string;
    spotify_url: string;
    whatsapp_number: string;
    theme: ThemeId;
    bank_code: string;
    account_number: string;
    account_name: string;
    tips_enabled: boolean;
    min_tip_ngn: string;
  } | null>(null);

  const profileFormValuesRef = useRef({
    name: '',
    bio: '',
    avatar_url: '',
    youtube_url: '',
    spotify_url: '',
    whatsapp_number: '',
    theme: 'free_theme_1' as ThemeId,
    bank_code: '',
    account_number: '',
    account_name: '',
    tips_enabled: true,
    min_tip_ngn: '100',
  });
  profileFormValuesRef.current = {
    name: pName,
    bio: pBio,
    avatar_url: pAvatar,
    youtube_url: pYoutube,
    spotify_url: pSpotify,
    whatsapp_number: pWhatsapp,
    theme: pTheme,
    bank_code: pBankCode,
    account_number: pAccountNumber,
    account_name: pAccountName,
    tips_enabled: pTipsEnabled,
    min_tip_ngn: pMinTipNgn,
  };

  const syncFormFromUser = (u: UserProfile) => {
    const nextSnapshot = {
      name: u.name || '',
      bio: u.bio || '',
      avatar_url: u.avatar_url || '',
      youtube_url: u.youtube_url || '',
      spotify_url: u.spotify_url || '',
      whatsapp_number: u.whatsapp_number || '',
      theme: ((u.theme as ThemeId) || 'free_theme_1'),
      bank_code: u.bank_code || '',
      account_number: u.account_number || '',
      account_name: u.account_name || '',
      tips_enabled: u.tips_enabled !== false,
      min_tip_ngn: String(Math.max(100, Number(u.min_tip_ngn ?? 100))),
    };
    lastSyncedProfileRef.current = nextSnapshot;
    setPName(nextSnapshot.name);
    setPBio(nextSnapshot.bio);
    setPAvatar(nextSnapshot.avatar_url);
    setPYoutube(nextSnapshot.youtube_url);
    setPSpotify(nextSnapshot.spotify_url);
    setPWhatsapp(nextSnapshot.whatsapp_number);
    setPTheme(nextSnapshot.theme);
    setPBankCode(nextSnapshot.bank_code);
    setPAccountNumber(nextSnapshot.account_number);
    setPAccountName(nextSnapshot.account_name);
    setPTipsEnabled(nextSnapshot.tips_enabled);
    setPMinTipNgn(nextSnapshot.min_tip_ngn);
  };

  const isProfileFormDirty = () => {
    const baseline = lastSyncedProfileRef.current;
    if (!baseline) return false;
    const current = profileFormValuesRef.current;
    return (
      current.name !== baseline.name ||
      current.bio !== baseline.bio ||
      current.avatar_url !== baseline.avatar_url ||
      current.youtube_url !== baseline.youtube_url ||
      current.spotify_url !== baseline.spotify_url ||
      current.whatsapp_number !== baseline.whatsapp_number ||
      current.theme !== baseline.theme ||
      current.bank_code !== baseline.bank_code ||
      current.account_number !== baseline.account_number ||
      current.account_name !== baseline.account_name ||
      current.tips_enabled !== baseline.tips_enabled ||
      current.min_tip_ngn !== baseline.min_tip_ngn
    );
  };

  const loadAccount = useCallback(async (options?: { silent?: boolean }) => {
    const silent = Boolean(options?.silent);
    if (!getUserToken()) {
      navigate('/login', { replace: true });
      return;
    }
    try {
      const [meRes, cfgRes, notifRes, annRes] = await Promise.all([
        apiFetch<{ user: UserProfile; links: CreatorLink[]; planNotice?: PlanNotice }>('/api/me'),
        apiFetch<PublicConfig>('/api/config', { authMode: 'none' }),
        apiFetch<{ notifications: NotificationItem[]; unreadCount: number }>('/api/notifications').catch(() => null),
        apiFetch<SiteAnnouncement>('/api/announcement', { authMode: 'none' }).catch(() => null),
      ]);
      setLoadError('');
      setUser(meRes.user);
      setLinks(meRes.links);
      setPlanNotice(meRes.planNotice || null);
      setConfig(cfgRes);
      if (notifRes) {
        setNotifications(notifRes.notifications || []);
        setUnreadCount(Number(notifRes.unreadCount ?? 0));
      }
      if (annRes) {
        setAnnouncement(annRes);
      }
      if (!silent || !isProfileFormDirty()) {
        syncFormFromUser(meRes.user);
      }
    } catch (err) {
      const status = (err as Error & { status?: number })?.status;
      if (status === 401 || status === 403) {
        setUserToken(null);
        navigate('/login', { replace: true });
      } else if (!silent && !lastSyncedProfileRef.current) {
        setLoadError('Network connection interrupted. Your session is safe — please retry.');
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [navigate]);

  const loadProducts = useCallback(async (options?: { silent?: boolean }) => {
    const silent = Boolean(options?.silent);
    if (!silent) setLoadingProducts(true);
    try {
      const res = await apiFetch<{ products: CreatorProduct[] }>('/api/products');
      setProducts(res.products || []);
    } catch {
      // ignore load failure
    } finally {
      if (!silent) setLoadingProducts(false);
    }
  }, []);

  useEffect(() => {
    loadAccount();
  }, [loadAccount]);

  useEffect(() => {
    if (!user) return;
    if (activeTab === 'analytics') {
      apiFetch<AnalyticsPayload>('/api/analytics')
        .then(setAnalytics)
        .catch(() => {});
    } else if (activeTab === 'tips') {
      apiFetch<TipsPayload>('/api/tips')
        .then(setTipsData)
        .catch(() => {});
    } else if (activeTab === 'store') {
      loadProducts();
    } else if (activeTab === 'pro') {
      setLoadingProHistory(true);
      apiFetch<{ payments: ProPaymentHistoryItem[] }>('/api/pro/history')
        .then((res) => setProHistory(res.payments || []))
        .catch(() => {})
        .finally(() => setLoadingProHistory(false));
    }
  }, [activeTab, user, loadProducts]);

  const refreshOnResume = useCallback(async () => {
    if (!getUserToken()) return;
    await loadAccount({ silent: true });
    if (activeTab === 'analytics') {
      apiFetch<AnalyticsPayload>('/api/analytics')
        .then(setAnalytics)
        .catch(() => {});
    } else if (activeTab === 'tips') {
      apiFetch<TipsPayload>('/api/tips')
        .then(setTipsData)
        .catch(() => {});
    } else if (activeTab === 'store') {
      await loadProducts({ silent: true });
    } else if (activeTab === 'pro') {
      apiFetch<{ payments: ProPaymentHistoryItem[] }>('/api/pro/history')
        .then((res) => setProHistory(res.payments || []))
        .catch(() => {});
    }
  }, [activeTab, loadAccount, loadProducts]);

  usePageResumeRefresh(refreshOnResume, { enabled: Boolean(getUserToken()), minIntervalMs: 2500 });

  useEffect(() => {
    if (!user || user.is_pro) {
      setAdConfig(null);
      setDashAdOpen(false);
      return;
    }
    let cancelled = false;
    apiFetch<{ adsEnabled: boolean; adCode: string }>('/api/ads/config', {
      authMode: 'none',
      cache: 'no-store',
    })
      .then((res) => {
        if (!cancelled) setAdConfig(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user?.id, user?.is_pro]);

  useEffect(() => {
    if (!user || user.is_pro || !adConfig?.adsEnabled) return;

    const FIVE_MINUTES_MS = 5 * 60 * 1000;
    const STORAGE_KEY = 'tap9ja_dash_ad_last';

    const checkAndShow = () => {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) {
          window.localStorage.setItem(STORAGE_KEY, String(Date.now()));
          return;
        }
        const lastShown = Number(raw);
        if (!Number.isFinite(lastShown) || Date.now() - lastShown >= FIVE_MINUTES_MS) {
          window.localStorage.setItem(STORAGE_KEY, String(Date.now()));
          setDashAdOpen(true);
        }
      } catch {
        // fallback if storage unavailable
      }
    };

    checkAndShow();
    const interval = window.setInterval(checkAndShow, 15000);
    return () => window.clearInterval(interval);
  }, [user, adConfig]);

  const handleLogout = () => {
    setUserToken(null);
    navigate('/login');
  };

  const handleCopyProfile = async () => {
    if (!user) return;
    const url = `${window.location.origin}/u/${user.username}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // ignore
    }
  };

  // Links Handlers & Anti-Abuse Limits (backend always enforces independently)
  const needsEmailVerify = Boolean(user && !user.is_pro && user.email_verified === false);
  const freeLinkLimit = user?.is_pro ? Infinity : (user?.free_link_limit ?? 5);
  const isRestricted = Boolean(user && !user.is_pro && (user.account_status === 'restricted' || freeLinkLimit === 0));
  const freeLinkLimitReached = Boolean(user && !user.is_pro && !isRestricted && links.length >= freeLinkLimit);
  const addLinkBlocked = needsEmailVerify || isRestricted || freeLinkLimitReached;

  const handleVerifyEmail = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = verifyCode.trim();
    if (!/^\d{6}$/.test(cleaned)) {
      showToast('error', 'Please enter the 6-digit verification code from your email.');
      return;
    }
    setVerifyingEmail(true);
    try {
      const res = await apiFetch<{ ok: boolean; message?: string; user: UserProfile }>(
        '/api/auth/verify-email',
        {
          method: 'POST',
          body: JSON.stringify({ code: cleaned }),
        }
      );
      if (res.user) {
        setUser(res.user);
      }
      setVerifyCode('');
      showToast('success', res.message || 'Email verified! You can now add links.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setVerifyingEmail(false);
    }
  };

  const handleResendVerification = async () => {
    setResendingCode(true);
    try {
      const res = await apiFetch<{ ok: boolean; message?: string }>('/api/auth/send-verification', {
        method: 'POST',
      });
      showToast('success', res.message || 'Verification code sent to your email.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not send verification code right now.');
    } finally {
      setResendingCode(false);
    }
  };

  const handleAddLink = async (e: FormEvent) => {
    e.preventDefault();
    if (needsEmailVerify) {
      showToast('error', 'Please verify your email address before adding links.');
      return;
    }
    if (isRestricted) {
      showToast(
        'error',
        'This free account is restricted from adding links. Upgrade this account to Pro ₦1,000/month to unlock unlimited links.'
      );
      return;
    }
    if (freeLinkLimitReached) {
      showToast(
        'error',
        freeLinkLimit === 2
          ? 'Free plan limited to 2 links on this account — Upgrade to Pro ₦1,000/month for unlimited.'
          : 'Free plan limited to 5 links — Upgrade to Pro ₦1,000/month for unlimited.'
      );
      return;
    }
    setAddingLink(true);
    try {
      const res = await apiFetch<{ link: CreatorLink }>('/api/links', {
        method: 'POST',
        body: JSON.stringify({ title: newTitle.trim(), url: newUrl.trim() }),
      });
      setLinks((prev) => [...prev, res.link]);
      setNewTitle('');
      setNewUrl('');
      showToast('success', 'Link added to your TAP9JA page.');
    } catch (err) {
      const code = (err as Error & { code?: string }).code;
      if (code === 'ACCOUNT_RESTRICTED' || code === 'EMAIL_NOT_VERIFIED' || code === 'FREE_LIMIT_REACHED') {
        loadAccount();
      }
      showToast('error', err instanceof Error ? err.message : 'Could not add link.');
    } finally {
      setAddingLink(false);
    }
  };

  const handleToggleLink = async (link: CreatorLink) => {
    try {
      const res = await apiFetch<{ link: CreatorLink }>(`/api/links/${link.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: !link.is_active }),
      });
      setLinks((prev) => prev.map((l) => (l.id === link.id ? res.link : l)));
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not update link.');
    }
  };

  const handleSaveLinkEdit = async (linkId: string) => {
    try {
      const res = await apiFetch<{ link: CreatorLink }>(`/api/links/${linkId}`, {
        method: 'PUT',
        body: JSON.stringify({ title: editTitle.trim(), url: editUrl.trim() }),
      });
      setLinks((prev) => prev.map((l) => (l.id === linkId ? res.link : l)));
      setEditingLinkId(null);
      showToast('success', 'Link updated.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not update link.');
    }
  };

  const handleDeleteLink = async (linkId: string) => {
    try {
      await apiFetch(`/api/links/${linkId}`, { method: 'DELETE' });
      setLinks((prev) => prev.filter((l) => l.id !== linkId));
      showToast('success', 'Link removed.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not delete link.');
    }
  };

  const persistReorder = async (nextLinks: CreatorLink[]) => {
    setLinks(nextLinks);
    try {
      await apiFetch('/api/links/reorder', {
        method: 'PUT',
        body: JSON.stringify({ orderedIds: nextLinks.map((l) => l.id) }),
      });
    } catch {
      showToast('error', 'Failed to save link order.');
    }
  };

  const moveLinkBy = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= links.length) return;
    const copy = [...links];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    persistReorder(copy);
  };

  const handleDragStart = (id: string) => setDraggedId(id);
  const handleDragOver = (e: DragEvent<HTMLDivElement>) => e.preventDefault();
  const handleDrop = (targetId: string) => {
    if (!draggedId || draggedId === targetId) return;
    const fromIdx = links.findIndex((l) => l.id === draggedId);
    const toIdx = links.findIndex((l) => l.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const copy = [...links];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    setDraggedId(null);
    persistReorder(copy);
  };

  // Profile Save
  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({
          name: pName,
          bio: pBio,
          avatar_url: pAvatar,
          youtube_url: pYoutube,
          spotify_url: pSpotify,
          whatsapp_number: pWhatsapp,
          theme: pTheme,
          bank_code: pBankCode,
          account_number: pAccountNumber,
          account_name: pAccountName,
          tips_enabled: pTipsEnabled,
          min_tip_ngn: Math.max(100, Math.round(Number(pMinTipNgn) || 100)),
        }),
      });
      setUser(res.user);
      syncFormFromUser(res.user);
      showToast('success', 'Profile, Tip Jar & bank details saved.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleMarkNotificationsRead = async () => {
    if (unreadCount === 0) return;
    setMarkingRead(true);
    try {
      await apiFetch('/api/notifications/mark-read', { method: 'POST', body: JSON.stringify({}) });
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch {
      showToast('error', 'Could not mark notifications as read.');
    } finally {
      setMarkingRead(false);
    }
  };

  const handleDismissAnnouncement = () => {
    if (!announcement) return;
    const key = `${announcement.updatedAt || ''}:${announcement.message}`;
    setDismissedAnnKey(key);
    try {
      window.localStorage.setItem('tap9ja_dismissed_ann', key);
    } catch {
      // ignore storage errors
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      showToast('error', 'New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('error', 'New passwords do not match.');
      return;
    }
    setChangingPassword(true);
    try {
      const res = await apiFetch<{ ok: boolean; message?: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast('success', res.message || 'Password updated successfully.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to update password.');
    } finally {
      setChangingPassword(false);
    }
  };

  const handleDeleteOwnAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!deletePassword) {
      setDeleteError('Please enter your current password to confirm.');
      return;
    }
    setDeletingAccount(true);
    setDeleteError('');
    try {
      await apiFetch('/api/account', {
        method: 'DELETE',
        body: JSON.stringify({ password: deletePassword }),
      });
      setUserToken(null);
      navigate('/', { replace: true });
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Could not delete account.');
    } finally {
      setDeletingAccount(false);
    }
  };

  // Request Payout
  const handleRequestPayout = async () => {
    setRequestingPayout(true);
    try {
      const res = await apiFetch<{ payoutRequestedAt: string }>('/api/payouts/request', {
        method: 'POST',
      });
      setTipsData((prev) => (prev ? { ...prev, payoutRequestedAt: res.payoutRequestedAt } : prev));
      setUser((prev) => (prev ? { ...prev, payout_requested_at: res.payoutRequestedAt } : prev));
      showToast('success', 'Payout request logged! Admin processes payouts every Friday.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not request payout.');
    } finally {
      setRequestingPayout(false);
    }
  };

  // Upgrade to Pro (₦1,000 / 30 days)
  const handleUpgradePro = () => {
    if (!user) return;
    if (config?.paystackKeyMismatch) {
      showToast(
        'error',
        'Paystack key mismatch: Public Key and Secret Key must both be LIVE (or both TEST) in Cloudflare Environment Variables.'
      );
      return;
    }
    if (!config?.paystackConfigured || !config.paystackPublicKey) {
      showToast(
        'error',
        'Paystack is not configured yet. Add PAYSTACK_PUBLIC_KEY and PAYSTACK_SECRET_KEY in Cloudflare Environment Variables.'
      );
      return;
    }

    setUpgradingPro(true);
    openPaystackPopup({
      publicKey: config.paystackPublicKey,
      email: user.email,
      amountKobo: config.proPriceKobo || 100000,
      metadata: {
        type: 'pro_subscription',
        username: user.username,
        user_id: user.id,
      },
      onSuccess: async (reference) => {
        try {
          const res = await apiFetch<{ verified: boolean; user: UserProfile }>('/api/payments/verify-pro', {
            method: 'POST',
            body: JSON.stringify({ reference }),
          });
          setUser(res.user);
          syncFormFromUser(res.user);
          showToast('success', 'Welcome to TAP9JA Pro! Unlimited links & all themes unlocked for 30 days.');
        } catch (err) {
          showToast('error', err instanceof Error ? err.message : 'Could not verify Pro payment.');
        } finally {
          setUpgradingPro(false);
        }
      },
      onCancel: async (reference) => {
        try {
          const res = await apiFetch<{ verified: boolean; user: UserProfile }>('/api/payments/verify-pro', {
            method: 'POST',
            body: JSON.stringify({ reference }),
          });
          if (res.verified && res.user) {
            setUser(res.user);
            syncFormFromUser(res.user);
            showToast('success', 'Welcome to TAP9JA Pro! Unlimited links & all themes unlocked for 30 days.');
          }
        } catch {
          // Cancelled without completing payment
        } finally {
          setUpgradingPro(false);
        }
      },
      onError: (msg) => {
        setUpgradingPro(false);
        showToast('error', msg);
      },
    });
  };

  // Store CRUD handlers
  const activeProductsCount = products.filter((p) => p.is_active).length;
  const freeProductLimitReached = Boolean(user && !user.is_pro && activeProductsCount >= 3);

  const resetProductForm = () => {
    setEditingProductId(null);
    setProdTitle('');
    setProdDesc('');
    setProdPrice('2500');
    setProdType('video');
    setProdCoverUrl('');
    setProdPreviewUrl('');
    setProdExternalUrl('');
  };

  const handleSaveProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingProductId && freeProductLimitReached) {
      showToast('error', 'Free plan limited to 3 active products — Upgrade to Pro ₦1,000/month for unlimited.');
      return;
    }
    const trimmedPreview = prodPreviewUrl.trim();
    if (trimmedPreview && !parsePreviewEmbed(trimmedPreview)) {
      showToast('error', 'Preview Link must be a valid YouTube, Audiomack, Spotify, or Boomplay link (or leave blank).');
      return;
    }
    setSavingProduct(true);
    try {
      if (editingProductId) {
        const res = await apiFetch<{ product: CreatorProduct }>(`/api/products/${editingProductId}`, {
          method: 'PUT',
          body: JSON.stringify({
            title: prodTitle.trim(),
            description: prodDesc.trim(),
            price_ngn: Number(prodPrice),
            product_type: prodType,
            cover_url: prodCoverUrl.trim(),
            preview_url: trimmedPreview,
            external_url: prodExternalUrl.trim(),
          }),
        });
        setProducts((prev) => prev.map((p) => (p.id === editingProductId ? res.product : p)));
        resetProductForm();
        showToast('success', 'Product updated on your store.');
      } else {
        const res = await apiFetch<{ product: CreatorProduct }>('/api/products', {
          method: 'POST',
          body: JSON.stringify({
            title: prodTitle.trim(),
            description: prodDesc.trim(),
            price_ngn: Number(prodPrice),
            product_type: prodType,
            cover_url: prodCoverUrl.trim(),
            preview_url: trimmedPreview,
            external_url: prodExternalUrl.trim(),
          }),
        });
        setProducts((prev) => [...prev, res.product]);
        resetProductForm();
        showToast('success', 'Product published! Buyers get instant access after Paystack payment.');
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not save product.');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleToggleProduct = async (prod: CreatorProduct) => {
    try {
      const res = await apiFetch<{ product: CreatorProduct }>(`/api/products/${prod.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: !prod.is_active }),
      });
      setProducts((prev) => prev.map((p) => (p.id === prod.id ? res.product : p)));
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not update product status.');
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    try {
      await apiFetch(`/api/products/${productId}`, { method: 'DELETE' });
      setProducts((prev) => prev.filter((p) => p.id !== productId));
      if (editingProductId === productId) resetProductForm();
      showToast('success', 'Product removed.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not delete product.');
    }
  };

  const handleMoveProduct = async (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= products.length) return;
    const copy = [...products];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    setProducts(copy);
    try {
      const res = await apiFetch<{ products: CreatorProduct[] }>('/api/products/reorder', {
        method: 'PUT',
        body: JSON.stringify({ orderedIds: copy.map((p) => p.id) }),
      });
      if (res.products) setProducts(res.products);
    } catch {
      showToast('error', 'Failed to save product order.');
      loadProducts({ silent: true });
    }
  };

  const startEditProduct = (prod: CreatorProduct) => {
    setEditingProductId(prod.id);
    setProdTitle(prod.title);
    setProdDesc(prod.description || '');
    setProdPrice(String(Math.round(prod.price_kobo / 100)));
    setProdType(prod.product_type);
    setProdCoverUrl(prod.cover_url || '');
    setProdPreviewUrl(prod.preview_url || '');
    setProdExternalUrl(prod.external_url || '');
  };

  // Unified Earnings combined list
  const unifiedEarningsRows = useMemo(() => {
    if (!tipsData) return [];
    const tipRows = (tipsData.tips || []).map((t) => ({
      id: `tip_${t.id}`,
      kind: 'tip' as const,
      title: `Tip from ${t.from_name}`,
      subtitle: t.message || 'Supporter Tip Jar',
      amount_kobo: t.amount_kobo,
      net_kobo: t.net_kobo,
      created_at: t.created_at,
    }));
    const saleRows = (tipsData.productSales || []).map((s) => ({
      id: `sale_${s.id}`,
      kind: 'store' as const,
      title: s.product_title,
      subtitle: `${PRODUCT_TYPES[s.product_type]?.shortLabel || 'Product'} · ${s.buyer_email_masked}`,
      amount_kobo: s.amount_kobo,
      net_kobo: s.net_kobo,
      created_at: s.created_at,
    }));
    const combined =
      earningsFilter === 'tips'
        ? tipRows
        : earningsFilter === 'store'
          ? saleRows
          : [...tipRows, ...saleRows];
    return combined.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  }, [tipsData, earningsFilter]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-emerald-600" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
        <div className="max-w-sm w-full rounded-3xl bg-white border border-slate-200 p-6 text-center space-y-4">
          <p className="text-sm font-medium text-slate-700">
            {loadError || 'Unable to load your dashboard right now.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setLoadError('');
              loadAccount({ silent: false });
            }}
            className="h-10 px-5 rounded-2xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: TabId; label: string; icon: typeof Link2 }> = [
    { id: 'links', label: 'Manage Links', icon: Link2 },
    { id: 'store', label: 'Store', icon: ShoppingBag },
    { id: 'profile', label: 'Edit Profile', icon: UserCog },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'tips', label: 'Earnings', icon: Wallet },
    { id: 'pro', label: 'Upgrade to Pro', icon: Crown },
  ];

  const activeTabLabel = navItems.find((n) => n.id === activeTab)?.label || 'Dashboard';
  const proDaysLeft =
    user.is_pro && user.pro_expires_at
      ? Math.max(0, Math.ceil((new Date(user.pro_expires_at).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
      : 0;
  const showProExpiredBanner =
    !user.is_pro &&
    Boolean(
      planNotice &&
        (planNotice.hadExpiredPro ||
          planNotice.hiddenProductsCount > 0 ||
          planNotice.hiddenLinksCount > 0 ||
          planNotice.revertedTheme)
    );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 p-5 justify-between">
        <div className="space-y-6">
          <Link to="/" className="block px-1">
            <BrandMark />
          </Link>

          <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3 flex items-center gap-3">
            <Avatar src={user.avatar_url} name={user.name} sizeClass="h-10 w-10" ringClass="ring-1 ring-slate-200" />
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <p className="text-sm font-bold text-slate-900 truncate">{user.name}</p>
                {user.is_pro && <VerifiedBlueTick className="h-3.5 w-3.5" />}
              </div>
              <p className="text-xs font-mono-nums text-slate-500 truncate">@{user.username}</p>
            </div>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full h-11 px-3.5 rounded-2xl text-sm font-semibold flex items-center gap-3 transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-gradient-to-r from-emerald-600 to-purple-700 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 pt-4 border-t border-slate-200">
          <div className="px-3 py-2 text-xs text-slate-500 space-y-1">
            <div>
              Plan:{' '}
              <span className="font-semibold text-slate-900">
                {user.is_pro
                  ? `Pro (${proDaysLeft}d left)`
                  : isRestricted
                    ? 'Free (restricted)'
                    : `Free (${freeLinkLimit} links max)`}
              </span>
            </div>
            {user.is_pro && (
              <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                <Zap className="h-3 w-3 shrink-0" />
                <span>Pro — Ad Free Support</span>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full h-10 px-3.5 rounded-2xl text-sm font-medium text-slate-600 hover:bg-red-50 hover:text-red-700 flex items-center gap-2.5 transition-colors"
          >
            <LogOut className="h-4 w-4" />
            Log out
          </button>
          <div className="pt-1 flex items-center justify-center gap-2 text-[11px] font-medium text-slate-400">
            <Link to="/contact" className="hover:text-slate-700 transition-colors">
              Contact
            </Link>
            <span aria-hidden="true">·</span>
            <Link to="/terms" className="hover:text-slate-700 transition-colors">
              Terms
            </Link>
            <span aria-hidden="true">·</span>
            <Link to="/privacy" className="hover:text-slate-700 transition-colors">
              Privacy
            </Link>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link to="/" className="lg:hidden">
              <BrandMark size="sm" />
            </Link>
            <span className="hidden lg:inline text-sm text-slate-500 whitespace-nowrap">
              Dashboard <span className="mx-1.5 text-slate-300">/</span>{' '}
              <span className="font-semibold text-slate-900">{activeTabLabel}</span>
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                className="relative h-10 w-10 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700 cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-3xl bg-white border border-slate-200 shadow-2xl z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-display font-bold text-slate-950">Notifications</span>
                      {unreadCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                          {unreadCount} new
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkNotificationsRead}
                          disabled={markingRead}
                          className="text-[11px] font-semibold text-emerald-700 hover:underline disabled:opacity-50 cursor-pointer"
                        >
                          {markingRead ? 'Saving...' : 'Mark all read'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="h-7 w-7 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
                        aria-label="Close notifications"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-slate-500">
                        No notifications yet. Tips, store sales, payouts, and Pro updates will show up here.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`px-4 py-3 text-left ${n.is_read ? 'bg-white' : 'bg-emerald-50/50'}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-bold text-slate-900">{n.title}</p>
                            {!n.is_read && <span className="h-2 w-2 rounded-full bg-emerald-600 shrink-0 mt-1" />}
                          </div>
                          {n.message && <p className="text-xs text-slate-600 mt-0.5 leading-snug">{n.message}</p>}
                          <p className="text-[10px] font-mono-nums text-slate-400 mt-1">
                            {new Date(n.created_at).toLocaleString('en-NG')}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handleCopyProfile}
              className="h-10 px-3.5 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{copiedUrl ? 'Copied' : `tap9ja.com/u/${user.username}`}</span>
              <span className="sm:hidden">{copiedUrl ? 'Copied' : 'Copy'}</span>
            </button>
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="h-10 w-10 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700"
              aria-label="Show QR Code"
            >
              <QrCode className="h-4 w-4" />
            </button>
            <Link
              to={`/u/${user.username}`}
              target="_blank"
              className="h-10 px-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>View Page</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
        </header>

        {/* Mobile Tab Strip */}
        <div className="lg:hidden bg-white border-b border-slate-200 px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`h-9 px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  active ? 'bg-slate-900 text-white' : 'text-slate-600 bg-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={handleLogout}
            className="h-9 px-3 rounded-xl text-xs font-semibold text-red-600 bg-red-50 flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Log out</span>
          </button>
        </div>

        {/* Toast Feedback */}
        {toast && (
          <div className="px-4 sm:px-6 pt-4">
            <div
              className={`max-w-4xl mx-auto rounded-2xl px-4 py-3 text-sm font-medium border ${
                toast.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {toast.text}
            </div>
          </div>
        )}

        {/* Active Tab Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-5xl w-full mx-auto space-y-6">
          {/* Admin Broadcast Announcement Banner */}
          {announcement?.enabled &&
            announcement.message.trim() &&
            dismissedAnnKey !== `${announcement.updatedAt || ''}:${announcement.message}` && (
              <div
                className={`rounded-3xl border px-4 py-3.5 flex items-start justify-between gap-3 ${
                  announcement.tone === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : announcement.tone === 'warning'
                      ? 'bg-amber-50 border-amber-300 text-amber-950'
                      : 'bg-sky-50 border-sky-200 text-sky-950'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <Megaphone className="h-4 w-4 shrink-0 mt-0.5" />
                  <p className="text-xs sm:text-sm font-medium leading-snug">{announcement.message}</p>
                </div>
                <button
                  type="button"
                  onClick={handleDismissAnnouncement}
                  className="h-7 w-7 rounded-lg hover:bg-black/5 flex items-center justify-center shrink-0 cursor-pointer"
                  aria-label="Dismiss announcement"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

          {/* Pro Expired Notice Banner */}
          {showProExpiredBanner && planNotice && (
            <div className="rounded-3xl bg-gradient-to-r from-amber-500/15 via-purple-600/10 to-emerald-500/15 border border-amber-400/50 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-sm font-display font-bold text-slate-950">
                  Pro expired — {planNotice.hiddenProductsCount} products
                  {planNotice.hiddenLinksCount > 0 ? `, ${planNotice.hiddenLinksCount} links` : ''} and themes hidden,
                  renew ₦1,000 to bring them back
                </p>
                <p className="text-xs text-slate-600">
                  Nothing was deleted. Renew your 30-day Pro plan to instantly restore all hidden store products, links,
                  and premium themes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('pro')}
                className="h-10 px-5 rounded-2xl bg-gradient-to-r from-emerald-600 to-purple-700 text-white text-xs font-bold whitespace-nowrap shrink-0"
              >
                Renew Pro ₦1,000
              </button>
            </div>
          )}

          {/* TAB 1: MANAGE LINKS */}
          {activeTab === 'links' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h1 className="text-2xl font-display font-bold text-slate-950">Manage Links</h1>
                  <p className="text-sm text-slate-600">
                    Add, toggle, edit, and drag to reorder links on tap9ja.com/u/{user.username}.
                  </p>
                </div>
                <span className="text-xs font-mono-nums font-semibold text-slate-600">
                  {links.length} / {user.is_pro ? 'Unlimited' : String(freeLinkLimit)} links used
                </span>
              </div>

              {needsEmailVerify && (
                <div className="rounded-3xl bg-amber-50 border border-amber-300 p-5 space-y-4">
                  <div className="flex items-start gap-3">
                    <MailCheck className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-display font-bold text-sm sm:text-base text-slate-950">
                        Verify your email to unlock adding links
                      </p>
                      <p className="text-xs text-slate-700">
                        Enter the 6-digit code sent to <strong>{user.email}</strong>. This helps keep TAP9JA free and
                        fair for real creators.
                      </p>
                    </div>
                  </div>
                  <form onSubmit={handleVerifyEmail} className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={verifyCode}
                      onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="6-digit code"
                      className="h-11 px-4 rounded-2xl border border-amber-300 bg-white text-sm font-mono-nums tracking-widest sm:w-44 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                    />
                    <button
                      type="submit"
                      disabled={verifyingEmail || verifyCode.length !== 6}
                      className="h-11 px-5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {verifyingEmail ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                      <span>Verify Email</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleResendVerification}
                      disabled={resendingCode}
                      className="h-11 px-4 rounded-2xl border border-amber-300 bg-white hover:bg-amber-100/60 text-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {resendingCode ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                      <span>Resend code</span>
                    </button>
                  </form>
                </div>
              )}

              {isRestricted && (
                <div className="rounded-3xl bg-gradient-to-r from-red-950 to-purple-950 text-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <ShieldAlert className="h-5 w-5 text-red-300 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-display font-bold text-base">
                        Free links restricted on this account — Upgrade to Pro ₦1,000/month
                      </p>
                      <p className="text-xs text-slate-300 mt-1">
                        Our multi-account protection limits extra free accounts on the same device or network. Pro is
                        strictly per account — upgrading this account unlocks unlimited links here immediately.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('pro')}
                    className="h-11 px-5 rounded-2xl bg-gradient-to-r from-emerald-500 to-purple-600 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                  >
                    Upgrade this account
                  </button>
                </div>
              )}

              {!isRestricted && freeLinkLimitReached && (
                <div className="rounded-3xl bg-gradient-to-r from-emerald-950 to-purple-950 text-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="font-display font-bold text-base">
                      {freeLinkLimit === 2
                        ? 'Free plan limited to 2 links on this account — Upgrade to Pro ₦1,000/month for unlimited'
                        : 'Free plan limited to 5 links — Upgrade to Pro ₦1,000/month for unlimited'}
                    </p>
                    <p className="text-xs text-slate-300 mt-1">
                      Pro also unlocks all 5 themes, blue verified tick, dual music embeds, and removes the watermark.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('pro')}
                    className="h-11 px-5 rounded-2xl bg-gradient-to-r from-emerald-500 to-purple-600 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                  >
                    Upgrade to Pro
                  </button>
                </div>
              )}

              {/* Add New Link Card */}
              <form
                onSubmit={handleAddLink}
                className="rounded-3xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-display font-bold text-slate-900">Add New Link</h2>
                  {newUrl.trim() && (
                    <span className="inline-flex items-center gap-2 text-xs text-slate-600">
                      Detected: <strong className="capitalize">{detectPlatform(newUrl).replace('_', ' ')}</strong>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <input
                    type="text"
                    required
                    disabled={addLinkBlocked}
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Button title (e.g. Follow on Instagram)"
                    className="sm:col-span-5 h-11 px-4 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:bg-slate-100"
                  />
                  <input
                    type="text"
                    required
                    disabled={addLinkBlocked}
                    value={newUrl}
                    onChange={(e) => setNewUrl(e.target.value)}
                    placeholder="https://instagram.com/yourhandle"
                    className="sm:col-span-5 h-11 px-4 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:bg-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={addingLink || addLinkBlocked}
                    className="sm:col-span-2 h-11 px-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-purple-700 text-white text-sm font-semibold hover:opacity-95 transition-opacity inline-flex items-center justify-center gap-1.5 disabled:opacity-45 whitespace-nowrap"
                  >
                    {addingLink ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                    <span>Add</span>
                  </button>
                </div>
              </form>

              {/* Links List with Drag-and-Drop */}
              <div className="space-y-3">
                {links.length === 0 ? (
                  <div className="rounded-3xl bg-white border border-slate-200 p-10 text-center">
                    <p className="font-display font-semibold text-slate-900">No links yet</p>
                    <p className="text-sm text-slate-500 mt-1">
                      Add your Instagram, WhatsApp, Boomplay, or online store link above.
                    </p>
                  </div>
                ) : (
                  links.map((link, idx) => {
                    const isEditing = editingLinkId === link.id;
                    const hiddenOnFree = !user.is_pro && idx >= 5;
                    return (
                      <div
                        key={link.id}
                        draggable={!isEditing}
                        onDragStart={() => handleDragStart(link.id)}
                        onDragOver={handleDragOver}
                        onDrop={() => handleDrop(link.id)}
                        className={`rounded-3xl bg-white border border-slate-200 p-4 transition-all ${
                          draggedId === link.id ? 'opacity-50' : ''
                        }`}
                      >
                        {isEditing ? (
                          <div className="space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <input
                                type="text"
                                value={editTitle}
                                onChange={(e) => setEditTitle(e.target.value)}
                                className="h-10 px-3.5 rounded-xl border border-slate-200 text-sm"
                              />
                              <input
                                type="text"
                                value={editUrl}
                                onChange={(e) => setEditUrl(e.target.value)}
                                className="h-10 px-3.5 rounded-xl border border-slate-200 text-sm"
                              />
                            </div>
                            <div className="flex items-center gap-2 justify-end">
                              <button
                                type="button"
                                onClick={() => setEditingLinkId(null)}
                                className="h-9 px-3.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSaveLinkEdit(link.id)}
                                className="h-9 px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold"
                              >
                                Save
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center gap-3">
                            <div
                              className="cursor-grab active:cursor-grabbing text-slate-400 hover:text-slate-600 p-1 hidden sm:block"
                              title="Drag to reorder"
                            >
                              <GripVertical className="h-5 w-5" />
                            </div>

                            <PlatformBadgeIcon platform={link.platform} />

                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="text-sm font-bold text-slate-900 truncate">{link.title}</p>
                                {hiddenOnFree && (
                                  <span className="text-[11px] font-semibold text-amber-700 shrink-0">
                                    Hidden on Free (Pro to unlock)
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 truncate">
                                {link.url} · <span className="font-mono-nums">{link.clicks} clicks</span>
                              </p>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => moveLinkBy(idx, -1)}
                                disabled={idx === 0}
                                className="h-9 w-9 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 disabled:opacity-30"
                                aria-label="Move link up"
                              >
                                <ArrowUp className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveLinkBy(idx, 1)}
                                disabled={idx === links.length - 1}
                                className="h-9 w-9 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 disabled:opacity-30"
                                aria-label="Move link down"
                              >
                                <ArrowDown className="h-4 w-4" />
                              </button>

                              {/* Active Toggle */}
                              <button
                                type="button"
                                onClick={() => handleToggleLink(link)}
                                role="switch"
                                aria-checked={link.is_active}
                                aria-label={`Toggle ${link.title}`}
                                className={`w-11 h-6 rounded-full transition-colors p-0.5 ${
                                  link.is_active ? 'bg-emerald-600' : 'bg-slate-300'
                                }`}
                              >
                                <span
                                  className={`block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                                    link.is_active ? 'translate-x-5' : 'translate-x-0'
                                  }`}
                                />
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setEditingLinkId(link.id);
                                  setEditTitle(link.title);
                                  setEditUrl(link.url);
                                }}
                                className="h-9 w-9 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-600"
                                aria-label="Edit link"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteLink(link.id)}
                                className="h-9 w-9 rounded-xl hover:bg-red-50 flex items-center justify-center text-red-600"
                                aria-label="Delete link"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* TAB 1B: DIGITAL STORE */}
          {activeTab === 'store' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h1 className="text-2xl font-display font-bold text-slate-950">TAP9JA Digital Store</h1>
                  <p className="text-sm text-slate-600">
                    Sell videos, beats, ebooks, Canva/Notion templates, or VIP groups via external links — 90% is yours.
                  </p>
                </div>
                <span className="text-xs font-mono-nums font-semibold text-slate-600">
                  {activeProductsCount} / {user.is_pro ? 'Unlimited' : '3'} active products
                </span>
              </div>

              {freeProductLimitReached && !editingProductId && (
                <div className="rounded-3xl bg-gradient-to-r from-emerald-950 to-purple-950 text-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="font-display font-bold text-base">
                      Free plan limited to 3 active products — Upgrade to Pro ₦1,000/month for unlimited
                    </p>
                    <p className="text-xs text-slate-300 mt-1">
                      Unlock unlimited Store products, all 5 luxury storefront themes, zero ads, and blue verified tick.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('pro')}
                    className="h-11 px-5 rounded-2xl bg-gradient-to-r from-emerald-500 to-purple-600 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                  >
                    Upgrade to Pro
                  </button>
                </div>
              )}

              {products.length === 0 && !loadingProducts && (
                <div className="rounded-3xl bg-gradient-to-br from-emerald-950 via-slate-950 to-purple-950 text-white p-7 sm:p-8 border border-emerald-500/25">
                  <div className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400/15 border border-emerald-400/30 px-3 py-1 text-xs font-semibold text-emerald-300 mb-3">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Zero File Upload · Instant Paystack Delivery</span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-display font-extrabold">
                    Turn anything into cash — 90% is yours
                  </h2>
                  <p className="text-sm text-slate-300 mt-2 max-w-2xl">
                    Paste your unlisted YouTube course, Loom tutorial, Google Drive PDF, Spotify/Audiomack link, or private
                    Telegram/WhatsApp invite link. Buyers only unlock the link after Paystack verifies payment.
                  </p>
                </div>
              )}

              {/* Add / Edit Product Form */}
              <form
                onSubmit={handleSaveProduct}
                className="rounded-3xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-display font-bold text-slate-900">
                    {editingProductId ? 'Edit Digital Product' : 'Add New Product'}
                  </h2>
                  {editingProductId && (
                    <button
                      type="button"
                      onClick={resetProductForm}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-900"
                    >
                      Cancel edit
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                  <div className="sm:col-span-6">
                    <label htmlFor="prod-title" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Product Title (max 60 chars)
                    </label>
                    <input
                      id="prod-title"
                      type="text"
                      required
                      maxLength={60}
                      disabled={!editingProductId && freeProductLimitReached}
                      value={prodTitle}
                      onChange={(e) => setProdTitle(e.target.value)}
                      placeholder="e.g. Afrobeats Drum Kit Vol. 1"
                      className="w-full h-11 px-4 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:bg-slate-100"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label htmlFor="prod-type" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Type
                    </label>
                    <select
                      id="prod-type"
                      disabled={!editingProductId && freeProductLimitReached}
                      value={prodType}
                      onChange={(e) => setProdType(e.target.value as ProductType)}
                      className="w-full h-11 px-3 rounded-2xl border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:bg-slate-100"
                    >
                      {(Object.values(PRODUCT_TYPES) as Array<(typeof PRODUCT_TYPES)[ProductType]>).map((pt) => (
                        <option key={pt.id} value={pt.id}>
                          {pt.shortLabel}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-3">
                    <label htmlFor="prod-price" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Price (₦200 – ₦50,000)
                    </label>
                    <input
                      id="prod-price"
                      type="number"
                      required
                      min={200}
                      max={50000}
                      disabled={!editingProductId && freeProductLimitReached}
                      value={prodPrice}
                      onChange={(e) => setProdPrice(e.target.value)}
                      className="w-full h-11 px-4 rounded-2xl border border-slate-200 text-sm font-mono-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:bg-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="prod-desc" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Description (max 300 chars)
                  </label>
                  <textarea
                    id="prod-desc"
                    rows={2}
                    maxLength={300}
                    disabled={!editingProductId && freeProductLimitReached}
                    value={prodDesc}
                    onChange={(e) => setProdDesc(e.target.value)}
                    placeholder="What buyers get immediately after payment..."
                    className="w-full px-4 py-2.5 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 resize-none disabled:bg-slate-100"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="prod-cover" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Cover Image URL (optional, no upload)
                    </label>
                    <input
                      id="prod-cover"
                      type="url"
                      disabled={!editingProductId && freeProductLimitReached}
                      value={prodCoverUrl}
                      onChange={(e) => setProdCoverUrl(e.target.value)}
                      placeholder="https://i.ibb.co/..."
                      className="w-full h-11 px-4 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label htmlFor="prod-link" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Delivery Link (secret until verified payment)
                    </label>
                    <input
                      id="prod-link"
                      type="text"
                      required
                      disabled={!editingProductId && freeProductLimitReached}
                      value={prodExternalUrl}
                      onChange={(e) => setProdExternalUrl(e.target.value)}
                      placeholder={PRODUCT_TYPES[prodType]?.placeholderUrl}
                      className="w-full h-11 px-4 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:bg-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="prod-preview-link" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Preview Link (plays before payment)
                  </label>
                  <input
                    id="prod-preview-link"
                    type="url"
                    disabled={!editingProductId && freeProductLimitReached}
                    value={prodPreviewUrl}
                    onChange={(e) => setProdPreviewUrl(e.target.value)}
                    placeholder="https://youtu.be/... or Spotify, Audiomack, or Boomplay link (optional)"
                    className="w-full h-11 px-4 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:bg-slate-100"
                  />
                  {prodPreviewUrl.trim() ? (
                    (() => {
                      const detected = parsePreviewEmbed(prodPreviewUrl);
                      return detected ? (
                        <p className="mt-1.5 text-xs font-medium text-emerald-700 inline-flex items-center gap-1.5">
                          <PlayCircle className="h-3.5 w-3.5" />
                          <span>
                            {detected.label} preview detected — plays directly on your TAP9JA page before buyers pay.
                          </span>
                        </p>
                      ) : (
                        <p className="mt-1.5 text-xs font-medium text-amber-700">
                          Paste a YouTube, Audiomack, Spotify, or Boomplay link so the preview plays inside TAP9JA.
                        </p>
                      );
                    })()
                  ) : (
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      Optional: Paste a YouTube, Audiomack, Spotify, or Boomplay sample link. Buyers watch or listen right on your store before paying.
                    </p>
                  )}
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingProduct || (!editingProductId && freeProductLimitReached)}
                    className="h-11 px-6 rounded-2xl bg-gradient-to-r from-emerald-600 to-purple-700 text-white text-sm font-semibold hover:opacity-95 transition-opacity inline-flex items-center gap-2 disabled:opacity-45"
                  >
                    {savingProduct ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                    <span>{editingProductId ? 'Update Product' : 'Publish Product'}</span>
                  </button>
                </div>
              </form>

              {/* Seller Products List */}
              <div className="space-y-3">
                {loadingProducts ? (
                  <div className="rounded-3xl bg-white border border-slate-200 p-8 flex justify-center">
                    <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
                  </div>
                ) : products.length === 0 ? null : (
                  products.map((prod, idx) => {
                    const typeMeta = PRODUCT_TYPES[prod.product_type] || PRODUCT_TYPES.file;
                    const activeIndex = products.filter((p, i) => i <= idx && p.is_active).length;
                    const hiddenOnExpiredFree = !user.is_pro && prod.is_active && activeIndex > 3;
                    return (
                      <div
                        key={prod.id}
                        className="rounded-3xl bg-white border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="flex items-start gap-3.5 min-w-0">
                          {prod.cover_url ? (
                            <img
                              src={prod.cover_url}
                              alt={prod.title}
                              className="h-14 w-14 rounded-2xl object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="h-14 w-14 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                              <ShoppingBag className="h-6 w-6" />
                            </div>
                          )}
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold uppercase">
                                {typeMeta.shortLabel}
                              </span>
                              <span className="text-sm font-display font-extrabold font-mono-nums text-emerald-700">
                                {formatNairaFromKobo(prod.price_kobo)}
                              </span>
                              <span className="text-xs font-mono-nums text-slate-500">
                                · {prod.sales_count} {prod.sales_count === 1 ? 'sale' : 'sales'}
                              </span>
                              {hiddenOnExpiredFree && (
                                <span className="text-[11px] font-semibold text-amber-700">
                                  Hidden on Free (Pro to unlock)
                                </span>
                              )}
                              {prod.preview_url && parsePreviewEmbed(prod.preview_url) && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                                  <PlayCircle className="h-3 w-3" />
                                  {parsePreviewEmbed(prod.preview_url)?.label} Preview
                                </span>
                              )}
                            </div>
                            <p className="text-sm font-bold text-slate-950 truncate">{prod.title}</p>
                            <p className="text-xs text-slate-500 truncate">{prod.external_url}</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                          <button
                            type="button"
                            onClick={() => handleMoveProduct(idx, -1)}
                            disabled={idx === 0}
                            className="h-9 w-9 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 disabled:opacity-30 cursor-pointer"
                            aria-label="Move product up"
                          >
                            <ArrowUp className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveProduct(idx, 1)}
                            disabled={idx === products.length - 1}
                            className="h-9 w-9 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 disabled:opacity-30 cursor-pointer"
                            aria-label="Move product down"
                          >
                            <ArrowDown className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleProduct(prod)}
                            role="switch"
                            aria-checked={prod.is_active}
                            aria-label={`Toggle ${prod.title}`}
                            className={`w-11 h-6 rounded-full transition-colors p-0.5 ${
                              prod.is_active ? 'bg-emerald-600' : 'bg-slate-300'
                            }`}
                          >
                            <span
                              className={`block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                                prod.is_active ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditProduct(prod)}
                            className="h-9 w-9 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-600"
                            aria-label="Edit product"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(prod.id)}
                            className="h-9 w-9 rounded-xl hover:bg-red-50 flex items-center justify-center text-red-600"
                            aria-label="Delete product"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* TAB 2: EDIT PROFILE */}
          {activeTab === 'profile' && (
            <>
            <form onSubmit={handleSaveProfile} className="space-y-6">
              <div>
                <h1 className="text-2xl font-display font-bold text-slate-950">Edit Profile & Theme</h1>
                <p className="text-sm text-slate-600">
                  Customize how fans see you on tap9ja.com/u/{user.username} and set your Nigerian payout bank.
                </p>
              </div>

              <div className="rounded-3xl bg-white border border-slate-200 p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center gap-4 pb-5 border-b border-slate-100">
                  <Avatar src={pAvatar} name={pName || user.name} sizeClass="h-20 w-20" ringClass="ring-2 ring-slate-200" />
                  <div className="flex-1">
                    <label htmlFor="profile-avatar" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Profile Picture URL
                    </label>
                    <input
                      id="profile-avatar"
                      type="text"
                      value={pAvatar}
                      onChange={(e) => setPAvatar(e.target.value)}
                      placeholder="https://i.ibb.co/..."
                      className="w-full h-11 px-4 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                    />
                    <p className="text-xs text-slate-500 mt-1.5">
                      Paste Instagram picture link or upload to imgbb.com and paste link here — No file upload
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="profile-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Display Name
                    </label>
                    <input
                      id="profile-name"
                      type="text"
                      required
                      value={pName}
                      onChange={(e) => setPName(e.target.value)}
                      className="w-full h-11 px-4 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                    />
                  </div>
                  <div>
                    <label htmlFor="profile-wa" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      WhatsApp Number (optional quick button)
                    </label>
                    <input
                      id="profile-wa"
                      type="text"
                      value={pWhatsapp}
                      onChange={(e) => setPWhatsapp(e.target.value)}
                      placeholder="+2348012345678"
                      className="w-full h-11 px-4 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="profile-bio" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Bio (max 300 characters)
                  </label>
                  <textarea
                    id="profile-bio"
                    rows={3}
                    maxLength={300}
                    value={pBio}
                    onChange={(e) => setPBio(e.target.value)}
                    placeholder="Tell fans what you do..."
                    className="w-full px-4 py-3 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 resize-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="profile-yt" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      YouTube Music / Video URL (embed)
                    </label>
                    <input
                      id="profile-yt"
                      type="text"
                      value={pYoutube}
                      onChange={(e) => setPYoutube(e.target.value)}
                      placeholder="https://youtube.com/watch?v=..."
                      className="w-full h-11 px-4 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                    />
                  </div>
                  <div>
                    <label htmlFor="profile-sp" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Spotify Track / Playlist URL (embed)
                    </label>
                    <input
                      id="profile-sp"
                      type="text"
                      value={pSpotify}
                      onChange={(e) => setPSpotify(e.target.value)}
                      placeholder="https://open.spotify.com/track/..."
                      className="w-full h-11 px-4 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                    />
                  </div>
                </div>
              </div>

              {/* 2 Free + 5 Premium Themes Selector */}
              <div className="rounded-3xl bg-white border border-slate-200 p-6 space-y-5">
                <div>
                  <h2 className="text-base font-display font-bold text-slate-900">Bio Page & Storefront Theme</h2>
                  <p className="text-xs text-slate-500">
                    Free users get 2 basic themes. Active Pro unlocks all 5 high-converting luxury themes.
                  </p>
                </div>

                <div className="space-y-4">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                      Free Basic Themes (2)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {FREE_THEME_IDS.map((tid) => {
                        const t = THEMES[tid];
                        const selected = pTheme === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              setLockedThemeUpsell(false);
                              setPTheme(t.id);
                            }}
                            className={`rounded-2xl p-3.5 text-left border transition-all flex items-center gap-3.5 ${
                              selected
                                ? 'border-emerald-600 ring-2 ring-emerald-500/25 bg-emerald-50/40'
                                : 'border-slate-200 hover:border-slate-300 bg-white'
                            }`}
                          >
                            <div
                              className={`h-14 w-20 shrink-0 rounded-xl bg-gradient-to-br ${t.previewGradient} border border-slate-300`}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <p className="text-xs font-bold text-slate-900">{t.name}</p>
                                <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-bold">
                                  FREE
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 mt-0.5">{t.description}</p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-purple-700 mb-2">
                      Premium Luxury Themes (5 — Pro Only)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                      {PRO_THEME_IDS.map((tid) => {
                        const t = THEMES[tid];
                        const locked = !user.is_pro;
                        const selected = pTheme === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              if (locked) {
                                setLockedThemeUpsell(true);
                                showToast(
                                  'error',
                                  'This premium theme makes you sell 3 times more — Upgrade to Pro ₦1,000 for 30 days to unlock all 5 beautiful themes.'
                                );
                                return;
                              }
                              setLockedThemeUpsell(false);
                              setPTheme(t.id);
                            }}
                            className={`relative rounded-2xl p-3 text-left border transition-all ${
                              selected
                                ? 'border-emerald-600 ring-2 ring-emerald-500/25 bg-emerald-50/40'
                                : 'border-slate-200 hover:border-purple-300 bg-white'
                            } ${locked ? 'opacity-85' : ''}`}
                          >
                            <div
                              className={`h-16 rounded-xl bg-gradient-to-br ${t.previewGradient} border border-black/10 mb-2.5 flex items-start justify-between p-1.5`}
                            >
                              <span className="px-1.5 py-0.5 rounded bg-black/55 text-amber-200 text-[9px] font-bold">
                                PREMIUM
                              </span>
                              {locked && (
                                <span className="h-6 w-6 rounded-lg bg-black/65 text-amber-300 flex items-center justify-center gap-0.5">
                                  <Lock className="h-3 w-3" />
                                </span>
                              )}
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <p className="text-xs font-bold text-slate-900 truncate">{t.name}</p>
                              <Crown className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                            </div>
                            <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">{t.description}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {lockedThemeUpsell && !user.is_pro && (
                    <div className="rounded-2xl bg-gradient-to-r from-emerald-950 to-purple-950 text-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <p className="text-xs font-semibold">
                        This premium theme makes you sell 3 times more — Upgrade to Pro ₦1,000 for 30 days to unlock all
                        5 beautiful themes.
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('pro')}
                        className="h-9 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-purple-600 text-white text-xs font-bold whitespace-nowrap shrink-0"
                      >
                        Upgrade to Pro
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Nigerian Bank Details for Tip Payouts */}
              <div className="rounded-3xl bg-white border border-slate-200 p-6 space-y-4">
                <div>
                  <h2 className="text-base font-display font-bold text-slate-900">Nigerian Bank Details (for Tips Payout)</h2>
                  <p className="text-xs text-slate-500">
                    Admin transfers your Friday tip payouts to this bank account.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="bank-select" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Bank Name
                    </label>
                    <select
                      id="bank-select"
                      value={pBankCode}
                      onChange={(e) => setPBankCode(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-2xl border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                    >
                      <option value="">Select Nigerian bank</option>
                      {NIGERIAN_BANKS.map((b) => (
                        <option key={b.code} value={b.code}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="account-num" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Account Number (10 digits)
                    </label>
                    <input
                      id="account-num"
                      type="text"
                      maxLength={10}
                      value={pAccountNumber}
                      onChange={(e) => setPAccountNumber(e.target.value.replace(/\D/g, ''))}
                      placeholder="0123456789"
                      className="w-full h-11 px-4 rounded-2xl border border-slate-200 text-sm font-mono-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                    />
                  </div>
                  <div>
                    <label htmlFor="account-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Account Name
                    </label>
                    <input
                      id="account-name"
                      type="text"
                      value={pAccountName}
                      onChange={(e) => setPAccountName(e.target.value)}
                      placeholder="Full account name"
                      className="w-full h-11 px-4 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                    />
                  </div>
                </div>
              </div>

              {/* Tip Jar Preferences */}
              <div className="rounded-3xl bg-white border border-slate-200 p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-display font-bold text-slate-900">Tip Jar Settings</h2>
                    <p className="text-xs text-slate-500">
                      Choose whether fans see the Support Me button on your bio page and set your minimum tip amount.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={pTipsEnabled}
                    onClick={() => setPTipsEnabled((prev) => !prev)}
                    className={`h-10 px-4 rounded-2xl text-xs font-bold transition-colors shrink-0 cursor-pointer ${
                      pTipsEnabled
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                    }`}
                  >
                    {pTipsEnabled ? 'Tip Jar: ON' : 'Tip Jar: OFF'}
                  </button>
                </div>

                <div className="max-w-xs">
                  <label htmlFor="min-tip-ngn" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Minimum Tip Amount (₦)
                  </label>
                  <input
                    id="min-tip-ngn"
                    type="number"
                    min={100}
                    max={1000000}
                    step={50}
                    value={pMinTipNgn}
                    onChange={(e) => setPMinTipNgn(e.target.value)}
                    disabled={!pTipsEnabled}
                    className="w-full h-11 px-4 rounded-2xl border border-slate-200 text-sm font-mono-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:bg-slate-100"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">Default is ₦100. Supporters cannot tip below this amount.</p>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="h-12 px-8 rounded-2xl bg-gradient-to-r from-emerald-600 to-purple-700 text-white text-sm font-semibold hover:opacity-95 transition-opacity inline-flex items-center gap-2 disabled:opacity-60"
                >
                  {savingProfile && <Loader2 className="h-4 w-4 animate-spin" />}
                  Save Changes
                </button>
              </div>
            </form>

            {/* Account Security (Separate form from Profile Save) */}
            <div className="space-y-6 pt-4 border-t border-slate-200">
              <form
                onSubmit={handleChangePassword}
                className="rounded-3xl bg-white border border-slate-200 p-6 space-y-4"
              >
                <div className="flex items-center gap-2.5">
                  <KeyRound className="h-5 w-5 text-emerald-700" />
                  <div>
                    <h2 className="text-base font-display font-bold text-slate-900">Change Password</h2>
                    <p className="text-xs text-slate-500">Verify your current password before setting a new one.</p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="sec-cur-pw" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Current Password
                    </label>
                    <PasswordInput
                      id="sec-cur-pw"
                      required
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Current password"
                    />
                  </div>
                  <div>
                    <label htmlFor="sec-new-pw" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      New Password (8+ chars)
                    </label>
                    <PasswordInput
                      id="sec-new-pw"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="New password"
                    />
                  </div>
                  <div>
                    <label htmlFor="sec-confirm-pw" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Confirm New Password
                    </label>
                    <PasswordInput
                      id="sec-confirm-pw"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repeat new password"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={changingPassword}
                    className="h-10 px-6 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-55 cursor-pointer"
                  >
                    {changingPassword && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Update Password
                  </button>
                </div>
              </form>

              <div className="rounded-3xl bg-red-50/70 border border-red-200 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-display font-bold text-red-900">Danger Zone — Delete My Account</h2>
                  <p className="text-xs text-red-800 mt-0.5">
                    Permanently deletes your TAP9JA bio page, links, products, and notifications. This cannot be undone.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDeletePassword('');
                    setDeleteError('');
                    setDeleteModalOpen(true);
                  }}
                  className="h-10 px-5 rounded-2xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete My Account
                </button>
              </div>
            </div>
            </>
          )}

          {/* TAB 3: ANALYTICS */}
          {activeTab === 'analytics' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-display font-bold text-slate-950">Analytics</h1>
                <p className="text-sm text-slate-600">Real-time page views, link clicks, and tip performance.</p>
              </div>

              {/* 4 KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-3xl bg-white border border-slate-200 p-5">
                  <p className="text-xs font-medium text-slate-500">Total Views</p>
                  <p className="text-2xl font-display font-bold font-mono-nums text-slate-950 mt-1">
                    {(analytics?.summary.totalViews ?? user.total_views).toLocaleString('en-NG')}
                  </p>
                </div>
                <div className="rounded-3xl bg-white border border-slate-200 p-5">
                  <p className="text-xs font-medium text-slate-500">Total Link Clicks</p>
                  <p className="text-2xl font-display font-bold font-mono-nums text-slate-950 mt-1">
                    {(analytics?.summary.totalClicks ?? 0).toLocaleString('en-NG')}
                  </p>
                </div>
                <div className="rounded-3xl bg-white border border-slate-200 p-5">
                  <p className="text-xs font-medium text-slate-500">Total Tips Amount</p>
                  <p className="text-2xl font-display font-bold font-mono-nums text-emerald-700 mt-1">
                    {formatNairaFromKobo(analytics?.summary.totalTipsGrossKobo ?? 0)}
                  </p>
                </div>
                <div className="rounded-3xl bg-white border border-slate-200 p-5">
                  <p className="text-xs font-medium text-slate-500">Pending Balance</p>
                  <p className="text-2xl font-display font-bold font-mono-nums text-purple-700 mt-1">
                    {formatNairaFromKobo(analytics?.summary.pendingBalanceKobo ?? user.pending_balance_kobo)}
                  </p>
                </div>
              </div>

              {/* Charts */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-3xl bg-white border border-slate-200 p-6">
                  <h2 className="text-base font-display font-bold text-slate-900 mb-4">Views (Last 7 Days)</h2>
                  <ViewsLineChart data={analytics?.viewsLast7Days ?? []} />
                </div>
                <div className="rounded-3xl bg-white border border-slate-200 p-6">
                  <h2 className="text-base font-display font-bold text-slate-900 mb-4">Clicks per Link</h2>
                  <ClicksBarChart data={analytics?.clicksPerLink ?? []} />
                </div>
              </div>

              {/* Recent Clicks Table */}
              <div className="rounded-3xl bg-white border border-slate-200 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200">
                  <h2 className="text-base font-display font-bold text-slate-900">Recent Link Clicks</h2>
                </div>
                {!analytics || analytics.recentClicks.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">No link clicks recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500">
                        <tr>
                          <th className="px-6 py-3 font-semibold">Link</th>
                          <th className="px-6 py-3 font-semibold">Platform</th>
                          <th className="px-6 py-3 font-semibold text-right">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {analytics.recentClicks.map((c) => (
                          <tr key={c.id} className="hover:bg-slate-50/70">
                            <td className="px-6 py-3 font-medium text-slate-900">{c.link_title}</td>
                            <td className="px-6 py-3 text-slate-600 capitalize">{c.platform.replace('_', ' ')}</td>
                            <td className="px-6 py-3 text-right text-xs font-mono-nums text-slate-500">
                              {new Date(c.clicked_at).toLocaleString('en-NG')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: UNIFIED EARNINGS (TIPS + STORE SALES) */}
          {activeTab === 'tips' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-display font-bold text-slate-950">Earnings</h1>
                <p className="text-sm text-slate-600">
                  90% of every verified Paystack tip and Digital Store sale goes straight to your Pending Balance.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="rounded-3xl bg-gradient-to-br from-emerald-950 to-slate-950 text-white p-6 flex flex-col justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold text-emerald-300">Pending Balance (Available)</p>
                    <p className="text-4xl font-display font-extrabold font-mono-nums mt-2">
                      {formatNairaFromKobo(tipsData?.pendingBalanceKobo ?? user.pending_balance_kobo)}
                    </p>
                    <p className="text-xs text-slate-300 mt-2">Payouts done every Friday by admin</p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/10">
                    <span className="text-xs text-slate-300">
                      {tipsData?.payoutRequestedAt
                        ? `Requested: ${new Date(tipsData.payoutRequestedAt).toLocaleDateString('en-NG')}`
                        : user.account_number
                          ? `${user.bank_name} · ${user.account_number}`
                          : 'Add bank details in Edit Profile'}
                    </span>
                    <button
                      type="button"
                      disabled={requestingPayout || (tipsData?.pendingBalanceKobo ?? user.pending_balance_kobo) <= 0}
                      onClick={handleRequestPayout}
                      className="h-10 px-4 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition-colors disabled:opacity-45 whitespace-nowrap"
                    >
                      {requestingPayout ? 'Requesting...' : 'Request Payout'}
                    </button>
                  </div>
                </div>

                <div className="rounded-3xl bg-white border border-slate-200 p-6 flex flex-col justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold text-slate-500">Total Lifetime Earnings (Net 90%)</p>
                    <p className="text-4xl font-display font-extrabold font-mono-nums text-slate-950 mt-2">
                      {formatNairaFromKobo(tipsData?.totalEarningsKobo ?? user.total_earnings_kobo)}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-3 pt-4 border-t border-slate-100">
                    <div className="rounded-2xl bg-slate-50 border border-slate-200/70 p-3">
                      <p className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                        <HeartHandshake className="h-3.5 w-3.5 text-purple-600" />
                        Tip Earnings
                      </p>
                      <p className="text-base font-display font-bold font-mono-nums text-slate-900 mt-1">
                        {formatNairaFromKobo(tipsData?.tipEarningsKobo ?? 0)}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/70 p-3">
                      <p className="text-[11px] font-semibold text-emerald-800 flex items-center gap-1">
                        <ShoppingBag className="h-3.5 w-3.5 text-emerald-600" />
                        Store Earnings
                      </p>
                      <p className="text-base font-display font-bold font-mono-nums text-emerald-800 mt-1">
                        {formatNairaFromKobo(tipsData?.storeEarningsKobo ?? 0)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Unified Transactions Table with Filters */}
              <div className="rounded-3xl bg-white border border-slate-200 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h2 className="text-base font-display font-bold text-slate-900">Recent Transactions</h2>
                  <div className="inline-flex rounded-2xl bg-slate-100 p-1">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'tips', label: 'Tips' },
                        { id: 'store', label: 'Store Sales' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setEarningsFilter(f.id)}
                        className={`h-8 px-3.5 rounded-xl text-xs font-semibold transition-colors ${
                          earningsFilter === f.id
                            ? 'bg-white text-slate-950 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
                {unifiedEarningsRows.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">
                    No {earningsFilter === 'store' ? 'store sales' : earningsFilter === 'tips' ? 'tips' : 'earnings'}{' '}
                    recorded yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500">
                        <tr>
                          <th className="px-6 py-3 font-semibold">Source</th>
                          <th className="px-6 py-3 font-semibold">Details</th>
                          <th className="px-6 py-3 font-semibold text-right">Amount</th>
                          <th className="px-6 py-3 font-semibold text-right">Your Net (90%)</th>
                          <th className="px-6 py-3 font-semibold text-right">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {unifiedEarningsRows.map((row) => (
                          <tr key={row.id} className="hover:bg-slate-50/70">
                            <td className="px-6 py-3">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                                    row.kind === 'store'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-purple-100 text-purple-800'
                                  }`}
                                >
                                  {row.kind === 'store' ? 'Store' : 'Tip'}
                                </span>
                                <span className="font-semibold text-slate-900">{row.title}</span>
                              </div>
                            </td>
                            <td className="px-6 py-3 text-slate-600 max-w-xs truncate">{row.subtitle}</td>
                            <td className="px-6 py-3 text-right font-mono-nums text-slate-700">
                              {formatNairaFromKobo(row.amount_kobo)}
                            </td>
                            <td className="px-6 py-3 text-right font-mono-nums font-semibold text-emerald-700">
                              {formatNairaFromKobo(row.net_kobo)}
                            </td>
                            <td className="px-6 py-3 text-right text-xs font-mono-nums text-slate-500">
                              {new Date(row.created_at).toLocaleDateString('en-NG')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Paid Payout History Table */}
              <div className="rounded-3xl bg-white border border-slate-200 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-display font-bold text-slate-900">
                      Paid Payout History ({tipsData?.payouts?.length ?? 0})
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Completed bank transfers processed by TAP9JA admin.
                    </p>
                  </div>
                </div>
                {!tipsData?.payouts || tipsData.payouts.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">
                    No completed payouts yet. Once admin transfers your balance on Friday, it will appear here.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500">
                        <tr>
                          <th className="px-6 py-3 font-semibold">Bank</th>
                          <th className="px-6 py-3 font-semibold">Account Number</th>
                          <th className="px-6 py-3 font-semibold">Account Name</th>
                          <th className="px-6 py-3 font-semibold text-right">Amount Paid</th>
                          <th className="px-6 py-3 font-semibold text-right">Paid Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {tipsData.payouts.map((p) => (
                          <tr key={p.id} className="hover:bg-slate-50/70">
                            <td className="px-6 py-3 font-semibold text-slate-900">{p.bank_name || '—'}</td>
                            <td className="px-6 py-3 font-mono-nums text-slate-700">{p.account_number || '—'}</td>
                            <td className="px-6 py-3 text-slate-700">{p.account_name || '—'}</td>
                            <td className="px-6 py-3 text-right font-mono-nums font-bold text-emerald-700">
                              {formatNairaFromKobo(p.amount_kobo)}
                            </td>
                            <td className="px-6 py-3 text-right text-xs font-mono-nums text-slate-500">
                              {new Date(p.paid_at).toLocaleDateString('en-NG')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 5: UPGRADE TO PRO */}
          {activeTab === 'pro' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-display font-bold text-slate-950">TAP9JA Pro Membership</h1>
                <p className="text-sm text-slate-600">
                  Monthly subscription (₦{(config?.proPriceNgn ?? 1000).toLocaleString('en-NG')} / 30 days) — renew
                  anytime to keep all Pro perks active.
                </p>
              </div>

              <div className="rounded-3xl bg-gradient-to-br from-emerald-950 via-slate-950 to-purple-950 text-white p-7 sm:p-9 border border-emerald-400/20 shadow-xl">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-300">
                      <Crown className="h-4 w-4" />
                      <span>
                        {user.is_pro
                          ? `Pro Active · Expires ${new Date(user.pro_expires_at || '').toLocaleDateString('en-NG')} (${proDaysLeft} days left)`
                          : 'Currently on Free Plan'}
                      </span>
                    </div>
                    <h2 className="text-3xl font-display font-extrabold">
                      ₦{(config?.proPriceNgn ?? 1000).toLocaleString('en-NG')}{' '}
                      <span className="text-base font-normal text-slate-300">/ 30 days</span>
                    </h2>
                    <p className="text-sm text-slate-300 max-w-lg">
                      {user.is_pro
                        ? 'You can extend your Pro subscription by another 30 days anytime.'
                        : 'Unlock unlimited links, unlimited Digital Store products, all 5 luxury themes, zero ads, verified blue tick, and remove the TAP9JA watermark.'}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={upgradingPro}
                    onClick={handleUpgradePro}
                    className="h-12 px-7 rounded-2xl bg-gradient-to-r from-emerald-500 to-purple-600 text-white text-sm font-bold hover:opacity-95 transition-opacity inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 shadow-lg disabled:opacity-60"
                  >
                    {upgradingPro ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Processing...
                      </>
                    ) : (
                      <>
                        <Crown className="h-4 w-4" />
                        {user.is_pro
                          ? `Extend Pro (+30 days · ₦${(config?.proPriceNgn ?? 1000).toLocaleString('en-NG')})`
                          : `Pay ₦${(config?.proPriceNgn ?? 1000).toLocaleString('en-NG')} to Go Pro`}
                      </>
                    )}
                  </button>
                </div>

                <div className="mt-8 pt-6 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
                  {[
                    'Unlimited links on your bio page',
                    'Unlimited Digital Store products',
                    'All 5 luxury themes (Selar, Gumroad, Shopify, IG, Stripe)',
                    'Zero ads on your dashboard & bio links',
                    'Verified blue tick & Pro Trusted Store badge',
                    'Hide TAP9JA.com footer watermark + dual music embeds',
                  ].map((perk) => (
                    <div key={perk} className="flex items-center gap-2.5 text-slate-100">
                      <Check className="h-4 w-4 text-emerald-400 shrink-0" />
                      <span>{perk}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Pro Payment History Table */}
              <div className="rounded-3xl bg-white border border-slate-200 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200">
                  <h2 className="text-base font-display font-bold text-slate-900">
                    Pro Payment History ({proHistory.length})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Your past TAP9JA Pro subscription payments and expiry dates.
                  </p>
                </div>
                {loadingProHistory ? (
                  <div className="p-8 flex justify-center">
                    <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                  </div>
                ) : proHistory.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">No Pro subscription payments recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500">
                        <tr>
                          <th className="px-6 py-3 font-semibold">Amount</th>
                          <th className="px-6 py-3 font-semibold">Paystack Reference</th>
                          <th className="px-6 py-3 font-semibold text-right">Paid Date</th>
                          <th className="px-6 py-3 font-semibold text-right">Expires At</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {proHistory.map((p) => (
                          <tr key={p.id} className="hover:bg-slate-50/70">
                            <td className="px-6 py-3 font-mono-nums font-bold text-purple-700">
                              {formatNairaFromKobo(p.amount_kobo)}
                            </td>
                            <td className="px-6 py-3 font-mono-nums text-xs text-slate-600">
                              {p.paystack_reference}
                            </td>
                            <td className="px-6 py-3 text-right font-mono-nums text-xs text-slate-500">
                              {new Date(p.created_at).toLocaleDateString('en-NG')}
                            </td>
                            <td className="px-6 py-3 text-right font-mono-nums text-xs text-slate-800">
                              {new Date(p.expires_at).toLocaleDateString('en-NG')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      <QrModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        username={user.username}
        displayName={user.name}
      />

      {!user.is_pro && adConfig?.adsEnabled && (
        <FreePlanAdModal
          open={dashAdOpen}
          mode="dashboard"
          creatorUsername={user.username}
          adCode={adConfig.adCode}
          onAutoClose={() => setDashAdOpen(false)}
          onUpgradeClick={() => {
            setDashAdOpen(false);
            setActiveTab('pro');
          }}
        />
      )}

      {deleteModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-title"
        >
          <form
            onSubmit={handleDeleteOwnAccount}
            className="w-full max-w-md rounded-3xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="delete-account-title" className="text-lg font-display font-bold text-red-900">
                  Delete Your Account?
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Enter your current password to permanently delete <strong>@{user.username}</strong>, all your links,
                  products, and notifications. Payment records are kept for accounting.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeleteModalOpen(false)}
                className="h-8 w-8 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
                aria-label="Close delete account dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label htmlFor="delete-acct-pw" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Current Password
              </label>
              <PasswordInput
                id="delete-acct-pw"
                required
                autoComplete="current-password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                placeholder="Confirm your password"
              />
            </div>
            {deleteError && (
              <div className="rounded-2xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
                {deleteError}
              </div>
            )}
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setDeleteModalOpen(false)}
                disabled={deletingAccount}
                className="h-10 px-4 rounded-2xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={deletingAccount || !deletePassword}
                className="h-10 px-5 rounded-2xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-2 disabled:opacity-55 cursor-pointer"
              >
                {deletingAccount && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Permanently Delete
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
