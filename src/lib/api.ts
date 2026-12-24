import type { PlatformId, ProductType, ThemeId } from '../shared/platforms';

export interface PublicConfig {
  paystackPublicKey: string;
  paystackConfigured: boolean;
  paystackMode?: 'live' | 'test' | 'unknown';
  paystackKeyMismatch?: boolean;
  proPriceNgn: number;
  proPriceKobo: number;
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
  registrationsEnabled?: boolean;
  supportEmail?: string;
  payoutScheduleText?: string;
}

export interface AdminSiteSettings {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  registrationsEnabled: boolean;
  supportEmail: string;
  payoutScheduleText: string;
  updatedAt: string | null;
}

export interface UserProfile {
  id: string;
  username: string;
  email: string;
  name: string;
  bio: string;
  avatar_url: string;
  youtube_url: string;
  spotify_url: string;
  whatsapp_number: string;
  theme: ThemeId;
  bank_code: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  is_pro: boolean;
  pro_expires_at: string | null;
  pending_balance_kobo: number;
  total_earnings_kobo: number;
  total_views: number;
  is_blocked: boolean;
  payout_requested_at: string | null;
  created_at: string;
  email_verified?: boolean;
  abuse_score?: number;
  account_status?: 'normal' | 'suspect' | 'restricted';
  free_link_limit?: number | null;
  tips_enabled?: boolean;
  min_tip_ngn?: number;
}

export interface CreatorLink {
  id: string;
  user_id: string;
  title: string;
  url: string;
  platform: PlatformId;
  is_active: boolean;
  position: number;
  clicks: number;
  created_at: string;
}

export interface PlanNotice {
  hadExpiredPro: boolean;
  hiddenLinksCount: number;
  hiddenProductsCount: number;
  revertedTheme: boolean;
}

export interface CreatorProduct {
  id: string;
  user_id: string;
  username: string;
  title: string;
  description: string;
  price_kobo: number;
  product_type: ProductType;
  cover_url: string;
  preview_url?: string;
  external_url: string;
  is_active: boolean;
  position?: number;
  sales_count: number;
  created_at: string;
  updated_at: string;
}

export interface PublicProduct {
  id: string;
  title: string;
  description: string;
  price_kobo: number;
  product_type: ProductType;
  cover_url: string;
  preview_url?: string;
  sales_count: number;
  has_delivery_link?: boolean;
}

export interface PublicPromoProduct {
  id: string;
  title: string;
  target_url: string;
  media_type: 'image' | 'video';
  media_url: string;
}

export interface PublicPromoConfig {
  enabled: boolean;
  cooldownSeconds: number;
  products: PublicPromoProduct[];
}

export interface AdminPromoProductRecord {
  id: string;
  title: string;
  target_url: string;
  media_type: 'image' | 'video';
  media_url: string;
  is_active: boolean;
  position: number;
  impressions: number;
  clicks: number;
  ctr: number;
  today_impressions: number;
  today_clicks: number;
  week_impressions: number;
  week_clicks: number;
  month_impressions: number;
  month_clicks: number;
  created_at: string;
  updated_at: string;
}

export interface AdminPromoOverview {
  enabled: boolean;
  cooldownSeconds: number;
  maxProducts: number;
  updatedAt: string | null;
  summary: {
    totalProducts: number;
    activeProducts: number;
    totalImpressions: number;
    totalClicks: number;
    overallCtr: number;
    today: { impressions: number; clicks: number };
    week: { impressions: number; clicks: number };
    month: { impressions: number; clicks: number };
  };
  dailySeries: Array<{
    date: string;
    label: string;
    impressions: number;
    clicks: number;
  }>;
  products: AdminPromoProductRecord[];
}

export interface AdminErrorLog {
  id: string;
  source: 'frontend' | 'api' | 'payment' | 'webhook' | 'email';
  severity: 'error' | 'warning';
  message: string;
  path: string;
  context_json: string;
  status: 'open' | 'resolved';
  created_at: string;
  resolved_at: string | null;
}

export interface AdminHealthPayload {
  paystackMode: 'live' | 'test' | 'unknown' | 'unconfigured';
  openErrorsCount: number;
  checks: {
    dbOk: boolean;
    paystackPublicKeyConfigured: boolean;
    paystackSecretKeyConfigured: boolean;
    paystackKeyModeMatch: boolean;
    resendApiKeyConfigured: boolean;
    jwtSecretConfigured: boolean;
    adminEmailConfigured: boolean;
    adminPasswordConfigured: boolean;
  };
}

export interface AdminUserAbuseEvent {
  id: string;
  event_type: string;
  score_delta: number;
  score_after: number;
  reason: string;
  created_at: string;
}

export interface AdminUserAbuseDetails {
  user: UserProfile & { abuse_reasons: string[] };
  abuse_score: number;
  account_status: 'normal' | 'suspect' | 'restricted';
  email_verified: boolean;
  abuse_reasons: string[];
  abuse_events: AdminUserAbuseEvent[];
}

export interface AdminAuditLog {
  id: string;
  action: string;
  target_type: string;
  target_id: string;
  target_label: string;
  details_json: string;
  created_at: string;
}

export interface AdminUserDetails {
  user: UserProfile & { abuse_reasons: string[] };
  links: Array<{
    id: string;
    title: string;
    url: string;
    platform: PlatformId;
    is_active: boolean;
    position: number;
    clicks: number;
    created_at: string;
  }>;
  // NEVER contains external_url (delivery link stays strictly private)
  products: Array<{
    id: string;
    title: string;
    description: string;
    price_kobo: number;
    product_type: ProductType;
    cover_url: string;
    preview_url: string;
    is_active: boolean;
    sales_count: number;
    created_at: string;
    updated_at: string;
  }>;
  stats: {
    tipsCount: number;
    tipEarningsKobo: number;
    salesCount: number;
    storeEarningsKobo: number;
  };
  payouts: Array<{
    id: string;
    bank_code: string;
    bank_name: string;
    account_number: string;
    account_name: string;
    amount_kobo: number;
    paid_at: string;
  }>;
  antiAbuse: {
    email_verified: boolean;
    abuse_score: number;
    account_status: 'normal' | 'suspect' | 'restricted';
    abuse_reasons: string[];
    eventsCount: number;
  };
}

export interface ProductSaleRecord {
  id: string;
  product_id: string;
  product_title: string;
  product_type: ProductType;
  buyer_email_masked: string;
  amount_kobo: number;
  commission_kobo: number;
  net_kobo: number;
  paystack_reference: string;
  created_at: string;
}

export interface PublicBioResponse {
  profile: {
    username: string;
    name: string;
    bio: string;
    avatar_url: string;
    youtube_url: string;
    spotify_url: string;
    whatsapp_number: string;
    theme: ThemeId;
    total_views: number;
    is_pro: boolean;
    pro_expires_at?: string | null;
    verified_tick: boolean;
    show_watermark: boolean;
    tips_enabled?: boolean;
    min_tip_ngn?: number;
  };
  links: Array<{
    id: string;
    title: string;
    url: string;
    platform: PlatformId;
    position: number;
    clicks: number;
  }>;
  products?: PublicProduct[];
}

export interface NotificationItem {
  id: string;
  kind: 'tip' | 'sale' | 'payout' | 'pro' | 'info';
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export interface ProPaymentHistoryItem {
  id: string;
  amount_kobo: number;
  paystack_reference: string;
  expires_at: string;
  created_at: string;
}

export interface SiteAnnouncement {
  enabled: boolean;
  message: string;
  tone: 'info' | 'success' | 'warning';
  updatedAt: string | null;
}

export type SupportTicketType = 'support' | 'report_profile' | 'payout_help';

export interface SupportTicket {
  id: string;
  ticket_type: SupportTicketType;
  name: string;
  email: string;
  target_username: string;
  subject: string;
  message: string;
  status: 'open' | 'resolved';
  admin_note: string;
  created_at: string;
  resolved_at: string | null;
}

const USER_TOKEN_KEY = 'tap9ja_token';
const ADMIN_TOKEN_KEY = 'tap9ja_admin_token';

export function getUserToken(): string | null {
  return localStorage.getItem(USER_TOKEN_KEY);
}

export function setUserToken(token: string | null): void {
  if (token) localStorage.setItem(USER_TOKEN_KEY, token);
  else localStorage.removeItem(USER_TOKEN_KEY);
}

export function getAdminToken(): string | null {
  return localStorage.getItem(ADMIN_TOKEN_KEY);
}

export function setAdminToken(token: string | null): void {
  if (token) localStorage.setItem(ADMIN_TOKEN_KEY, token);
  else localStorage.removeItem(ADMIN_TOKEN_KEY);
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { authMode?: 'user' | 'admin' | 'none' } = {}
): Promise<T> {
  const { authMode = 'user', headers, ...rest } = options;
  const reqHeaders = new Headers(headers);
  if (!reqHeaders.has('Content-Type') && rest.body) {
    reqHeaders.set('Content-Type', 'application/json');
  }
  if (authMode === 'user') {
    const t = getUserToken();
    if (t) reqHeaders.set('Authorization', `Bearer ${t}`);
  } else if (authMode === 'admin') {
    const t = getAdminToken();
    if (t) reqHeaders.set('Authorization', `Bearer ${t}`);
  }

  const res = await fetch(path, { cache: 'no-store', ...rest, headers: reqHeaders });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

declare global {
  interface Window {
    PaystackPop?: {
      setup: (options: {
        key: string;
        email: string;
        amount: number;
        currency?: string;
        ref?: string;
        metadata?: Record<string, unknown>;
        callback: (response: { reference: string }) => void;
        onClose: () => void;
      }) => { openIframe: () => void };
    };
  }
}

export function openPaystackPopup(params: {
  publicKey: string;
  email: string;
  amountKobo: number;
  referencePrefix?: string;
  metadata?: Record<string, unknown>;
  onSuccess: (reference: string) => void;
  onCancel?: (reference: string) => void;
  onError: (msg: string) => void;
}) {
  if (!params.publicKey) {
    params.onError(
      'Paystack is not configured yet. Add PAYSTACK_PUBLIC_KEY and PAYSTACK_SECRET_KEY in Cloudflare Environment Variables.'
    );
    return;
  }
  if (!window.PaystackPop) {
    params.onError('Paystack checkout script is still loading or blocked. Please disable adblockers and try again.');
    return;
  }

  const prefix = (params.referencePrefix || 'T9J').replace(/[^a-zA-Z0-9_-]/g, '');
  const reference = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const handler = window.PaystackPop.setup({
    key: params.publicKey,
    email: params.email,
    amount: Math.round(params.amountKobo),
    currency: 'NGN',
    ref: reference,
    metadata: params.metadata,
    callback: (response) => {
      params.onSuccess(response.reference || reference);
    },
    onClose: () => {
      params.onCancel?.(reference);
    },
  });
  handler.openIframe();
}
