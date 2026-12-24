import {
  ADMIN_PROMO_MAX_PRODUCTS,
  detectPlatform,
  isPremiumTheme,
  isProActive,
  maskEmail,
  NIGERIAN_BANKS,
  normalizeLinkUrl,
  normalizeThemeKey,
  parsePreviewEmbed,
  parseProductEmbed,
  PRODUCT_TYPES,
  resolveThemeId,
  sanitizeHttpUrl,
  THEMES,
  type ProductType,
  type ThemeId,
} from '../../src/shared/platforms.ts';
import {
  generateId,
  generateResetCode,
  hashPassword,
  sha256Hex,
  signJwt,
  verifyJwt,
  verifyPassword,
  verifyPaystackWebhookSignature,
} from './crypto.ts';
import {
  buildVerificationEmailHtml,
  deriveAccountStatus,
  evaluateRegistrationAbuse,
  extractClientIp,
  generateDeviceToken,
  getFreeLinkLimit,
  hashDeviceFingerprint,
  hashDeviceToken,
  hashIp,
  normalizeBasePattern,
  normalizeLinkUrlForComparison,
  parseAbuseReasons,
  recordAbuseDelta,
} from './antiAbuse.ts';
import { ensureSchema, type D1DatabaseLike } from './db.ts';
import {
  allowPublicErrorReport,
  logSystemError,
  redactSensitiveText,
  sanitizeContextObject,
} from './errorTracker.ts';

export interface EnvBindings {
  DB: D1DatabaseLike;
  PAYSTACK_PUBLIC_KEY?: string;
  PAYSTACK_SECRET_KEY?: string;
  JWT_SECRET?: string;
  OWNER_EMAIL?: string;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
  PRO_PRICE?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
  APP_URL?: string;
}

interface UserRow {
  id: string;
  username: string;
  email: string;
  password_hash: string;
  name: string;
  bio: string;
  avatar_url: string;
  youtube_url: string;
  spotify_url: string;
  whatsapp_number: string;
  theme: string;
  bank_code: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  is_pro: number;
  pro_expires_at: string | null;
  pending_balance_kobo: number;
  total_earnings_kobo: number;
  total_views: number;
  is_blocked: number;
  payout_requested_at: string | null;
  created_at: string;
  email_verified?: number;
  abuse_score?: number;
  account_status?: string;
  abuse_reasons?: string;
  fingerprint_hash?: string;
  ip_hash?: string;
  device_token_hash?: string;
  last_login_at?: string | null;
  last_login_device_hash?: string;
  tips_enabled?: number;
  min_tip_ngn?: number;
}

interface LinkRow {
  id: string;
  user_id: string;
  title: string;
  url: string;
  platform: string;
  is_active: number;
  position: number;
  clicks: number;
  created_at: string;
}

interface ProductRow {
  id: string;
  user_id: string;
  username: string;
  title: string;
  description: string;
  price_kobo: number;
  product_type: string;
  cover_url: string;
  preview_url: string;
  external_url: string;
  is_active: number;
  position?: number;
  sales_count: number;
  created_at: string;
  updated_at: string;
}

interface AdminPromoProductRow {
  id: string;
  title: string;
  target_url: string;
  media_type: string;
  media_url: string;
  is_active: number;
  position: number;
  impressions: number;
  clicks: number;
  created_at: string;
  updated_at: string;
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      'CDN-Cache-Control': 'no-store',
      Pragma: 'no-cache',
      Expires: '0',
      Vary: 'Authorization',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    },
  });
}

function sanitizeUser(row: UserRow) {
  const activePro = isProActive(row.is_pro, row.pro_expires_at);
  const abuseScore = Number(row.abuse_score ?? 0);
  const derivedStatus = deriveAccountStatus(abuseScore);
  const accountStatus =
    row.account_status === 'restricted' || abuseScore >= 60
      ? 'restricted'
      : row.account_status === 'suspect' || abuseScore >= 30
        ? 'suspect'
        : derivedStatus;
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    name: row.name,
    bio: row.bio,
    avatar_url: row.avatar_url,
    youtube_url: row.youtube_url,
    spotify_url: row.spotify_url,
    whatsapp_number: row.whatsapp_number,
    theme: resolveThemeId(row.theme, activePro),
    bank_code: row.bank_code,
    bank_name: row.bank_name,
    account_number: row.account_number,
    account_name: row.account_name,
    is_pro: activePro,
    pro_expires_at: row.pro_expires_at,
    pending_balance_kobo: row.pending_balance_kobo,
    total_earnings_kobo: row.total_earnings_kobo,
    total_views: row.total_views,
    is_blocked: Boolean(row.is_blocked),
    payout_requested_at: row.payout_requested_at,
    created_at: row.created_at,
    email_verified: Number(row.email_verified ?? 1) === 1,
    abuse_score: abuseScore,
    account_status: accountStatus,
    free_link_limit: activePro ? null : getFreeLinkLimit(accountStatus, abuseScore),
    tips_enabled: Number(row.tips_enabled ?? 1) === 1,
    min_tip_ngn: Math.max(100, Number(row.min_tip_ngn ?? 100)),
  };
}

async function createUserNotification(
  db: D1DatabaseLike,
  entry: {
    userId: string;
    kind: 'tip' | 'sale' | 'payout' | 'pro' | 'info';
    title: string;
    message: string;
  }
): Promise<void> {
  try {
    const safeTitle = redactSensitiveText(entry.title, 100) || 'Update';
    const safeMessage = redactSensitiveText(entry.message, 280);
    await db
      .prepare(
        `INSERT INTO notifications (id, user_id, kind, title, message, is_read, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?)`
      )
      .bind(generateId(), entry.userId, entry.kind, safeTitle, safeMessage, new Date().toISOString())
      .run();
  } catch {
    // Notifications must never crash primary payments or admin actions
  }
}

async function logAdminAction(
  db: D1DatabaseLike,
  entry: {
    action: string;
    targetType: string;
    targetId?: string;
    targetLabel?: string;
    details?: Record<string, unknown>;
  }
): Promise<void> {
  try {
    const safeAction = redactSensitiveText(entry.action, 60) || 'admin_action';
    const safeTargetType = redactSensitiveText(entry.targetType, 40) || 'system';
    const safeTargetId = redactSensitiveText(entry.targetId || '', 80);
    const safeTargetLabel = redactSensitiveText(entry.targetLabel || '', 120);
    const detailsJson = JSON.stringify(sanitizeContextObject(entry.details)).slice(0, 1500);
    await db
      .prepare(
        `INSERT INTO admin_audit_logs (id, action, target_type, target_id, target_label, details_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        generateId(),
        safeAction,
        safeTargetType,
        safeTargetId,
        safeTargetLabel,
        detailsJson,
        new Date().toISOString()
      )
      .run();
  } catch {
    // Audit logging must never disrupt the admin action
  }
}

async function checkRateLimit(
  db: D1DatabaseLike,
  bucketKey: string,
  maxRequests: number,
  windowSeconds: number
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  try {
    // Gently prune stale buckets older than 2 hours (never touches user data)
    if (Math.random() < 0.05) {
      const staleCutoff = new Date(nowMs - 2 * 60 * 60 * 1000).toISOString();
      await db.prepare('DELETE FROM rate_limits WHERE updated_at < ?').bind(staleCutoff).run();
    }

    const existing = await db
      .prepare('SELECT count, window_start FROM rate_limits WHERE bucket_key = ?')
      .bind(bucketKey)
      .first<{ count: number; window_start: string }>();

    if (!existing) {
      await db
        .prepare(
          'INSERT OR REPLACE INTO rate_limits (bucket_key, count, window_start, updated_at) VALUES (?, 1, ?, ?)'
        )
        .bind(bucketKey, nowIso, nowIso)
        .run();
      return { allowed: true, retryAfterSeconds: 0 };
    }

    const windowStartMs = Date.parse(existing.window_start);
    const windowMs = windowSeconds * 1000;
    if (!Number.isFinite(windowStartMs) || nowMs - windowStartMs >= windowMs) {
      await db
        .prepare('UPDATE rate_limits SET count = 1, window_start = ?, updated_at = ? WHERE bucket_key = ?')
        .bind(nowIso, nowIso, bucketKey)
        .run();
      return { allowed: true, retryAfterSeconds: 0 };
    }

    if (Number(existing.count) >= maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((windowStartMs + windowMs - nowMs) / 1000));
      return { allowed: false, retryAfterSeconds };
    }

    await db
      .prepare('UPDATE rate_limits SET count = count + 1, updated_at = ? WHERE bucket_key = ?')
      .bind(nowIso, bucketKey)
      .run();
    return { allowed: true, retryAfterSeconds: 0 };
  } catch {
    // Never lock out legitimate users on transient rate-limit DB errors
    return { allowed: true, retryAfterSeconds: 0 };
  }
}

function escapeCsvCell(value: unknown, isNumeric = false): string {
  let text = String(value ?? '');
  if (!isNumeric && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

async function issueAndSendVerificationCode(
  db: D1DatabaseLike,
  env: EnvBindings,
  user: { id: string; email: string; name: string },
  options?: { bypassCooldown?: boolean }
): Promise<{ sent: boolean; emailConfigured: boolean; rateLimited?: boolean }> {
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  if (!options?.bypassCooldown) {
    const rateRow = await db
      .prepare(
        'SELECT COUNT(*) as cnt, MAX(created_at) as last_created FROM email_verifications WHERE user_id = ? AND created_at > ?'
      )
      .bind(user.id, oneHourAgo)
      .first<{ cnt: number; last_created: string | null }>();
    if ((rateRow?.cnt ?? 0) >= 5) {
      return { sent: false, emailConfigured: Boolean((env.RESEND_API_KEY || '').trim()), rateLimited: true };
    }
    if (rateRow?.last_created && Date.now() - Date.parse(rateRow.last_created) < 60 * 1000) {
      return { sent: false, emailConfigured: Boolean((env.RESEND_API_KEY || '').trim()), rateLimited: true };
    }
  }

  await db
    .prepare('UPDATE email_verifications SET used = 1 WHERE user_id = ? AND used = 0')
    .bind(user.id)
    .run();

  const verId = generateId();
  const code = generateResetCode();
  const codeHash = await sha256Hex(`${verId}:${code}`);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  await db
    .prepare(
      `INSERT INTO email_verifications (id, user_id, email, code_hash, attempts, used, expires_at, created_at)
       VALUES (?, ?, ?, ?, 0, 0, ?, ?)`
    )
    .bind(verId, user.id, user.email, codeHash, expiresAt, nowIso)
    .run();

  const resendKey = (env.RESEND_API_KEY || '').trim();
  if (!resendKey) {
    return { sent: false, emailConfigured: false };
  }

  const rawFrom = (env.RESEND_FROM_EMAIL || 'nkemjika@tap9ja.com.ng').trim() || 'nkemjika@tap9ja.com.ng';
  const fromHeader = rawFrom.includes('<') ? rawFrom : `TAP9JA <${rawFrom}>`;

  try {
    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromHeader,
        to: [user.email],
        subject: `Verify your TAP9JA email — Code: ${code}`,
        html: buildVerificationEmailHtml({ name: user.name, code }),
        text: `Hi ${user.name},\n\nYour TAP9JA email verification code is: ${code}\n\nEnter this code in your dashboard to verify your email and unlock adding links.\n\nThis code expires in 30 minutes and can only be used once.`,
      }),
    });

    if (!resendRes.ok) {
      const errText = await resendRes.text().catch(() => '');
      console.error('Resend verification email error:', resendRes.status, errText);
      await logSystemError(db, {
        source: 'email',
        severity: 'error',
        message: `Resend verification email failed (${resendRes.status})`,
        path: '/api/auth/send-verification',
        context: { status: resendRes.status, detail: errText.slice(0, 180) },
      });
      return { sent: false, emailConfigured: true };
    }
    return { sent: true, emailConfigured: true };
  } catch (err) {
    console.error('Resend verification email fetch failed:', err);
    await logSystemError(db, {
      source: 'email',
      severity: 'error',
      message: err instanceof Error ? err.message : 'Verification email request failed',
      path: '/api/auth/send-verification',
      context: { kind: 'resend_fetch' },
    });
    return { sent: false, emailConfigured: true };
  }
}

async function syncUserProStatus(db: D1DatabaseLike, user: UserRow): Promise<UserRow> {
  if (user.is_pro === 1 && !isProActive(user.is_pro, user.pro_expires_at)) {
    await db.prepare('UPDATE users SET is_pro = 0 WHERE id = ?').bind(user.id).run();
    return { ...user, is_pro: 0 };
  }
  return user;
}

function getJwtSecret(env: EnvBindings): string {
  if (env.JWT_SECRET && env.JWT_SECRET.trim().length >= 8) {
    return env.JWT_SECRET.trim();
  }
  throw new Error('JWT_SECRET_MISSING');
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function parseJsonBody<T>(req: Request): Promise<T | null> {
  try {
    return (await req.json()) as T;
  } catch {
    return null;
  }
}

async function getAuthUser(req: Request, env: EnvBindings): Promise<UserRow | null> {
  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return null;
  const secret = getJwtSecret(env);
  const payload = await verifyJwt(token, secret);
  if (!payload || payload.role !== 'user') return null;
  const row = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(payload.sub).first<UserRow>();
  if (!row || row.is_blocked === 1) return null;
  return syncUserProStatus(env.DB, row);
}

async function requireAdmin(req: Request, env: EnvBindings): Promise<boolean> {
  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return false;
  const secret = getJwtSecret(env);
  const payload = await verifyJwt(token, secret);
  return Boolean(payload && payload.role === 'admin');
}

function isValidHttpUrl(val: string): boolean {
  if (!val) return true;
  if (val.startsWith('demo:')) return true;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildPasswordResetEmailHtml(params: { name: string; code: string; resetUrl: string }): string {
  const safeName = escapeHtml(params.name || 'Creator');
  const safeCode = escapeHtml(params.code);
  const safeUrl = escapeHtml(params.resetUrl);
  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:24px;border:1px solid #e2e8f0;overflow:hidden;">
      <tr>
        <td style="padding:28px 32px;background:linear-gradient(135deg,#059669 0%,#6d28d9 100%);color:#ffffff;">
          <div style="font-size:20px;font-weight:800;letter-spacing:-0.02em;">9J TAP9JA</div>
          <div style="font-size:13px;opacity:0.9;margin-top:4px;">One Link. All Your Hustle.</div>
        </td>
      </tr>
      <tr>
        <td style="padding:32px;">
          <h1 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#0f172a;">Reset your password</h1>
          <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#475569;">
            Hi ${safeName}, we received a request to reset your TAP9JA account password. Enter the security code below on the reset page:
          </p>
          <div style="margin:0 0 24px;padding:18px 20px;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:16px;text-align:center;">
            <div style="font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;margin-bottom:6px;">Security Code</div>
            <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:32px;font-weight:800;letter-spacing:0.22em;color:#0f172a;">${safeCode}</div>
          </div>
          <div style="text-align:center;margin:0 0 24px;">
            <a href="${safeUrl}" style="display:inline-block;padding:14px 28px;border-radius:16px;background:linear-gradient(135deg,#059669 0%,#6d28d9 100%);color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;">
              Reset Password
            </a>
          </div>
          <p style="margin:0 0 10px;font-size:12px;line-height:1.6;color:#64748b;">
            This security code expires in <strong>15 minutes</strong> and can only be used once.
          </p>
          <p style="margin:0;font-size:12px;line-height:1.6;color:#64748b;">
            If you did not request a password reset, you can safely ignore this email. Your account remains secure.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

async function verifyPaystackTransaction(
  reference: string,
  secretKey: string
): Promise<{
  ok: boolean;
  amountKobo?: number;
  currency?: string;
  status?: string;
  customerEmail?: string;
  metadata?: Record<string, unknown>;
  error?: string;
}> {
  const res = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
  });
  const payload = (await res.json().catch(() => ({}))) as {
    status?: boolean;
    message?: string;
    data?: {
      status?: string;
      amount?: number;
      currency?: string;
      reference?: string;
      customer?: { email?: string };
      metadata?: unknown;
    };
  };

  if (!res.ok || !payload.status || !payload.data) {
    return { ok: false, error: payload.message || 'Paystack verification failed' };
  }
  if (payload.data.status !== 'success') {
    return { ok: false, error: `Transaction status is ${payload.data.status || 'incomplete'}` };
  }
  if (payload.data.currency && payload.data.currency !== 'NGN') {
    return { ok: false, error: 'Unsupported transaction currency' };
  }

  let metadata: Record<string, unknown> = {};
  if (typeof payload.data.metadata === 'string') {
    try {
      const parsed = JSON.parse(payload.data.metadata);
      if (parsed && typeof parsed === 'object') metadata = parsed as Record<string, unknown>;
    } catch {
      metadata = {};
    }
  } else if (payload.data.metadata && typeof payload.data.metadata === 'object') {
    metadata = payload.data.metadata as Record<string, unknown>;
  }

  return {
    ok: true,
    amountKobo: Number(payload.data.amount || 0),
    currency: payload.data.currency || 'NGN',
    status: payload.data.status,
    customerEmail: (payload.data.customer?.email || '').trim().slice(0, 120),
    metadata,
  };
}

function getPaystackKeyMode(key: string): 'live' | 'test' | null {
  if (key.startsWith('pk_live_') || key.startsWith('sk_live_')) return 'live';
  if (key.startsWith('pk_test_') || key.startsWith('sk_test_')) return 'test';
  return null;
}

async function recordVerifiedTip(
  db: D1DatabaseLike,
  params: {
    creator: UserRow;
    reference: string;
    amountKobo: number;
    fromName: string;
    fromEmail: string;
    message: string;
  }
): Promise<{
  status: 'credited' | 'already_credited' | 'conflict';
  amountKobo: number;
  commissionKobo: number;
  netKobo: number;
}> {
  const existingTip = await db
    .prepare('SELECT to_user_id, amount_kobo, commission_kobo, net_kobo FROM tips WHERE paystack_reference = ?')
    .bind(params.reference)
    .first<{ to_user_id: string; amount_kobo: number; commission_kobo: number; net_kobo: number }>();

  if (existingTip) {
    if (existingTip.to_user_id === params.creator.id) {
      return {
        status: 'already_credited',
        amountKobo: Number(existingTip.amount_kobo),
        commissionKobo: Number(existingTip.commission_kobo),
        netKobo: Number(existingTip.net_kobo),
      };
    }
    return { status: 'conflict', amountKobo: 0, commissionKobo: 0, netKobo: 0 };
  }

  const existingPro = await db
    .prepare('SELECT id FROM pro_payments WHERE paystack_reference = ?')
    .bind(params.reference)
    .first();
  if (existingPro) {
    return { status: 'conflict', amountKobo: 0, commissionKobo: 0, netKobo: 0 };
  }

  const existingSale = await db
    .prepare('SELECT id FROM product_sales WHERE paystack_reference = ?')
    .bind(params.reference)
    .first();
  if (existingSale) {
    return { status: 'conflict', amountKobo: 0, commissionKobo: 0, netKobo: 0 };
  }

  const existingSupport = await db
    .prepare('SELECT id FROM platform_supports WHERE paystack_reference = ?')
    .bind(params.reference)
    .first();
  if (existingSupport) {
    return { status: 'conflict', amountKobo: 0, commissionKobo: 0, netKobo: 0 };
  }

  const amountKobo = Math.round(params.amountKobo);
  const commissionKobo = Math.round(amountKobo * 0.1);
  const netKobo = amountKobo - commissionKobo;
  const now = new Date().toISOString();

  const insertRes = await db
    .prepare(
      `INSERT OR IGNORE INTO tips (
        id, to_user_id, to_username, from_name, from_email, message,
        amount_kobo, commission_kobo, net_kobo, paystack_reference, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'success', ?)`
    )
    .bind(
      generateId(),
      params.creator.id,
      params.creator.username,
      params.fromName,
      params.fromEmail,
      params.message,
      amountKobo,
      commissionKobo,
      netKobo,
      params.reference,
      now
    )
    .run();

  if ((insertRes.meta?.changes ?? 0) === 0) {
    const raced = await db
      .prepare('SELECT to_user_id, amount_kobo, commission_kobo, net_kobo FROM tips WHERE paystack_reference = ?')
      .bind(params.reference)
      .first<{ to_user_id: string; amount_kobo: number; commission_kobo: number; net_kobo: number }>();
    if (raced && raced.to_user_id === params.creator.id) {
      return {
        status: 'already_credited',
        amountKobo: Number(raced.amount_kobo),
        commissionKobo: Number(raced.commission_kobo),
        netKobo: Number(raced.net_kobo),
      };
    }
    return { status: 'conflict', amountKobo: 0, commissionKobo: 0, netKobo: 0 };
  }

  await db
    .prepare(
      `UPDATE users SET
        pending_balance_kobo = pending_balance_kobo + ?,
        total_earnings_kobo = total_earnings_kobo + ?
       WHERE id = ?`
    )
    .bind(netKobo, netKobo, params.creator.id)
    .run();

  await createUserNotification(db, {
    userId: params.creator.id,
    kind: 'tip',
    title: `New ₦${Math.round(amountKobo / 100).toLocaleString('en-NG')} tip received`,
    message: `${params.fromName || 'Supporter'} sent you a tip. ₦${Math.round(netKobo / 100).toLocaleString('en-NG')} added to your Pending Balance.`,
  });

  return { status: 'credited', amountKobo, commissionKobo, netKobo };
}

async function recordVerifiedPro(
  db: D1DatabaseLike,
  params: {
    user: UserRow;
    reference: string;
    amountKobo: number;
  }
): Promise<{
  status: 'credited' | 'already_credited' | 'conflict';
  expiresAt: string;
  user: UserRow | null;
}> {
  const existingPro = await db
    .prepare('SELECT user_id, expires_at FROM pro_payments WHERE paystack_reference = ?')
    .bind(params.reference)
    .first<{ user_id: string; expires_at: string }>();

  if (existingPro) {
    if (existingPro.user_id === params.user.id) {
      const freshUser = await db.prepare('SELECT * FROM users WHERE id = ?').bind(params.user.id).first<UserRow>();
      return { status: 'already_credited', expiresAt: existingPro.expires_at, user: freshUser };
    }
    return { status: 'conflict', expiresAt: '', user: null };
  }

  const existingTip = await db
    .prepare('SELECT id FROM tips WHERE paystack_reference = ?')
    .bind(params.reference)
    .first();
  if (existingTip) {
    return { status: 'conflict', expiresAt: '', user: null };
  }

  const existingSale = await db
    .prepare('SELECT id FROM product_sales WHERE paystack_reference = ?')
    .bind(params.reference)
    .first();
  if (existingSale) {
    return { status: 'conflict', expiresAt: '', user: null };
  }

  const existingSupport = await db
    .prepare('SELECT id FROM platform_supports WHERE paystack_reference = ?')
    .bind(params.reference)
    .first();
  if (existingSupport) {
    return { status: 'conflict', expiresAt: '', user: null };
  }

  const nowMs = Date.now();
  const existingExpiryMs = params.user.pro_expires_at ? new Date(params.user.pro_expires_at).getTime() : 0;
  const baseMs =
    isProActive(params.user.is_pro, params.user.pro_expires_at) && existingExpiryMs > nowMs ? existingExpiryMs : nowMs;
  const newExpiry = new Date(baseMs + 30 * 24 * 60 * 60 * 1000).toISOString();
  const nowIso = new Date(nowMs).toISOString();

  const insertRes = await db
    .prepare(
      `INSERT OR IGNORE INTO pro_payments (id, user_id, username, amount_kobo, paystack_reference, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      generateId(),
      params.user.id,
      params.user.username,
      Math.round(params.amountKobo),
      params.reference,
      newExpiry,
      nowIso
    )
    .run();

  if ((insertRes.meta?.changes ?? 0) === 0) {
    const raced = await db
      .prepare('SELECT user_id, expires_at FROM pro_payments WHERE paystack_reference = ?')
      .bind(params.reference)
      .first<{ user_id: string; expires_at: string }>();
    if (raced && raced.user_id === params.user.id) {
      const freshUser = await db.prepare('SELECT * FROM users WHERE id = ?').bind(params.user.id).first<UserRow>();
      return { status: 'already_credited', expiresAt: raced.expires_at, user: freshUser };
    }
    return { status: 'conflict', expiresAt: '', user: null };
  }

  await db
    .prepare('UPDATE users SET is_pro = 1, pro_expires_at = ? WHERE id = ?')
    .bind(newExpiry, params.user.id)
    .run();

  const updated = await db.prepare('SELECT * FROM users WHERE id = ?').bind(params.user.id).first<UserRow>();
  return { status: 'credited', expiresAt: newExpiry, user: updated };
}

async function recordVerifiedProductSale(
  db: D1DatabaseLike,
  params: {
    product: ProductRow;
    seller: UserRow;
    reference: string;
    amountKobo: number;
    buyerEmail: string;
  }
): Promise<{
  status: 'credited' | 'already_credited' | 'conflict';
  amountKobo: number;
  commissionKobo: number;
  netKobo: number;
}> {
  const existingSale = await db
    .prepare(
      'SELECT product_id, seller_id, amount_kobo, commission_kobo, net_kobo FROM product_sales WHERE paystack_reference = ?'
    )
    .bind(params.reference)
    .first<{
      product_id: string;
      seller_id: string;
      amount_kobo: number;
      commission_kobo: number;
      net_kobo: number;
    }>();

  if (existingSale) {
    if (existingSale.product_id === params.product.id && existingSale.seller_id === params.seller.id) {
      return {
        status: 'already_credited',
        amountKobo: Number(existingSale.amount_kobo),
        commissionKobo: Number(existingSale.commission_kobo),
        netKobo: Number(existingSale.net_kobo),
      };
    }
    return { status: 'conflict', amountKobo: 0, commissionKobo: 0, netKobo: 0 };
  }

  const existingTip = await db
    .prepare('SELECT id FROM tips WHERE paystack_reference = ?')
    .bind(params.reference)
    .first();
  if (existingTip) {
    return { status: 'conflict', amountKobo: 0, commissionKobo: 0, netKobo: 0 };
  }

  const existingPro = await db
    .prepare('SELECT id FROM pro_payments WHERE paystack_reference = ?')
    .bind(params.reference)
    .first();
  if (existingPro) {
    return { status: 'conflict', amountKobo: 0, commissionKobo: 0, netKobo: 0 };
  }

  const existingSupport = await db
    .prepare('SELECT id FROM platform_supports WHERE paystack_reference = ?')
    .bind(params.reference)
    .first();
  if (existingSupport) {
    return { status: 'conflict', amountKobo: 0, commissionKobo: 0, netKobo: 0 };
  }

  const amountKobo = Math.round(params.amountKobo);
  const commissionKobo = Math.round(amountKobo * 0.1);
  const netKobo = amountKobo - commissionKobo;
  const now = new Date().toISOString();

  const insertRes = await db
    .prepare(
      `INSERT OR IGNORE INTO product_sales (
        id, product_id, product_title, product_type, seller_id, seller_username, buyer_email,
        amount_kobo, commission_kobo, net_kobo, paystack_reference, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'success', ?)`
    )
    .bind(
      generateId(),
      params.product.id,
      params.product.title,
      params.product.product_type,
      params.seller.id,
      params.seller.username,
      params.buyerEmail,
      amountKobo,
      commissionKobo,
      netKobo,
      params.reference,
      now
    )
    .run();

  if ((insertRes.meta?.changes ?? 0) === 0) {
    const raced = await db
      .prepare(
        'SELECT product_id, seller_id, amount_kobo, commission_kobo, net_kobo FROM product_sales WHERE paystack_reference = ?'
      )
      .bind(params.reference)
      .first<{
        product_id: string;
        seller_id: string;
        amount_kobo: number;
        commission_kobo: number;
        net_kobo: number;
      }>();
    if (raced && raced.product_id === params.product.id && raced.seller_id === params.seller.id) {
      return {
        status: 'already_credited',
        amountKobo: Number(raced.amount_kobo),
        commissionKobo: Number(raced.commission_kobo),
        netKobo: Number(raced.net_kobo),
      };
    }
    return { status: 'conflict', amountKobo: 0, commissionKobo: 0, netKobo: 0 };
  }

  await db
    .prepare('UPDATE products SET sales_count = sales_count + 1 WHERE id = ?')
    .bind(params.product.id)
    .run();

  await db
    .prepare(
      `UPDATE users SET
        pending_balance_kobo = pending_balance_kobo + ?,
        total_earnings_kobo = total_earnings_kobo + ?
       WHERE id = ?`
    )
    .bind(netKobo, netKobo, params.seller.id)
    .run();

  await createUserNotification(db, {
    userId: params.seller.id,
    kind: 'sale',
    title: `Store sale: ${params.product.title}`,
    message: `Paid ₦${Math.round(amountKobo / 100).toLocaleString('en-NG')}. ₦${Math.round(netKobo / 100).toLocaleString('en-NG')} added to your Pending Balance.`,
  });

  return { status: 'credited', amountKobo, commissionKobo, netKobo };
}

function buildPlatformSupportReceiptHtml(params: {
  supporterName: string;
  amountNgnFormatted: string;
  reference: string;
  dateFormatted: string;
}): string {
  const safeName = escapeHtml(params.supporterName || 'Supporter');
  const safeAmount = escapeHtml(params.amountNgnFormatted);
  const safeRef = escapeHtml(params.reference);
  const safeDate = escapeHtml(params.dateFormatted);
  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:24px;border:1px solid #e2e8f0;overflow:hidden;">
      <tr>
        <td style="padding:28px 32px;background:linear-gradient(135deg,#059669 0%,#6d28d9 100%);color:#ffffff;">
          <div style="font-size:20px;font-weight:800;letter-spacing:-0.02em;">9J TAP9JA</div>
          <div style="font-size:13px;opacity:0.9;margin-top:4px;">Thank You For Supporting Free Nigerian Creators</div>
        </td>
      </tr>
      <tr>
        <td style="padding:32px;">
          <h1 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#0f172a;">Support Receipt</h1>
          <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#475569;">
            Hi ${safeName}, thank you! You just helped keep TAP9JA free for thousands of Nigerian creators.
          </p>
          <div style="margin:0 0 20px;padding:18px 20px;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:16px;">
            <div style="font-size:11px;font-weight:600;text-transform:uppercase;color:#64748b;margin-bottom:4px;">Amount Paid</div>
            <div style="font-size:26px;font-weight:800;color:#059669;margin-bottom:12px;">${safeAmount}</div>
            <div style="font-size:12px;color:#475569;margin-bottom:4px;"><strong>Reference:</strong> ${safeRef}</div>
            <div style="font-size:12px;color:#475569;"><strong>Date:</strong> ${safeDate}</div>
          </div>
          <p style="margin:0;font-size:12px;line-height:1.6;color:#64748b;">
            100% of this contribution supports TAP9JA servers and free tools for creators across Nigeria.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

async function sendPlatformSupportReceiptEmail(
  env: EnvBindings,
  params: { supporterName: string; supporterEmail: string; amountKobo: number; reference: string; createdAt: string }
): Promise<boolean> {
  const resendKey = (env.RESEND_API_KEY || '').trim();
  const email = (params.supporterEmail || '').trim().toLowerCase();
  if (!resendKey || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return false;
  }

  const amountNgnFormatted = `₦${(Number(params.amountKobo) / 100).toLocaleString('en-NG', {
    minimumFractionDigits: Number(params.amountKobo) % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
  const dateFormatted = new Date(params.createdAt).toLocaleString('en-NG');
  const rawFrom = (env.RESEND_FROM_EMAIL || 'nkemjika@tap9ja.com.ng').trim() || 'nkemjika@tap9ja.com.ng';
  const fromHeader = rawFrom.includes('<') ? rawFrom : `TAP9JA <${rawFrom}>`;

  try {
    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromHeader,
        to: [email],
        subject: `Thank you for supporting TAP9JA! (${amountNgnFormatted} Receipt)`,
        html: buildPlatformSupportReceiptHtml({
          supporterName: params.supporterName,
          amountNgnFormatted,
          reference: params.reference,
          dateFormatted,
        }),
        text: `Hi ${params.supporterName},\n\nThank you! You just helped keep TAP9JA free for everyone.\n\nAmount Paid: ${amountNgnFormatted}\nReference: ${params.reference}\nDate: ${dateFormatted}\n\nWith gratitude,\nThe TAP9JA Team`,
      }),
    });
    if (!resendRes.ok) {
      await logSystemError(env.DB, {
        source: 'email',
        severity: 'error',
        message: `Resend support receipt email failed (${resendRes.status})`,
        path: '/api/payments/verify-platform-support',
        context: { status: resendRes.status, reference: params.reference },
      });
      return false;
    }
    return true;
  } catch (err) {
    await logSystemError(env.DB, {
      source: 'email',
      severity: 'error',
      message: err instanceof Error ? err.message : 'Support receipt email request failed',
      path: '/api/payments/verify-platform-support',
      context: { kind: 'resend_fetch', reference: params.reference },
    });
    return false;
  }
}

async function recordVerifiedPlatformSupport(
  db: D1DatabaseLike,
  env: EnvBindings,
  params: {
    reference: string;
    amountKobo: number;
    supporterName: string;
    supporterEmail: string;
    sourceUsername: string;
  }
): Promise<{
  status: 'credited' | 'already_credited' | 'conflict';
  amountKobo: number;
  receiptSent: boolean;
}> {
  const existing = await db
    .prepare('SELECT id, amount_kobo, receipt_sent, supporter_email, supporter_name, created_at FROM platform_supports WHERE paystack_reference = ?')
    .bind(params.reference)
    .first<{
      id: string;
      amount_kobo: number;
      receipt_sent: number;
      supporter_email: string;
      supporter_name: string;
      created_at: string;
    }>();

  if (existing) {
    let receiptSent = Number(existing.receipt_sent) === 1;
    const targetEmail = existing.supporter_email || params.supporterEmail;
    if (!receiptSent && targetEmail) {
      const sentNow = await sendPlatformSupportReceiptEmail(env, {
        supporterName: existing.supporter_name || params.supporterName,
        supporterEmail: targetEmail,
        amountKobo: Number(existing.amount_kobo),
        reference: params.reference,
        createdAt: existing.created_at,
      });
      if (sentNow) {
        receiptSent = true;
        await db
          .prepare('UPDATE platform_supports SET receipt_sent = 1, supporter_email = ? WHERE id = ?')
          .bind(targetEmail, existing.id)
          .run();
      }
    }
    return {
      status: 'already_credited',
      amountKobo: Number(existing.amount_kobo),
      receiptSent,
    };
  }

  const [dupTip, dupPro, dupSale] = await Promise.all([
    db.prepare('SELECT id FROM tips WHERE paystack_reference = ?').bind(params.reference).first(),
    db.prepare('SELECT id FROM pro_payments WHERE paystack_reference = ?').bind(params.reference).first(),
    db.prepare('SELECT id FROM product_sales WHERE paystack_reference = ?').bind(params.reference).first(),
  ]);
  if (dupTip || dupPro || dupSale) {
    return { status: 'conflict', amountKobo: 0, receiptSent: false };
  }

  const amountKobo = Math.round(params.amountKobo);
  const id = generateId();
  const now = new Date().toISOString();

  const insertRes = await db
    .prepare(
      `INSERT OR IGNORE INTO platform_supports (
        id, supporter_name, supporter_email, source_username, amount_kobo, paystack_reference, receipt_sent, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 0, 'success', ?)`
    )
    .bind(
      id,
      params.supporterName,
      params.supporterEmail,
      params.sourceUsername,
      amountKobo,
      params.reference,
      now
    )
    .run();

  if ((insertRes.meta?.changes ?? 0) === 0) {
    const raced = await db
      .prepare('SELECT amount_kobo, receipt_sent FROM platform_supports WHERE paystack_reference = ?')
      .bind(params.reference)
      .first<{ amount_kobo: number; receipt_sent: number }>();
    if (raced) {
      return {
        status: 'already_credited',
        amountKobo: Number(raced.amount_kobo),
        receiptSent: Number(raced.receipt_sent) === 1,
      };
    }
    return { status: 'conflict', amountKobo: 0, receiptSent: false };
  }

  let receiptSent = false;
  if (params.supporterEmail) {
    receiptSent = await sendPlatformSupportReceiptEmail(env, {
      supporterName: params.supporterName,
      supporterEmail: params.supporterEmail,
      amountKobo,
      reference: params.reference,
      createdAt: now,
    });
    if (receiptSent) {
      await db.prepare('UPDATE platform_supports SET receipt_sent = 1 WHERE id = ?').bind(id).run();
    }
  }

  return { status: 'credited', amountKobo, receiptSent };
}

export async function handleApiRequest(req: Request, env: EnvBindings): Promise<Response> {
  try {
    await ensureSchema(env.DB);
  } catch (err) {
    console.error('Database initialization failed:', err);
    return jsonResponse({ error: 'Service temporarily unavailable.' }, 500);
  }

  let reqPath = '';
  const reqMethod = (req.method || 'GET').toUpperCase();
  try {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    reqPath = path;
    const method = reqMethod;
    const proPriceNgn = Math.max(100, Number(env.PRO_PRICE || 1000) || 1000);

  // Helper for safe platform-wide site settings stored in app_settings
  const loadSiteSettings = async () => {
    const res = await env.DB.prepare(
      `SELECT key, value, updated_at
       FROM app_settings
       WHERE key IN ('maintenance_mode', 'maintenance_message', 'registrations_enabled', 'support_email', 'payout_schedule_text')`
    ).all<{ key: string; value: string; updated_at: string }>();

    const map = new Map<string, string>();
    let latestUpdatedAt: string | null = null;
    for (const row of res.results || []) {
      map.set(row.key, row.value);
      if (row.updated_at && (!latestUpdatedAt || row.updated_at > latestUpdatedAt)) {
        latestUpdatedAt = row.updated_at;
      }
    }

    const maintenanceVal = map.get('maintenance_mode');
    const regVal = map.get('registrations_enabled');
    return {
      maintenanceMode: maintenanceVal === '1' || maintenanceVal === 'true',
      maintenanceMessage:
        map.get('maintenance_message') ||
        'TAP9JA is undergoing brief scheduled maintenance. Please check back shortly.',
      registrationsEnabled: regVal !== '0' && regVal !== 'false',
      supportEmail: map.get('support_email') || '',
      payoutScheduleText:
        map.get('payout_schedule_text') ||
        'Payouts are processed every Friday to your Nigerian bank account.',
      updatedAt: latestUpdatedAt,
    };
  };

  // Public runtime config (exposes ONLY safe non-secret values, never secret keys)
  if (method === 'GET' && path === '/api/config') {
    const publicKey = (env.PAYSTACK_PUBLIC_KEY || '').trim();
    const secretKey = (env.PAYSTACK_SECRET_KEY || '').trim();
    const hasSecret = Boolean(secretKey);
    const pkMode = getPaystackKeyMode(publicKey);
    const skMode = getPaystackKeyMode(secretKey);
    const paystackKeyMismatch = Boolean(pkMode && skMode && pkMode !== skMode);
    const siteSettings = await loadSiteSettings();
    return jsonResponse({
      paystackPublicKey: publicKey,
      paystackConfigured: Boolean(publicKey && hasSecret && !paystackKeyMismatch),
      paystackMode: pkMode || 'unknown',
      paystackKeyMismatch,
      proPriceNgn,
      proPriceKobo: proPriceNgn * 100,
      maintenanceMode: siteSettings.maintenanceMode,
      maintenanceMessage: siteSettings.maintenanceMessage,
      registrationsEnabled: siteSettings.registrationsEnabled,
      supportEmail: siteSettings.supportEmail,
      payoutScheduleText: siteSettings.payoutScheduleText,
    });
  }

  // Public Free-Plan Ad Config (read-only settings stored by admin; never exposes admin secrets)
  if (method === 'GET' && path === '/api/ads/config') {
    const enabledRow = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'ads_enabled'")
      .first<{ value: string }>();
    const adsEnabled = enabledRow?.value === '1' || enabledRow?.value === 'true';
    if (!adsEnabled) {
      return jsonResponse({ adsEnabled: false, adCode: '' });
    }
    const codeRow = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'ad_code'")
      .first<{ value: string }>();
    return jsonResponse({
      adsEnabled: true,
      adCode: codeRow?.value || '',
    });
  }

  // Public rate-limited frontend error report endpoint (sanitized, capped, no raw IP stored)
  if (method === 'POST' && path === '/api/public/error-report') {
    const ipHash = await hashIp(extractClientIp(req));
    if (!allowPublicErrorReport(ipHash)) {
      return jsonResponse({ error: 'Too many error reports. Please try again later.' }, 429);
    }

    const body = await parseJsonBody<{
      message?: string;
      path?: string;
      severity?: string;
      context?: Record<string, unknown>;
    }>(req);
    if (!body || typeof body.message !== 'string' || !body.message.trim()) {
      return jsonResponse({ error: 'Error message is required.' }, 400);
    }

    const severity = body.severity === 'warning' ? 'warning' : 'error';
    await logSystemError(env.DB, {
      source: 'frontend',
      severity,
      message: body.message.slice(0, 400),
      path: typeof body.path === 'string' ? body.path.slice(0, 180) : '',
      context: body.context && typeof body.context === 'object' ? body.context : {},
    });

    return jsonResponse({ ok: true });
  }

  // Public rate-limited support & profile report submission (hashed IP rate limit; no raw IP stored)
  if (method === 'POST' && path === '/api/public/support') {
    const ipHash = await hashIp(extractClientIp(req));
    const supLimit = await checkRateLimit(env.DB, `support_ticket:${ipHash}`, 8, 3600);
    if (!supLimit.allowed) {
      return jsonResponse({ error: 'Too many requests submitted. Please wait a little before trying again.' }, 429);
    }

    const body = await parseJsonBody<{
      ticket_type?: string;
      name?: string;
      email?: string;
      target_username?: string;
      subject?: string;
      message?: string;
    }>(req);
    if (!body) return jsonResponse({ error: 'Invalid JSON payload' }, 400);

    const rawType = typeof body.ticket_type === 'string' ? body.ticket_type.trim() : 'support';
    if (!['support', 'report_profile', 'payout_help'].includes(rawType)) {
      return jsonResponse({ error: 'Invalid request category.' }, 400);
    }
    const ticketType = rawType as 'support' | 'report_profile' | 'payout_help';

    const name = typeof body.name === 'string' ? body.name.replace(/[\r\n\t]+/g, ' ').trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const rawTarget = typeof body.target_username === 'string' ? body.target_username.trim().replace(/^@+/, '').toLowerCase() : '';
    const targetUsername = rawTarget.replace(/[^a-z0-9_.-]/g, '').slice(0, 32);
    const subject = typeof body.subject === 'string' ? body.subject.replace(/[\r\n\t]+/g, ' ').trim() : '';
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (name.length < 2 || name.length > 100) {
      return jsonResponse({ error: 'Please enter your name (2 to 100 characters).' }, 400);
    }
    if (!email || email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return jsonResponse({ error: 'Please enter a valid email address.' }, 400);
    }
    if (subject.length < 3 || subject.length > 140) {
      return jsonResponse({ error: 'Please enter a brief subject (3 to 140 characters).' }, 400);
    }
    if (message.length < 10 || message.length > 2000) {
      return jsonResponse({ error: 'Please describe your request (10 to 2,000 characters).' }, 400);
    }

    const id = generateId();
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO support_tickets (
        id, ticket_type, name, email, target_username, subject, message, status, admin_note, created_at, resolved_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', '', ?, NULL)`
    )
      .bind(id, ticketType, name, email, targetUsername, subject, message, nowIso)
      .run();

    return jsonResponse({ ok: true, id, status: 'open', created_at: nowIso }, 201);
  }

  // Public Admin Product Promo Config (active products + enabled switch + delay only; never exposes analytics or secrets)
  if (method === 'GET' && path === '/api/promo/config') {
    const [enabledRow, cooldownRow] = await Promise.all([
      env.DB.prepare("SELECT value FROM app_settings WHERE key = 'admin_promo_enabled'").first<{ value: string }>(),
      env.DB.prepare("SELECT value FROM app_settings WHERE key = 'admin_promo_cooldown_sec'").first<{ value: string }>(),
    ]);

    const enabled = enabledRow?.value === '1' || enabledRow?.value === 'true';
    const rawCooldown = Number(cooldownRow?.value);
    const cooldownSeconds =
      Number.isFinite(rawCooldown) && rawCooldown >= 0 ? Math.min(3600, Math.round(rawCooldown)) : 15;

    if (!enabled) {
      return jsonResponse({ enabled: false, cooldownSeconds, products: [] });
    }

    const promoRes = await env.DB.prepare(
      `SELECT id, title, target_url, media_type, media_url
       FROM admin_promo_products
       WHERE is_active = 1
       ORDER BY position ASC, created_at ASC
       LIMIT ?`
    )
      .bind(ADMIN_PROMO_MAX_PRODUCTS)
      .all<{ id: string; title: string; target_url: string; media_type: string; media_url: string }>();

    const safeProducts = promoRes.results
      .map((p) => {
        const safeTarget = sanitizeHttpUrl(p.target_url);
        const safeMedia = sanitizeHttpUrl(p.media_url);
        const mediaType = p.media_type === 'video' ? 'video' : 'image';
        if (!safeTarget || !safeMedia) return null;
        return {
          id: p.id,
          title: p.title,
          target_url: safeTarget,
          media_type: mediaType,
          media_url: safeMedia,
        };
      })
      .filter((p): p is NonNullable<typeof p> => p !== null);

    return jsonResponse({
      enabled: safeProducts.length > 0,
      cooldownSeconds,
      products: safeProducts,
    });
  }

  // Public Admin Promo Impression / Click tracking
  if (method === 'POST' && path === '/api/public/promo/event') {
    const promoIpHash = await hashIp(extractClientIp(req));
    const promoLimit = await checkRateLimit(env.DB, `promo_evt:${promoIpHash || 'anon'}`, 60, 60);
    if (!promoLimit.allowed) {
      return jsonResponse({ error: 'Too many requests. Please slow down.' }, 429);
    }

    const body = await parseJsonBody<{
      productId?: string;
      eventType?: string;
      creatorUsername?: string;
      sourceContext?: string;
    }>(req);
    if (!body) return jsonResponse({ error: 'Invalid JSON payload' }, 400);

    const productId = (body.productId || '').trim().slice(0, 64);
    const eventType = body.eventType === 'click' ? 'click' : body.eventType === 'impression' ? 'impression' : '';
    const sourceContext = body.sourceContext === 'store' ? 'store' : body.sourceContext === 'link' ? 'link' : '';
    const creatorUsername = (body.creatorUsername || '').trim().toLowerCase().slice(0, 40);

    if (!productId || !eventType) {
      return jsonResponse({ error: 'Valid productId and eventType are required.' }, 400);
    }

    const existing = await env.DB.prepare('SELECT id FROM admin_promo_products WHERE id = ?')
      .bind(productId)
      .first<{ id: string }>();
    if (!existing) {
      return jsonResponse({ error: 'Promo product not found.' }, 404);
    }

    const nowIso = new Date().toISOString();
    const eventDate = nowIso.slice(0, 10);

    if (eventType === 'click') {
      await env.DB.prepare('UPDATE admin_promo_products SET clicks = clicks + 1 WHERE id = ?').bind(productId).run();
    } else {
      await env.DB.prepare('UPDATE admin_promo_products SET impressions = impressions + 1 WHERE id = ?')
        .bind(productId)
        .run();
    }

    await env.DB.prepare(
      `INSERT INTO admin_promo_events (id, product_id, event_type, creator_username, source_context, event_date, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(generateId(), productId, eventType, creatorUsername, sourceContext, eventDate, nowIso)
      .run();

    return jsonResponse({ ok: true });
  }

  // Live username availability check
  if (method === 'GET' && path === '/api/auth/check-username') {
    const raw = (url.searchParams.get('username') || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(raw)) {
      return jsonResponse({
        available: false,
        reason: 'Use 3–20 lowercase letters, numbers, or underscores (no spaces).',
      });
    }
    const reserved = ['admin', 'login', 'register', 'dashboard', 'api', 'pricing', 'terms', 'privacy'];
    if (reserved.includes(raw)) {
      return jsonResponse({ available: false, reason: 'This username is reserved.' });
    }
    const existing = await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(raw).first();
    return jsonResponse({
      available: !existing,
      reason: existing ? 'Username is already taken.' : null,
    });
  }

  // Register
  if (method === 'POST' && path === '/api/auth/register') {
    const regIpHash = await hashIp(extractClientIp(req));
    const regLimit = await checkRateLimit(env.DB, `register:${regIpHash || 'anon'}`, 10, 3600);
    if (!regLimit.allowed) {
      return jsonResponse(
        { error: 'Too many signup attempts from this network. Please try again later.' },
        429
      );
    }

    const regFlagRow = await env.DB.prepare(
      "SELECT value FROM app_settings WHERE key = 'registrations_enabled'"
    ).first<{ value: string }>();
    if (regFlagRow?.value === '0' || regFlagRow?.value === 'false') {
      return jsonResponse(
        {
          error: 'New creator signups are temporarily paused. Please check back later.',
          code: 'REGISTRATIONS_DISABLED',
        },
        403
      );
    }

    const body = await parseJsonBody<{
      username?: string;
      email?: string;
      password?: string;
      name?: string;
      fingerprint?: string;
      deviceToken?: string;
    }>(req);
    if (!body) return jsonResponse({ error: 'Invalid JSON payload' }, 400);

    const username = (body.username || '').trim().toLowerCase();
    const email = (body.email || '').trim().toLowerCase();
    const password = body.password || '';
    const name = (body.name || '').trim();

    if (!/^[a-z0-9_]{3,20}$/.test(username)) {
      return jsonResponse(
        { error: 'Username must be 3–20 lowercase letters, numbers, or underscores with no spaces.' },
        400
      );
    }
    const reserved = ['admin', 'login', 'register', 'dashboard', 'api', 'pricing', 'terms', 'privacy'];
    if (reserved.includes(username)) {
      return jsonResponse({ error: 'That username is reserved. Please pick another.' }, 400);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResponse({ error: 'Please enter a valid email address.' }, 400);
    }
    if (password.length < 6) {
      return jsonResponse({ error: 'Password must be at least 6 characters.' }, 400);
    }
    if (name.length < 2) {
      return jsonResponse({ error: 'Please enter your display name.' }, 400);
    }

    const existingUser = await env.DB.prepare('SELECT id, username, email FROM users WHERE username = ? OR email = ?')
      .bind(username, email)
      .first<{ id: string; username: string; email: string }>();

    if (existingUser) {
      if (existingUser.username === username) {
        return jsonResponse({ error: 'This username is already taken.' }, 409);
      }
      return jsonResponse({ error: 'An account with this email already exists.' }, 409);
    }

    let secret: string;
    try {
      secret = getJwtSecret(env);
    } catch {
      return jsonResponse({ error: 'Server authentication is temporarily unavailable.' }, 500);
    }

    const id = generateId();
    const passwordHash = await hashPassword(password);
    const now = new Date().toISOString();

    // Anti-abuse signals (all hashed server-side; raw IP/token never stored)
    const fingerprintHash = await hashDeviceFingerprint(body.fingerprint);
    const ipHash = await hashIp(extractClientIp(req));
    const incomingDeviceTokenHash = await hashDeviceToken(body.deviceToken);
    const newDeviceToken = incomingDeviceTokenHash ? '' : generateDeviceToken();
    const storedDeviceTokenHash = incomingDeviceTokenHash || (await hashDeviceToken(newDeviceToken));
    const loginDeviceHash = fingerprintHash || storedDeviceTokenHash;

    const abuse = await evaluateRegistrationAbuse(env.DB, {
      username,
      email,
      fingerprintHash,
      ipHash,
      incomingDeviceTokenHash,
    });

    await env.DB.prepare(
      `INSERT INTO users (
        id, username, email, password_hash, name, created_at,
        email_verified, abuse_score, account_status, abuse_reasons,
        fingerprint_hash, ip_hash, device_token_hash, last_login_at, last_login_device_hash
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        username,
        email,
        passwordHash,
        name,
        now,
        abuse.score,
        abuse.status,
        JSON.stringify(abuse.reasons),
        fingerprintHash,
        ipHash,
        storedDeviceTokenHash,
        now,
        loginDeviceHash
      )
      .run();

    if (storedDeviceTokenHash) {
      const existingDt = await env.DB.prepare('SELECT token_hash FROM device_tokens WHERE token_hash = ? LIMIT 1')
        .bind(storedDeviceTokenHash)
        .first<{ token_hash: string }>();
      if (existingDt) {
        await env.DB.prepare('UPDATE device_tokens SET last_user_id = ?, last_seen_at = ? WHERE token_hash = ?')
          .bind(id, now, storedDeviceTokenHash)
          .run();
      } else {
        await env.DB.prepare(
          `INSERT OR IGNORE INTO device_tokens (token_hash, first_user_id, last_user_id, created_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?)`
        )
          .bind(storedDeviceTokenHash, id, id, now, now)
          .run();
      }
    }

    if (abuse.score > 0 && abuse.reasons.length > 0) {
      for (const reason of abuse.reasons) {
        await env.DB.prepare(
          `INSERT INTO abuse_events (id, user_id, event_type, score_delta, score_after, reason, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(generateId(), id, 'register_check', abuse.score, abuse.score, reason, now)
          .run();
      }
    }

    const verResult = await issueAndSendVerificationCode(env.DB, env, { id, email, name }, { bypassCooldown: true });

    const created = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>();
    const token = await signJwt({ sub: id, role: 'user', email, username }, secret);

    return jsonResponse(
      {
        token,
        user: created ? sanitizeUser(created) : null,
        ...(newDeviceToken ? { deviceToken: newDeviceToken } : {}),
        emailVerificationSent: verResult.sent,
        emailConfigured: verResult.emailConfigured,
      },
      201
    );
  }

  // Send or resend email verification code (authenticated user)
  if (method === 'POST' && path === '/api/auth/send-verification') {
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    if (Number(user.email_verified ?? 1) === 1) {
      return jsonResponse({ ok: true, alreadyVerified: true, message: 'Your email is already verified.' });
    }

    const verResult = await issueAndSendVerificationCode(env.DB, env, user);
    if (verResult.rateLimited) {
      return jsonResponse({
        ok: true,
        sent: false,
        rateLimited: true,
        message: 'Please wait a minute before requesting another verification code.',
      });
    }
    if (!verResult.emailConfigured) {
      return jsonResponse(
        {
          ok: false,
          sent: false,
          emailConfigured: false,
          error: 'Email verification delivery is temporarily unavailable. Please try again shortly.',
        },
        503
      );
    }
    if (!verResult.sent) {
      return jsonResponse(
        {
          ok: false,
          sent: false,
          emailConfigured: true,
          error: 'Could not send verification email right now. Please try again in a moment.',
        },
        502
      );
    }

    return jsonResponse({
      ok: true,
      sent: true,
      emailConfigured: true,
      message: 'A 6-digit verification code has been sent to your email.',
    });
  }

  // Verify email address with 6-digit one-time code (authenticated user)
  if (method === 'POST' && path === '/api/auth/verify-email') {
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    if (Number(user.email_verified ?? 1) === 1) {
      return jsonResponse({ ok: true, alreadyVerified: true, user: sanitizeUser(user) });
    }

    const body = await parseJsonBody<{ code?: string }>(req);
    const code = (body?.code || '').trim();
    if (!/^\d{6}$/.test(code)) {
      return jsonResponse({ error: 'Please enter the 6-digit verification code sent to your email.' }, 400);
    }

    const verRow = await env.DB.prepare(
      'SELECT * FROM email_verifications WHERE user_id = ? AND used = 0 ORDER BY created_at DESC LIMIT 1'
    )
      .bind(user.id)
      .first<{
        id: string;
        user_id: string;
        code_hash: string;
        attempts: number;
        used: number;
        expires_at: string;
      }>();

    if (!verRow) {
      return jsonResponse({ error: 'No active verification code found. Please request a new code.' }, 400);
    }

    const expiryMs = Date.parse(verRow.expires_at);
    if (!Number.isFinite(expiryMs) || expiryMs <= Date.now()) {
      await env.DB.prepare('UPDATE email_verifications SET used = 1 WHERE id = ?').bind(verRow.id).run();
      return jsonResponse({ error: 'Verification code has expired. Please request a new code.' }, 400);
    }

    if (verRow.attempts >= 5) {
      await env.DB.prepare('UPDATE email_verifications SET used = 1 WHERE id = ?').bind(verRow.id).run();
      return jsonResponse({ error: 'Too many incorrect attempts. Please request a new verification code.' }, 429);
    }

    const expectedHash = await sha256Hex(`${verRow.id}:${code}`);
    if (!safeEqual(expectedHash, verRow.code_hash)) {
      const nextAttempts = verRow.attempts + 1;
      await env.DB.prepare('UPDATE email_verifications SET attempts = ?, used = ? WHERE id = ?')
        .bind(nextAttempts, nextAttempts >= 5 ? 1 : 0, verRow.id)
        .run();
      return jsonResponse({ error: 'Invalid verification code.' }, 400);
    }

    const consumeRes = await env.DB.prepare('UPDATE email_verifications SET used = 1 WHERE id = ? AND used = 0')
      .bind(verRow.id)
      .run();
    if ((consumeRes.meta?.changes ?? 0) === 0) {
      return jsonResponse({ error: 'This verification code has already been used.' }, 400);
    }

    await env.DB.prepare('UPDATE email_verifications SET used = 1 WHERE user_id = ?').bind(user.id).run();
    await env.DB.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').bind(user.id).run();

    const updated = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first<UserRow>();
    return jsonResponse({
      ok: true,
      message: 'Email verified! You can now add links to your page.',
      user: updated ? sanitizeUser(updated) : sanitizeUser({ ...user, email_verified: 1 }),
    });
  }

  // Login
  if (method === 'POST' && path === '/api/auth/login') {
    const body = await parseJsonBody<{
      email?: string;
      password?: string;
      fingerprint?: string;
      deviceToken?: string;
    }>(req);
    if (!body) return jsonResponse({ error: 'Invalid JSON payload' }, 400);

    const email = (body.email || '').trim().toLowerCase();
    const password = body.password || '';
    if (!email || !password) {
      return jsonResponse({ error: 'Email and password are required.' }, 400);
    }

    const loginIpHash = await hashIp(extractClientIp(req));
    const loginEmailHash = await sha256Hex(`tap9ja_login_email:${email}`);
    const loginLimit = await checkRateLimit(
      env.DB,
      `login:${loginIpHash || 'anon'}:${loginEmailHash.slice(0, 24)}`,
      15,
      900
    );
    if (!loginLimit.allowed) {
      return jsonResponse(
        { error: 'Too many login attempts. Please wait 15 minutes and try again.' },
        429
      );
    }

    const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first<UserRow>();
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return jsonResponse({ error: 'Invalid email or password.' }, 401);
    }
    if (user.is_blocked === 1) {
      return jsonResponse({ error: 'This account has been suspended. Contact support.' }, 403);
    }

    let secret: string;
    try {
      secret = getJwtSecret(env);
    } catch {
      return jsonResponse({ error: 'Server authentication is temporarily unavailable.' }, 500);
    }

    // Post-register behaviour: detect another account logging in from same device within 1 hour.
    // Always penalize the NEWER account (never locks older established accounts).
    const nowIso = new Date().toISOString();
    const fpHash = await hashDeviceFingerprint(body.fingerprint);
    const dtHash = await hashDeviceToken(body.deviceToken);
    const loginDeviceHash = fpHash || dtHash;

    let workingUser = user;
    if (loginDeviceHash) {
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const olderSameDevice = await env.DB.prepare(
        `SELECT id FROM users
         WHERE id != ?
           AND last_login_device_hash = ?
           AND last_login_at >= ?
           AND created_at < ?
         LIMIT 1`
      )
        .bind(user.id, loginDeviceHash, oneHourAgo, user.created_at)
        .first<{ id: string }>();

      if (olderSameDevice) {
        const existingEvent = await env.DB.prepare(
          'SELECT id FROM abuse_events WHERE user_id = ? AND reason = ? LIMIT 1'
        )
          .bind(user.id, 'same_device_login_1h')
          .first<{ id: string }>();

        if (!existingEvent) {
          const updatedAbuse = await recordAbuseDelta(env.DB, {
            userId: user.id,
            currentScore: Number(user.abuse_score ?? 0),
            currentReasonsJson: user.abuse_reasons || '[]',
            eventType: 'login_check',
            scoreDelta: 60,
            reason: 'same_device_login_1h',
            forceRestricted: true,
          });
          workingUser = {
            ...workingUser,
            abuse_score: updatedAbuse.abuseScore,
            account_status: updatedAbuse.accountStatus,
            abuse_reasons: JSON.stringify(updatedAbuse.abuseReasons),
          };
        }
      }

      await env.DB.prepare('UPDATE users SET last_login_at = ?, last_login_device_hash = ? WHERE id = ?')
        .bind(nowIso, loginDeviceHash, user.id)
        .run();
      workingUser = { ...workingUser, last_login_at: nowIso, last_login_device_hash: loginDeviceHash };
    } else {
      await env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(nowIso, user.id).run();
      workingUser = { ...workingUser, last_login_at: nowIso };
    }

    const synced = await syncUserProStatus(env.DB, workingUser);
    const token = await signJwt({ sub: synced.id, role: 'user', email: synced.email, username: synced.username }, secret);
    return jsonResponse({ token, user: sanitizeUser(synced) });
  }

  // Forgot Password (self-service email security code via Resend)
  if (method === 'POST' && path === '/api/auth/forgot-password') {
    const resendKey = (env.RESEND_API_KEY || '').trim();
    if (!resendKey) {
      return jsonResponse({ error: 'Password reset email service is not configured yet.' }, 500);
    }

    const body = await parseJsonBody<{ email?: string }>(req);
    const email = (body?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResponse({ error: 'Please enter a valid email address.' }, 400);
    }

    const genericSuccess = {
      ok: true,
      message: 'If an account exists for that email, we sent a 6-digit security code and reset link.',
    };

    // Rate-limit per email (60s cooldown & max 3 requests per 15 mins) before revealing anything
    const fifteenMinsAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const rateRow = await env.DB.prepare(
      'SELECT COUNT(*) as cnt, MAX(created_at) as last_created FROM password_resets WHERE email = ? AND created_at > ?'
    )
      .bind(email, fifteenMinsAgo)
      .first<{ cnt: number; last_created: string | null }>();

    if ((rateRow?.cnt ?? 0) >= 3) {
      return jsonResponse(genericSuccess);
    }
    if (rateRow?.last_created && Date.now() - Date.parse(rateRow.last_created) < 60 * 1000) {
      return jsonResponse(genericSuccess);
    }

    const user = await env.DB.prepare('SELECT id, email, name, is_blocked FROM users WHERE email = ?')
      .bind(email)
      .first<{ id: string; email: string; name: string; is_blocked: number }>();

    if (!user || user.is_blocked === 1) {
      return jsonResponse(genericSuccess);
    }

    // Invalidate any prior unused reset codes for this user
    await env.DB.prepare('UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0')
      .bind(user.id)
      .run();

    const resetId = generateId();
    const code = generateResetCode();
    const codeHash = await sha256Hex(`${resetId}:${code}`);
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    await env.DB.prepare(
      `INSERT INTO password_resets (id, user_id, email, code_hash, attempts, used, expires_at, created_at)
       VALUES (?, ?, ?, ?, 0, 0, ?, ?)`
    )
      .bind(resetId, user.id, user.email, codeHash, expiresAt, nowIso)
      .run();

    const rawAppUrl = (env.APP_URL || '').trim();
    const baseOrigin =
      rawAppUrl && /^https?:\/\//i.test(rawAppUrl) ? rawAppUrl.replace(/\/+$/, '') : new URL(req.url).origin;
    const resetUrl = `${baseOrigin}/reset-password?email=${encodeURIComponent(user.email)}`;

    const rawFrom = (env.RESEND_FROM_EMAIL || 'nkemjika@tap9ja.com.ng').trim() || 'nkemjika@tap9ja.com.ng';
    const fromHeader = rawFrom.includes('<') ? rawFrom : `TAP9JA <${rawFrom}>`;

    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromHeader,
        to: [user.email],
        subject: `Your TAP9JA password reset code: ${code}`,
        html: buildPasswordResetEmailHtml({ name: user.name, code, resetUrl }),
        text: `Hi ${user.name},\n\nYour TAP9JA password reset security code is: ${code}\n\nReset your password here: ${resetUrl}\n\nThis code expires in 15 minutes and can only be used once.\n\nIf you did not request this, you can safely ignore this email.`,
      }),
    });

    if (!resendRes.ok) {
      const errText = await resendRes.text().catch(() => '');
      console.error('Resend API error:', resendRes.status, errText);
      await logSystemError(env.DB, {
        source: 'email',
        severity: 'error',
        message: `Resend password reset email failed (${resendRes.status})`,
        path: '/api/auth/forgot-password',
        context: { status: resendRes.status, detail: errText.slice(0, 180) },
      });
      await env.DB.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').bind(resetId).run();
      return jsonResponse({ error: 'Failed to deliver reset email. Please try again in a moment.' }, 502);
    }

    return jsonResponse(genericSuccess);
  }

  // Reset Password (one-time code verification + PBKDF2 password update)
  if (method === 'POST' && path === '/api/auth/reset-password') {
    const body = await parseJsonBody<{
      email?: string;
      code?: string;
      newPassword?: string;
      confirmPassword?: string;
    }>(req);
    if (!body) return jsonResponse({ error: 'Invalid JSON payload' }, 400);

    const email = (body.email || '').trim().toLowerCase();
    const code = (body.code || '').trim();
    const newPassword = body.newPassword || '';
    const confirmPassword = body.confirmPassword;

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResponse({ error: 'Please enter a valid email address.' }, 400);
    }
    if (!/^\d{6}$/.test(code)) {
      return jsonResponse({ error: 'Please enter the 6-digit security code from your email.' }, 400);
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      return jsonResponse({ error: 'New password must be between 6 and 128 characters.' }, 400);
    }
    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      return jsonResponse({ error: 'Passwords do not match.' }, 400);
    }

    const resetRow = await env.DB.prepare(
      'SELECT * FROM password_resets WHERE email = ? AND used = 0 ORDER BY created_at DESC LIMIT 1'
    )
      .bind(email)
      .first<{
        id: string;
        user_id: string;
        email: string;
        code_hash: string;
        attempts: number;
        used: number;
        expires_at: string;
      }>();

    if (!resetRow) {
      return jsonResponse({ error: 'Invalid or expired security code.' }, 400);
    }

    const expiryMs = Date.parse(resetRow.expires_at);
    if (!Number.isFinite(expiryMs) || expiryMs <= Date.now()) {
      await env.DB.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').bind(resetRow.id).run();
      return jsonResponse({ error: 'Security code has expired. Please request a new one.' }, 400);
    }

    if (resetRow.attempts >= 5) {
      await env.DB.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').bind(resetRow.id).run();
      return jsonResponse({ error: 'Too many incorrect attempts. Please request a new security code.' }, 429);
    }

    const expectedHash = await sha256Hex(`${resetRow.id}:${code}`);
    if (!safeEqual(expectedHash, resetRow.code_hash)) {
      const nextAttempts = resetRow.attempts + 1;
      await env.DB.prepare('UPDATE password_resets SET attempts = ?, used = ? WHERE id = ?')
        .bind(nextAttempts, nextAttempts >= 5 ? 1 : 0, resetRow.id)
        .run();
      return jsonResponse({ error: 'Invalid or expired security code.' }, 400);
    }

    const user = await env.DB.prepare('SELECT id, is_blocked FROM users WHERE id = ?')
      .bind(resetRow.user_id)
      .first<{ id: string; is_blocked: number }>();
    if (!user || user.is_blocked === 1) {
      return jsonResponse({ error: 'Invalid or expired security code.' }, 400);
    }

    // Atomically consume the one-time code before updating password
    const consumeRes = await env.DB.prepare('UPDATE password_resets SET used = 1 WHERE id = ? AND used = 0')
      .bind(resetRow.id)
      .run();
    if ((consumeRes.meta?.changes ?? 0) === 0) {
      return jsonResponse({ error: 'This security code has already been used.' }, 400);
    }
    await env.DB.prepare('UPDATE password_resets SET used = 1 WHERE user_id = ?').bind(user.id).run();

    const newHash = await hashPassword(newPassword);
    await env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(newHash, user.id).run();

    return jsonResponse({
      ok: true,
      message: 'Your password has been reset. You can now log in with your new password.',
    });
  }

  // Current authenticated user + links + plan expiry notices
  if (method === 'GET' && path === '/api/me') {
    let user: UserRow | null = null;
    try {
      user = await getAuthUser(req, env);
    } catch {
      return jsonResponse({ error: 'Server authentication is not configured.' }, 500);
    }
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    const linksRes = await env.DB.prepare(
      'SELECT * FROM links WHERE user_id = ? ORDER BY position ASC, created_at ASC'
    )
      .bind(user.id)
      .all<LinkRow>();

    const activePro = isProActive(user.is_pro, user.pro_expires_at);
    const activeLinksCount = linksRes.results.filter((l) => Number(l.is_active) === 1).length;
    const prodAgg = await env.DB.prepare(
      'SELECT COUNT(*) as total FROM products WHERE user_id = ? AND is_active = 1'
    )
      .bind(user.id)
      .first<{ total: number }>();
    const activeProductsCount = Number(prodAgg?.total ?? 0);
    const hadExpiredPro = Boolean(!activePro && user.pro_expires_at);
    const hiddenLinksCount = !activePro ? Math.max(0, activeLinksCount - 5) : 0;
    const hiddenProductsCount = !activePro ? Math.max(0, activeProductsCount - 3) : 0;
    const revertedTheme = Boolean(!activePro && isPremiumTheme(user.theme));

    return jsonResponse({
      user: sanitizeUser(user),
      links: linksRes.results.map((l) => ({
        ...l,
        is_active: Boolean(l.is_active),
      })),
      planNotice: {
        hadExpiredPro,
        hiddenLinksCount,
        hiddenProductsCount,
        revertedTheme,
      },
    });
  }

  // Public Broadcast Announcement (read-only banner for creator dashboards)
  if (method === 'GET' && path === '/api/announcement') {
    const enabledRow = await env.DB.prepare(
      "SELECT value, updated_at FROM app_settings WHERE key = 'announcement_enabled'"
    ).first<{ value: string; updated_at: string }>();
    const msgRow = await env.DB.prepare(
      "SELECT value, updated_at FROM app_settings WHERE key = 'announcement_message'"
    ).first<{ value: string; updated_at: string }>();
    const toneRow = await env.DB.prepare(
      "SELECT value FROM app_settings WHERE key = 'announcement_tone'"
    ).first<{ value: string }>();

    const rawTone = toneRow?.value || 'info';
    const tone: 'info' | 'success' | 'warning' =
      rawTone === 'success' || rawTone === 'warning' ? rawTone : 'info';

    return jsonResponse({
      enabled: enabledRow?.value === '1' || enabledRow?.value === 'true',
      message: msgRow?.value || '',
      tone,
      updatedAt: msgRow?.updated_at || enabledRow?.updated_at || null,
    });
  }

  // Change own password (requires current password verified via PBKDF2)
  if (method === 'POST' && path === '/api/auth/change-password') {
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    const ipHash = await hashIp(extractClientIp(req));
    const cpLimit = await checkRateLimit(env.DB, `change_pw:${ipHash}:${user.id}`, 10, 900);
    if (!cpLimit.allowed) {
      return jsonResponse({ error: 'Too many password change attempts. Please wait a few minutes.' }, 429);
    }

    const body = await parseJsonBody<{
      currentPassword?: string;
      newPassword?: string;
      confirmPassword?: string;
    }>(req);
    if (!body) return jsonResponse({ error: 'Invalid JSON payload' }, 400);

    const currentPassword = body.currentPassword || '';
    const newPassword = body.newPassword || '';
    const confirmPassword = body.confirmPassword || '';

    if (!currentPassword) {
      return jsonResponse({ error: 'Please enter your current password.' }, 400);
    }
    if (newPassword.length < 8) {
      return jsonResponse({ error: 'New password must be at least 8 characters long.' }, 400);
    }
    if (newPassword !== confirmPassword) {
      return jsonResponse({ error: 'New passwords do not match.' }, 400);
    }
    if (newPassword === currentPassword) {
      return jsonResponse({ error: 'New password must be different from your current password.' }, 400);
    }

    const validCurrent = await verifyPassword(currentPassword, user.password_hash);
    if (!validCurrent) {
      return jsonResponse({ error: 'Current password is incorrect.' }, 400);
    }

    const nextHash = await hashPassword(newPassword);
    await env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(nextHash, user.id).run();
    await env.DB.prepare('UPDATE password_resets SET used = 1 WHERE user_id = ?').bind(user.id).run();

    return jsonResponse({ ok: true, message: 'Password updated successfully.' });
  }

  // Delete own account (requires password confirmation; keeps device_tokens & accounting history)
  if (method === 'DELETE' && path === '/api/account') {
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    const ipHash = await hashIp(extractClientIp(req));
    const delLimit = await checkRateLimit(env.DB, `delete_acct:${ipHash}:${user.id}`, 8, 900);
    if (!delLimit.allowed) {
      return jsonResponse({ error: 'Too many attempts. Please wait a few minutes and try again.' }, 429);
    }

    const body = await parseJsonBody<{ password?: string }>(req);
    const password = body?.password || '';
    if (!password) {
      return jsonResponse({ error: 'Please enter your current password to confirm account deletion.' }, 400);
    }

    const validPassword = await verifyPassword(password, user.password_hash);
    if (!validPassword) {
      return jsonResponse({ error: 'Password is incorrect. Account was not deleted.' }, 403);
    }

    const userId = user.id;
    await env.DB.prepare('DELETE FROM links WHERE user_id = ?').bind(userId).run();
    await env.DB.prepare('DELETE FROM products WHERE user_id = ?').bind(userId).run();
    await env.DB.prepare('DELETE FROM notifications WHERE user_id = ?').bind(userId).run();
    await env.DB.prepare('DELETE FROM page_views WHERE user_id = ?').bind(userId).run();
    await env.DB.prepare('DELETE FROM link_clicks WHERE user_id = ?').bind(userId).run();
    await env.DB.prepare('DELETE FROM password_resets WHERE user_id = ?').bind(userId).run();
    await env.DB.prepare('DELETE FROM email_verifications WHERE user_id = ?').bind(userId).run();
    await env.DB.prepare('DELETE FROM abuse_events WHERE user_id = ?').bind(userId).run();
    // Keep device_tokens and accounting tables (tips, product_sales, pro_payments, payouts) intact
    await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId).run();

    return jsonResponse({ deleted: true });
  }

  // Authenticated user's Pro payment history
  if (method === 'GET' && path === '/api/pro/history') {
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    const rowsRes = await env.DB.prepare(
      `SELECT id, amount_kobo, paystack_reference, expires_at, created_at
       FROM pro_payments
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 100`
    )
      .bind(user.id)
      .all<{
        id: string;
        amount_kobo: number;
        paystack_reference: string;
        expires_at: string;
        created_at: string;
      }>();

    return jsonResponse({
      payments: (rowsRes.results || []).map((p) => ({
        id: p.id,
        amount_kobo: Number(p.amount_kobo),
        paystack_reference: p.paystack_reference,
        expires_at: p.expires_at,
        created_at: p.created_at,
      })),
    });
  }

  // Authenticated user's notifications
  if (method === 'GET' && path === '/api/notifications') {
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    const rowsRes = await env.DB.prepare(
      `SELECT id, kind, title, message, is_read, created_at
       FROM notifications
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 50`
    )
      .bind(user.id)
      .all<{
        id: string;
        kind: string;
        title: string;
        message: string;
        is_read: number;
        created_at: string;
      }>();

    const notifications = (rowsRes.results || []).map((n) => ({
      id: n.id,
      kind: (['tip', 'sale', 'payout', 'pro', 'info'].includes(n.kind) ? n.kind : 'info') as
        | 'tip'
        | 'sale'
        | 'payout'
        | 'pro'
        | 'info',
      title: n.title,
      message: n.message,
      is_read: Number(n.is_read) === 1,
      created_at: n.created_at,
    }));
    const unreadCount = notifications.filter((n) => !n.is_read).length;

    return jsonResponse({ notifications, unreadCount });
  }

  // Mark caller's notifications as read
  if (method === 'POST' && path === '/api/notifications/mark-read') {
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    const body = await parseJsonBody<{ ids?: string[] }>(req);
    if (body?.ids && Array.isArray(body.ids) && body.ids.length > 0) {
      for (const id of body.ids.slice(0, 100)) {
        if (typeof id === 'string' && id.trim()) {
          await env.DB.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?')
            .bind(id.trim(), user.id)
            .run();
        }
      }
    } else {
      await env.DB.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0')
        .bind(user.id)
        .run();
    }

    return jsonResponse({ ok: true });
  }

  // Update creator profile
  if (method === 'PUT' && path === '/api/profile') {
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    const body = await parseJsonBody<{
      name?: string;
      bio?: string;
      avatar_url?: string;
      youtube_url?: string;
      spotify_url?: string;
      whatsapp_number?: string;
      theme?: string;
      bank_code?: string;
      account_number?: string;
      account_name?: string;
      tips_enabled?: boolean;
      min_tip_ngn?: number | string;
    }>(req);
    if (!body) return jsonResponse({ error: 'Invalid JSON payload' }, 400);

    const name = (body.name ?? user.name).trim();
    if (name.length < 2) return jsonResponse({ error: 'Display name must be at least 2 characters.' }, 400);

    const bio = (body.bio ?? user.bio).trim().slice(0, 300);
    const avatarUrl = (body.avatar_url ?? user.avatar_url).trim();
    if (avatarUrl && !isValidHttpUrl(avatarUrl)) {
      return jsonResponse(
        { error: 'Profile picture must be a valid image URL (e.g. from imgbb.com or Instagram).' },
        400
      );
    }

    const youtubeUrl = (body.youtube_url ?? user.youtube_url).trim();
    const spotifyUrl = (body.spotify_url ?? user.spotify_url).trim();
    const whatsappNumber = (body.whatsapp_number ?? user.whatsapp_number).trim();

    const activePro = isProActive(user.is_pro, user.pro_expires_at);
    let targetTheme: ThemeId;
    if (body.theme !== undefined) {
      const requested = String(body.theme).trim();
      const mapped = normalizeThemeKey(requested);
      const isRecognized =
        requested in THEMES ||
        ['light', 'dark', 'naija_green', 'purple_hustle', 'sunset'].includes(requested);
      if (!isRecognized) return jsonResponse({ error: 'Invalid theme selected.' }, 400);
      if (THEMES[mapped].proOnly && !activePro) {
        return jsonResponse(
          {
            error:
              'This premium theme makes you sell 3 times more — Upgrade to Pro ₦1,000 for 30 days to unlock all 5 beautiful themes.',
          },
          403
        );
      }
      targetTheme = mapped;
    } else {
      targetTheme = resolveThemeId(user.theme, activePro);
    }

    const bankCode = (body.bank_code ?? user.bank_code).trim();
    const bankMatch = NIGERIAN_BANKS.find((b) => b.code === bankCode);
    const bankName = bankMatch ? bankMatch.name : bankCode ? user.bank_name : '';
    const accountNumber = (body.account_number ?? user.account_number).trim();
    const accountName = (body.account_name ?? user.account_name).trim();

    if (accountNumber && !/^\d{10}$/.test(accountNumber)) {
      return jsonResponse({ error: 'Nigerian bank account number must be 10 digits.' }, 400);
    }

    const tipsEnabled =
      body.tips_enabled !== undefined ? (body.tips_enabled ? 1 : 0) : Number(user.tips_enabled ?? 1) === 1 ? 1 : 0;
    let minTipNgn = Math.max(100, Math.round(Number(user.min_tip_ngn ?? 100)));
    if (body.min_tip_ngn !== undefined) {
      const parsedMin = Number(body.min_tip_ngn);
      if (!Number.isFinite(parsedMin) || parsedMin < 100 || parsedMin > 1000000) {
        return jsonResponse({ error: 'Minimum tip amount must be between ₦100 and ₦1,000,000.' }, 400);
      }
      minTipNgn = Math.round(parsedMin);
    }

    await env.DB.prepare(
      `UPDATE users SET
        name = ?, bio = ?, avatar_url = ?, youtube_url = ?, spotify_url = ?,
        whatsapp_number = ?, theme = ?, bank_code = ?, bank_name = ?,
        account_number = ?, account_name = ?, tips_enabled = ?, min_tip_ngn = ?
       WHERE id = ?`
    )
      .bind(
        name,
        bio,
        avatarUrl,
        youtubeUrl,
        spotifyUrl,
        whatsappNumber,
        targetTheme,
        bankCode,
        bankName,
        accountNumber,
        accountName,
        tipsEnabled,
        minTipNgn,
        user.id
      )
      .run();

    const updated = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first<UserRow>();
    return jsonResponse({ user: updated ? sanitizeUser(updated) : null });
  }

  // Creator Store Products CRUD (Text / Link only — zero file upload)
  if (method === 'GET' && path === '/api/products') {
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    const activePro = isProActive(user.is_pro, user.pro_expires_at);
    const rowsRes = await env.DB.prepare(
      'SELECT * FROM products WHERE user_id = ? ORDER BY position ASC, created_at ASC'
    )
      .bind(user.id)
      .all<ProductRow>();

    const products = rowsRes.results.map((p) => ({
      id: p.id,
      user_id: p.user_id,
      username: p.username,
      title: p.title,
      description: p.description,
      price_kobo: Number(p.price_kobo),
      product_type: p.product_type as ProductType,
      cover_url: p.cover_url,
      preview_url: p.preview_url || '',
      external_url: p.external_url,
      is_active: Boolean(p.is_active),
      position: Number(p.position ?? 0),
      sales_count: Number(p.sales_count || 0),
      created_at: p.created_at,
      updated_at: p.updated_at,
    }));

    const activeCount = products.filter((p) => p.is_active).length;

    return jsonResponse({
      products,
      activeCount,
      freeLimit: 3,
      isPro: activePro,
    });
  }

  if (method === 'POST' && path === '/api/products') {
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    const body = await parseJsonBody<{
      title?: string;
      description?: string;
      price_ngn?: number | string;
      product_type?: string;
      cover_url?: string;
      preview_url?: string;
      external_url?: string;
    }>(req);
    if (!body) return jsonResponse({ error: 'Invalid JSON payload' }, 400);

    const title = (body.title || '').trim().slice(0, 60);
    const description = (body.description || '').trim().slice(0, 300);
    const priceNgn = Number(body.price_ngn);
    const productType = (body.product_type || '').trim() as ProductType;
    const coverUrl = (body.cover_url || '').trim();
    const rawPreviewUrl = (body.preview_url || '').trim();
    const externalUrl = normalizeLinkUrl(body.external_url || '');

    if (title.length < 2) {
      return jsonResponse({ error: 'Product title must be between 2 and 60 characters.' }, 400);
    }
    if (!Number.isFinite(priceNgn) || priceNgn < 200 || priceNgn > 50000) {
      return jsonResponse({ error: 'Product price must be between ₦200 and ₦50,000.' }, 400);
    }
    if (!(productType in PRODUCT_TYPES)) {
      return jsonResponse({ error: 'Please select a valid product type.' }, 400);
    }
    if (coverUrl && (!isValidHttpUrl(coverUrl) || coverUrl.startsWith('demo:'))) {
      return jsonResponse({ error: 'Cover image must be a valid http/https image URL.' }, 400);
    }
    let previewUrl = '';
    if (rawPreviewUrl) {
      const parsedPreview = parsePreviewEmbed(rawPreviewUrl);
      if (!parsedPreview) {
        return jsonResponse(
          { error: 'Preview Link must be a valid YouTube, Audiomack, Spotify, or Boomplay link (or leave blank).' },
          400
        );
      }
      previewUrl =
        rawPreviewUrl.startsWith('http://') || rawPreviewUrl.startsWith('https://')
          ? rawPreviewUrl
          : `https://${rawPreviewUrl}`;
    }
    if (!externalUrl || (!externalUrl.startsWith('http://') && !externalUrl.startsWith('https://'))) {
      return jsonResponse({ error: 'Please paste a valid http/https delivery link for your product.' }, 400);
    }

    const activePro = isProActive(user.is_pro, user.pro_expires_at);
    if (!activePro) {
      if (Number(user.email_verified ?? 1) === 0) {
        return jsonResponse(
          {
            error: 'Please verify your email address before adding store products.',
            code: 'EMAIL_NOT_VERIFIED',
          },
          403
        );
      }

      const currentScore = Number(user.abuse_score ?? 0);
      const currentStatus = user.account_status || deriveAccountStatus(currentScore);
      if (getFreeLinkLimit(currentStatus, currentScore) === 0) {
        return jsonResponse(
          {
            error:
              'This free account is restricted from adding products due to multi-account protection. Upgrade this account to Pro ₦1,000/month to unlock unlimited products.',
            code: 'ACCOUNT_RESTRICTED',
          },
          403
        );
      }
    }

    const activeCountRow = await env.DB.prepare(
      'SELECT COUNT(*) as total FROM products WHERE user_id = ? AND is_active = 1'
    )
      .bind(user.id)
      .first<{ total: number }>();

    if (!activePro && Number(activeCountRow?.total ?? 0) >= 3) {
      return jsonResponse(
        {
          error: 'Free plan limited to 3 active products — Upgrade to Pro ₦1,000/month for unlimited products.',
          code: 'FREE_PRODUCT_LIMIT_REACHED',
        },
        403
      );
    }

    const id = generateId();
    const priceKobo = Math.round(priceNgn * 100);
    const now = new Date().toISOString();

    const maxProdPosRow = await env.DB.prepare(
      'SELECT COALESCE(MAX(position), -1) as maxPos FROM products WHERE user_id = ?'
    )
      .bind(user.id)
      .first<{ maxPos: number }>();
    const nextPos = Number(maxProdPosRow?.maxPos ?? -1) + 1;

    await env.DB.prepare(
      `INSERT INTO products (
        id, user_id, username, title, description, price_kobo, product_type, cover_url, preview_url, external_url,
        is_active, position, sales_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?, ?)`
    )
      .bind(
        id,
        user.id,
        user.username,
        title,
        description,
        priceKobo,
        productType,
        coverUrl,
        previewUrl,
        externalUrl,
        nextPos,
        now,
        now
      )
      .run();

    const created = await env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first<ProductRow>();
    return jsonResponse(
      {
        product: created
          ? {
              ...created,
              preview_url: created.preview_url || '',
              price_kobo: Number(created.price_kobo),
              is_active: Boolean(created.is_active),
              position: Number(created.position ?? nextPos),
              sales_count: Number(created.sales_count || 0),
            }
          : null,
      },
      201
    );
  }

  // Reorder Store products (must stay before /api/products/:id match)
  if (method === 'PUT' && path === '/api/products/reorder') {
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    const body = await parseJsonBody<{ orderedIds?: string[] }>(req);
    if (!body || !Array.isArray(body.orderedIds)) {
      return jsonResponse({ error: 'orderedIds array is required.' }, 400);
    }

    for (let i = 0; i < body.orderedIds.length; i++) {
      const pid = body.orderedIds[i];
      if (typeof pid !== 'string' || !pid.trim()) continue;
      await env.DB.prepare('UPDATE products SET position = ? WHERE id = ? AND user_id = ?')
        .bind(i, pid, user.id)
        .run();
    }

    const rowsRes = await env.DB.prepare(
      'SELECT * FROM products WHERE user_id = ? ORDER BY position ASC, created_at ASC'
    )
      .bind(user.id)
      .all<ProductRow>();

    return jsonResponse({
      products: rowsRes.results.map((p) => ({
        id: p.id,
        user_id: p.user_id,
        username: p.username,
        title: p.title,
        description: p.description,
        price_kobo: Number(p.price_kobo),
        product_type: p.product_type as ProductType,
        cover_url: p.cover_url,
        preview_url: p.preview_url || '',
        external_url: p.external_url,
        is_active: Boolean(p.is_active),
        position: Number(p.position ?? 0),
        sales_count: Number(p.sales_count || 0),
        created_at: p.created_at,
        updated_at: p.updated_at,
      })),
    });
  }

  const productMatch = path.match(/^\/api\/products\/([^/]+)$/);
  if (productMatch) {
    const productId = productMatch[1];
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    const existing = await env.DB.prepare('SELECT * FROM products WHERE id = ? AND user_id = ?')
      .bind(productId, user.id)
      .first<ProductRow>();
    if (!existing) return jsonResponse({ error: 'Product not found' }, 404);

    if (method === 'PUT') {
      const body = await parseJsonBody<{
        title?: string;
        description?: string;
        price_ngn?: number | string;
        product_type?: string;
        cover_url?: string;
        preview_url?: string;
        external_url?: string;
        is_active?: boolean;
      }>(req);
      if (!body) return jsonResponse({ error: 'Invalid JSON payload' }, 400);

      const title = (body.title ?? existing.title).trim().slice(0, 60);
      const description = (body.description ?? existing.description).trim().slice(0, 300);
      const priceKobo =
        body.price_ngn !== undefined
          ? (() => {
              const p = Number(body.price_ngn);
              if (!Number.isFinite(p) || p < 200 || p > 50000) return -1;
              return Math.round(p * 100);
            })()
          : Number(existing.price_kobo);

      if (title.length < 2) {
        return jsonResponse({ error: 'Product title must be between 2 and 60 characters.' }, 400);
      }
      if (priceKobo < 20000) {
        return jsonResponse({ error: 'Product price must be between ₦200 and ₦50,000.' }, 400);
      }

      const productType = ((body.product_type ?? existing.product_type) as string).trim() as ProductType;
      if (!(productType in PRODUCT_TYPES)) {
        return jsonResponse({ error: 'Please select a valid product type.' }, 400);
      }

      const coverUrl = (body.cover_url ?? existing.cover_url).trim();
      if (coverUrl && (!isValidHttpUrl(coverUrl) || coverUrl.startsWith('demo:'))) {
        return jsonResponse({ error: 'Cover image must be a valid http/https image URL.' }, 400);
      }

      let previewUrl = existing.preview_url || '';
      if (body.preview_url !== undefined) {
        const rawPreviewUrl = body.preview_url.trim();
        if (!rawPreviewUrl) {
          previewUrl = '';
        } else {
          const parsedPreview = parsePreviewEmbed(rawPreviewUrl);
          if (!parsedPreview) {
            return jsonResponse(
              { error: 'Preview Link must be a valid YouTube, Audiomack, Spotify, or Boomplay link (or leave blank).' },
              400
            );
          }
          previewUrl =
            rawPreviewUrl.startsWith('http://') || rawPreviewUrl.startsWith('https://')
              ? rawPreviewUrl
              : `https://${rawPreviewUrl}`;
        }
      }

      const externalUrl =
        body.external_url !== undefined ? normalizeLinkUrl(body.external_url) : existing.external_url;
      if (!externalUrl || (!externalUrl.startsWith('http://') && !externalUrl.startsWith('https://'))) {
        return jsonResponse({ error: 'Please paste a valid http/https delivery link for your product.' }, 400);
      }

      const nextActive = body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active;
      const activePro = isProActive(user.is_pro, user.pro_expires_at);
      if (nextActive === 1 && existing.is_active === 0 && !activePro) {
        const activeCountRow = await env.DB.prepare(
          'SELECT COUNT(*) as total FROM products WHERE user_id = ? AND is_active = 1'
        )
          .bind(user.id)
          .first<{ total: number }>();
        if (Number(activeCountRow?.total ?? 0) >= 3) {
          return jsonResponse(
            {
              error: 'Free plan limited to 3 active products — Upgrade to Pro ₦1,000/month for unlimited products.',
              code: 'FREE_PRODUCT_LIMIT_REACHED',
            },
            403
          );
        }
      }

      const now = new Date().toISOString();
      await env.DB.prepare(
        `UPDATE products SET
          title = ?, description = ?, price_kobo = ?, product_type = ?,
          cover_url = ?, preview_url = ?, external_url = ?, is_active = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
        .bind(title, description, priceKobo, productType, coverUrl, previewUrl, externalUrl, nextActive, now, productId, user.id)
        .run();

      const updated = await env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(productId).first<ProductRow>();
      return jsonResponse({
        product: updated
          ? {
              ...updated,
              preview_url: updated.preview_url || '',
              price_kobo: Number(updated.price_kobo),
              is_active: Boolean(updated.is_active),
              sales_count: Number(updated.sales_count || 0),
            }
          : null,
      });
    }

    if (method === 'DELETE') {
      await env.DB.prepare('DELETE FROM products WHERE id = ? AND user_id = ?').bind(productId, user.id).run();
      return jsonResponse({ deleted: true });
    }
  }

  // Create link (enforces email verification, abuse score limits, post-register checks & per-account Pro on backend!)
  if (method === 'POST' && path === '/api/links') {
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    const body = await parseJsonBody<{ title?: string; url?: string }>(req);
    if (!body) return jsonResponse({ error: 'Invalid JSON payload' }, 400);

    const title = (body.title || '').trim();
    const normalizedUrl = normalizeLinkUrl(body.url || '');
    if (!title || !normalizedUrl) {
      return jsonResponse({ error: 'Both link title and URL are required.' }, 400);
    }

    const activePro = isProActive(user.is_pro, user.pro_expires_at);
    const countRow = await env.DB.prepare('SELECT COUNT(*) as total FROM links WHERE user_id = ?')
      .bind(user.id)
      .first<{ total: number }>();

    if (!activePro) {
      // Rule 3: Email must be verified before adding any link on a free account
      if (Number(user.email_verified ?? 1) === 0) {
        return jsonResponse(
          {
            error: 'Please verify your email address before adding links.',
            code: 'EMAIL_NOT_VERIFIED',
          },
          403
        );
      }

      let currentScore = Number(user.abuse_score ?? 0);
      let currentReasonsJson = user.abuse_reasons || '[]';
      let currentStatus = user.account_status || deriveAccountStatus(currentScore);

      // Already restricted? Block immediately before running duplicate scans
      if (getFreeLinkLimit(currentStatus, currentScore) === 0) {
        return jsonResponse(
          {
            error:
              'This free account is restricted from adding links due to multi-account protection. Upgrade this account to Pro ₦1,000/month to unlock unlimited links.',
            code: 'ACCOUNT_RESTRICTED',
          },
          403
        );
      }

      // Rule 8: Post-register behaviour checks
      const createdAtMs = Date.parse(user.created_at);
      if (Number.isFinite(createdAtMs) && Date.now() - createdAtMs < 2 * 60 * 1000) {
        const fastEvent = await env.DB.prepare(
          'SELECT id FROM abuse_events WHERE user_id = ? AND reason = ? LIMIT 1'
        )
          .bind(user.id, 'fast_link_after_register')
          .first<{ id: string }>();
        if (!fastEvent) {
          const updated = await recordAbuseDelta(env.DB, {
            userId: user.id,
            currentScore,
            currentReasonsJson,
            eventType: 'post_register_link',
            scoreDelta: 20,
            reason: 'fast_link_after_register',
          });
          currentScore = updated.abuseScore;
          currentReasonsJson = JSON.stringify(updated.abuseReasons);
          currentStatus = updated.accountStatus;
        }
      }

      const comparedUrl = normalizeLinkUrlForComparison(normalizedUrl);
      const titleLower = title.toLowerCase();
      const genericTitles = new Set([
        'instagram',
        'whatsapp',
        'youtube',
        'facebook',
        'tiktok',
        'twitter',
        'spotify',
        'audiomack',
        'boomplay',
        'website',
        'my website',
        'follow me',
        'contact me',
        'book now',
        'shop now',
        'stream now',
        'subscribe',
        'join group',
        'whatsapp group',
        'my store',
        'my shop',
      ]);

      const otherLinksRes = await env.DB.prepare(
        `SELECT l.title, l.url, u.fingerprint_hash, u.ip_hash, u.device_token_hash, u.username
         FROM links l
         JOIN users u ON u.id = l.user_id
         WHERE l.user_id != ?
         LIMIT 500`
      )
        .bind(user.id)
        .all<{
          title: string;
          url: string;
          fingerprint_hash: string;
          ip_hash: string;
          device_token_hash: string;
          username: string;
        }>();

      const myBase = normalizeBasePattern(user.username);
      let foundDuplicateUrl = false;
      let foundDuplicateTitleLinked = false;
      let foundDuplicateTitleGlobal = false;

      for (const other of otherLinksRes.results) {
        if (comparedUrl && normalizeLinkUrlForComparison(other.url) === comparedUrl) {
          foundDuplicateUrl = true;
        }
        const otherTitleLower = (other.title || '').trim().toLowerCase();
        if (otherTitleLower && otherTitleLower === titleLower) {
          const otherBase = normalizeBasePattern(other.username);
          const isLinked =
            Boolean(user.fingerprint_hash && other.fingerprint_hash === user.fingerprint_hash) ||
            Boolean(user.ip_hash && other.ip_hash === user.ip_hash) ||
            Boolean(user.device_token_hash && other.device_token_hash === user.device_token_hash) ||
            (myBase.length >= 3 && otherBase.length >= 3 && myBase === otherBase);

          if (titleLower.length >= 4 && isLinked) {
            foundDuplicateTitleLinked = true;
          } else if (titleLower.length >= 8 && !genericTitles.has(titleLower)) {
            foundDuplicateTitleGlobal = true;
          }
        }
      }

      if (foundDuplicateUrl) {
        const updated = await recordAbuseDelta(env.DB, {
          userId: user.id,
          currentScore,
          currentReasonsJson,
          eventType: 'post_register_link',
          scoreDelta: 60,
          reason: 'duplicate_link_url',
          forceRestricted: true,
        });
        currentScore = updated.abuseScore;
        currentReasonsJson = JSON.stringify(updated.abuseReasons);
        currentStatus = updated.accountStatus;
      }

      if (foundDuplicateTitleLinked) {
        const updated = await recordAbuseDelta(env.DB, {
          userId: user.id,
          currentScore,
          currentReasonsJson,
          eventType: 'post_register_link',
          scoreDelta: 60,
          reason: 'duplicate_link_title_linked',
          forceRestricted: true,
        });
        currentScore = updated.abuseScore;
        currentReasonsJson = JSON.stringify(updated.abuseReasons);
        currentStatus = updated.accountStatus;
      } else if (foundDuplicateTitleGlobal) {
        const existingTitleEvt = await env.DB.prepare(
          'SELECT id FROM abuse_events WHERE user_id = ? AND reason = ? LIMIT 1'
        )
          .bind(user.id, 'duplicate_link_title')
          .first<{ id: string }>();
        if (!existingTitleEvt) {
          const updated = await recordAbuseDelta(env.DB, {
            userId: user.id,
            currentScore,
            currentReasonsJson,
            eventType: 'post_register_link',
            scoreDelta: 30,
            reason: 'duplicate_link_title',
          });
          currentScore = updated.abuseScore;
          currentReasonsJson = JSON.stringify(updated.abuseReasons);
          currentStatus = updated.accountStatus;
        }
      }

      const freeLinkLimit = getFreeLinkLimit(currentStatus, currentScore);
      if (freeLinkLimit === 0) {
        return jsonResponse(
          {
            error:
              'This free account is restricted from adding links due to multi-account protection. Upgrade this account to Pro ₦1,000/month to unlock unlimited links.',
            code: 'ACCOUNT_RESTRICTED',
          },
          403
        );
      }
      if ((countRow?.total ?? 0) >= freeLinkLimit) {
        return jsonResponse(
          {
            error:
              freeLinkLimit === 2
                ? 'Free plan limited to 2 links on this account — Upgrade to Pro ₦1,000/month for unlimited links.'
                : 'Free plan limited to 5 links — Upgrade to Pro ₦1,000/month for unlimited links.',
            code: 'FREE_LIMIT_REACHED',
          },
          403
        );
      }
    }

    const maxPosRow = await env.DB.prepare('SELECT COALESCE(MAX(position), -1) as maxPos FROM links WHERE user_id = ?')
      .bind(user.id)
      .first<{ maxPos: number }>();

    const id = generateId();
    const platform = detectPlatform(normalizedUrl);
    const position = (maxPosRow?.maxPos ?? -1) + 1;
    const now = new Date().toISOString();

    await env.DB.prepare(
      `INSERT INTO links (id, user_id, title, url, platform, is_active, position, clicks, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, 0, ?)`
    )
      .bind(id, user.id, title, normalizedUrl, platform, position, now)
      .run();

    const created = await env.DB.prepare('SELECT * FROM links WHERE id = ?').bind(id).first<LinkRow>();
    return jsonResponse({
      link: created ? { ...created, is_active: Boolean(created.is_active) } : null,
    }, 201);
  }

  // Reorder links
  if (method === 'PUT' && path === '/api/links/reorder') {
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    const body = await parseJsonBody<{ orderedIds?: string[] }>(req);
    if (!body || !Array.isArray(body.orderedIds)) {
      return jsonResponse({ error: 'orderedIds array is required.' }, 400);
    }

    for (let i = 0; i < body.orderedIds.length; i++) {
      await env.DB.prepare('UPDATE links SET position = ? WHERE id = ? AND user_id = ?')
        .bind(i, body.orderedIds[i], user.id)
        .run();
    }

    const linksRes = await env.DB.prepare('SELECT * FROM links WHERE user_id = ? ORDER BY position ASC')
      .bind(user.id)
      .all<LinkRow>();

    return jsonResponse({
      links: linksRes.results.map((l) => ({ ...l, is_active: Boolean(l.is_active) })),
    });
  }

  // Update or Delete link by id
  const linkMatch = path.match(/^\/api\/links\/([^/]+)$/);
  if (linkMatch) {
    const linkId = linkMatch[1];
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    const existing = await env.DB.prepare('SELECT * FROM links WHERE id = ? AND user_id = ?')
      .bind(linkId, user.id)
      .first<LinkRow>();
    if (!existing) return jsonResponse({ error: 'Link not found' }, 404);

    if (method === 'PUT') {
      const body = await parseJsonBody<{ title?: string; url?: string; is_active?: boolean }>(req);
      if (!body) return jsonResponse({ error: 'Invalid JSON payload' }, 400);

      const title = (body.title ?? existing.title).trim();
      const nextUrl = body.url !== undefined ? normalizeLinkUrl(body.url) : existing.url;
      if (!title || !nextUrl) return jsonResponse({ error: 'Title and URL cannot be empty.' }, 400);

      const platform = detectPlatform(nextUrl);
      const isActive = body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active;

      await env.DB.prepare('UPDATE links SET title = ?, url = ?, platform = ?, is_active = ? WHERE id = ? AND user_id = ?')
        .bind(title, nextUrl, platform, isActive, linkId, user.id)
        .run();

      const updated = await env.DB.prepare('SELECT * FROM links WHERE id = ?').bind(linkId).first<LinkRow>();
      return jsonResponse({ link: updated ? { ...updated, is_active: Boolean(updated.is_active) } : null });
    }

    if (method === 'DELETE') {
      await env.DB.prepare('DELETE FROM links WHERE id = ? AND user_id = ?').bind(linkId, user.id).run();
      return jsonResponse({ deleted: true });
    }
  }

  // Creator Analytics
  if (method === 'GET' && path === '/api/analytics') {
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    const linksRes = await env.DB.prepare(
      'SELECT id, title, platform, clicks, is_active FROM links WHERE user_id = ? ORDER BY clicks DESC'
    )
      .bind(user.id)
      .all<{ id: string; title: string; platform: string; clicks: number; is_active: number }>();

    const totalClicks = linksRes.results.reduce((sum, l) => sum + (Number(l.clicks) || 0), 0);

    const tipsAgg = await env.DB.prepare(
      'SELECT COALESCE(SUM(amount_kobo), 0) as gross_kobo, COUNT(*) as tip_count FROM tips WHERE to_user_id = ?'
    )
      .bind(user.id)
      .first<{ gross_kobo: number; tip_count: number }>();

    // Last 7 days views
    const days: string[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
      days.push(d.toISOString().slice(0, 10));
    }

    const viewRows = await env.DB.prepare(
      'SELECT view_date, COUNT(*) as views FROM page_views WHERE user_id = ? AND view_date >= ? GROUP BY view_date'
    )
      .bind(user.id, days[0])
      .all<{ view_date: string; views: number }>();

    const viewMap = new Map(viewRows.results.map((r) => [r.view_date, Number(r.views)]));
    const viewsLast7Days = days.map((date) => ({
      date,
      label: new Date(`${date}T00:00:00Z`).toLocaleDateString('en-NG', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      }),
      views: viewMap.get(date) ?? 0,
    }));

    const recentClicksRes = await env.DB.prepare(
      'SELECT id, link_title, platform, clicked_at FROM link_clicks WHERE user_id = ? ORDER BY clicked_at DESC LIMIT 20'
    )
      .bind(user.id)
      .all<{ id: string; link_title: string; platform: string; clicked_at: string }>();

    return jsonResponse({
      summary: {
        totalViews: user.total_views,
        totalClicks,
        totalTipsGrossKobo: Number(tipsAgg?.gross_kobo ?? 0),
        totalTipsCount: Number(tipsAgg?.tip_count ?? 0),
        pendingBalanceKobo: user.pending_balance_kobo,
        totalEarningsKobo: user.total_earnings_kobo,
      },
      clicksPerLink: linksRes.results.map((l) => ({
        id: l.id,
        title: l.title,
        platform: l.platform,
        clicks: Number(l.clicks) || 0,
      })),
      viewsLast7Days,
      recentClicks: recentClicksRes.results,
    });
  }

  // Creator Unified Earnings (Tips + Digital Store Sales)
  if (method === 'GET' && (path === '/api/tips' || path === '/api/earnings')) {
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    const tipsRes = await env.DB.prepare(
      `SELECT id, from_name, message, amount_kobo, commission_kobo, net_kobo, paystack_reference, created_at
       FROM tips WHERE to_user_id = ? ORDER BY created_at DESC LIMIT 100`
    )
      .bind(user.id)
      .all<{
        id: string;
        from_name: string;
        message: string;
        amount_kobo: number;
        commission_kobo: number;
        net_kobo: number;
        paystack_reference: string;
        created_at: string;
      }>();

    const salesRes = await env.DB.prepare(
      `SELECT id, product_id, product_title, product_type, buyer_email, amount_kobo, commission_kobo, net_kobo, paystack_reference, created_at
       FROM product_sales WHERE seller_id = ? ORDER BY created_at DESC LIMIT 100`
    )
      .bind(user.id)
      .all<{
        id: string;
        product_id: string;
        product_title: string;
        product_type: string;
        buyer_email: string;
        amount_kobo: number;
        commission_kobo: number;
        net_kobo: number;
        paystack_reference: string;
        created_at: string;
      }>();

    const tipAgg = await env.DB.prepare(
      'SELECT COALESCE(SUM(net_kobo), 0) as total_net FROM tips WHERE to_user_id = ?'
    )
      .bind(user.id)
      .first<{ total_net: number }>();

    const storeAgg = await env.DB.prepare(
      'SELECT COALESCE(SUM(net_kobo), 0) as total_net FROM product_sales WHERE seller_id = ?'
    )
      .bind(user.id)
      .first<{ total_net: number }>();

    const payoutsRes = await env.DB.prepare(
      'SELECT id, bank_name, account_number, account_name, amount_kobo, paid_at FROM payouts WHERE user_id = ? ORDER BY paid_at DESC LIMIT 30'
    )
      .bind(user.id)
      .all();

    return jsonResponse({
      pendingBalanceKobo: user.pending_balance_kobo,
      totalEarningsKobo: user.total_earnings_kobo,
      tipEarningsKobo: Number(tipAgg?.total_net ?? 0),
      storeEarningsKobo: Number(storeAgg?.total_net ?? 0),
      payoutRequestedAt: user.payout_requested_at,
      tips: tipsRes.results,
      productSales: salesRes.results.map((s) => ({
        id: s.id,
        product_id: s.product_id,
        product_title: s.product_title,
        product_type: s.product_type,
        buyer_email_masked: maskEmail(s.buyer_email),
        amount_kobo: Number(s.amount_kobo),
        commission_kobo: Number(s.commission_kobo),
        net_kobo: Number(s.net_kobo),
        paystack_reference: s.paystack_reference,
        created_at: s.created_at,
      })),
      payouts: payoutsRes.results,
    });
  }

  // Request Payout
  if (method === 'POST' && path === '/api/payouts/request') {
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    if (user.pending_balance_kobo <= 0) {
      return jsonResponse({ error: 'You have no pending balance available for payout yet.' }, 400);
    }
    if (!user.bank_code || !user.account_number || !user.account_name) {
      return jsonResponse(
        { error: 'Please save your Nigerian bank details in Edit Profile before requesting payout.' },
        400
      );
    }

    const requestedAt = new Date().toISOString();
    await env.DB.prepare('UPDATE users SET payout_requested_at = ? WHERE id = ?').bind(requestedAt, user.id).run();
    return jsonResponse({ payoutRequestedAt: requestedAt });
  }

  // Public Bio Page (/api/public/profile/:username)
  const publicMatch = path.match(/^\/api\/public\/profile\/([^/]+)$/);
  if (method === 'GET' && publicMatch) {
    let username = '';
    try {
      username = decodeURIComponent(publicMatch[1]).trim().toLowerCase();
    } catch {
      return jsonResponse({ error: 'Invalid creator username.' }, 400);
    }
    const isPreview = url.searchParams.get('preview') === '1';

    const rawUser = await env.DB.prepare('SELECT * FROM users WHERE username = ?').bind(username).first<UserRow>();
    if (!rawUser) return jsonResponse({ error: 'Creator page not found' }, 404);
    if (rawUser.is_blocked === 1) return jsonResponse({ error: 'This creator page is unavailable' }, 403);

    const user = await syncUserProStatus(env.DB, rawUser);
    const activePro = isProActive(user.is_pro, user.pro_expires_at);

    let totalViews = user.total_views;
    if (!isPreview) {
      totalViews += 1;
      const nowIso = new Date().toISOString();
      const viewDate = nowIso.slice(0, 10);
      await env.DB.prepare('UPDATE users SET total_views = total_views + 1 WHERE id = ?').bind(user.id).run();
      await env.DB.prepare(
        'INSERT INTO page_views (id, user_id, viewed_at, view_date, referrer) VALUES (?, ?, ?, ?, ?)'
      )
        .bind(generateId(), user.id, nowIso, viewDate, req.headers.get('Referer') || '')
        .run();
    }

    const linksRes = await env.DB.prepare(
      'SELECT id, title, url, platform, position, clicks FROM links WHERE user_id = ? AND is_active = 1 ORDER BY position ASC, created_at ASC'
    )
      .bind(user.id)
      .all<{ id: string; title: string; url: string; platform: string; position: number; clicks: number }>();

    // CRITICAL: NEVER return external_url on public profile endpoint!
    // Enforce Free limits: max 5 links, max 3 oldest active products, 2 ugly free themes, max 1 music embed, watermark visible
    const productsRes = await env.DB.prepare(
      'SELECT id, title, description, price_kobo, product_type, cover_url, preview_url, external_url, sales_count, position, created_at FROM products WHERE user_id = ? AND is_active = 1 ORDER BY position ASC, created_at ASC'
    )
      .bind(user.id)
      .all<{
        id: string;
        title: string;
        description: string;
        price_kobo: number;
        product_type: string;
        cover_url: string;
        preview_url: string;
        external_url: string;
        sales_count: number;
        position: number;
        created_at: string;
      }>();

    const visibleLinks = activePro ? linksRes.results : linksRes.results.slice(0, 5);
    const visibleProducts = activePro ? productsRes.results : productsRes.results.slice(0, 3);
    const effectiveTheme = resolveThemeId(user.theme, activePro);

    const youtubeUrl = user.youtube_url || '';
    const spotifyUrl = activePro ? user.spotify_url || '' : youtubeUrl ? '' : user.spotify_url || '';

    return jsonResponse({
      profile: {
        username: user.username,
        name: user.name,
        bio: user.bio,
        avatar_url: user.avatar_url,
        youtube_url: youtubeUrl,
        spotify_url: spotifyUrl,
        whatsapp_number: user.whatsapp_number,
        theme: effectiveTheme,
        total_views: totalViews,
        is_pro: activePro,
        pro_expires_at: activePro ? user.pro_expires_at : null,
        verified_tick: activePro,
        show_watermark: !activePro,
        tips_enabled: Number(user.tips_enabled ?? 1) === 1,
        min_tip_ngn: Math.max(100, Number(user.min_tip_ngn ?? 100)),
      },
      links: visibleLinks,
      products: visibleProducts.map((p) => ({
        id: p.id,
        title: p.title,
        description: p.description,
        price_kobo: Number(p.price_kobo),
        product_type: p.product_type,
        cover_url: p.cover_url,
        preview_url: p.preview_url || '',
        sales_count: Number(p.sales_count || 0),
        has_delivery_link: Boolean(p.external_url && p.external_url.trim()),
      })),
    });
  }

  // Public Link Click tracking
  if (method === 'POST' && path === '/api/public/click') {
    const clickIpHash = await hashIp(extractClientIp(req));
    const clickLimit = await checkRateLimit(env.DB, `click:${clickIpHash || 'anon'}`, 60, 60);
    if (!clickLimit.allowed) {
      return jsonResponse({ error: 'Too many requests. Please slow down.' }, 429);
    }

    const body = await parseJsonBody<{ linkId?: string; username?: string }>(req);
    if (!body?.linkId) return jsonResponse({ error: 'linkId required' }, 400);

    const link = await env.DB.prepare('SELECT * FROM links WHERE id = ?').bind(body.linkId).first<LinkRow>();
    if (!link) return jsonResponse({ ok: false }, 404);

    await env.DB.prepare('UPDATE links SET clicks = clicks + 1 WHERE id = ?').bind(link.id).run();
    await env.DB.prepare(
      'INSERT INTO link_clicks (id, user_id, link_id, link_title, platform, clicked_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
      .bind(generateId(), link.user_id, link.id, link.title, link.platform, new Date().toISOString())
      .run();

    return jsonResponse({ ok: true });
  }

  // Verify Paystack Tip (Server-Side Anti-Scam Verification)
  if (method === 'POST' && path === '/api/payments/verify-tip') {
    const secretKey = (env.PAYSTACK_SECRET_KEY || '').trim();
    const publicKey = (env.PAYSTACK_PUBLIC_KEY || '').trim();
    if (!secretKey) {
      return jsonResponse({ error: 'Paystack secret key is not configured on the server.' }, 500);
    }
    const pkMode = getPaystackKeyMode(publicKey);
    const skMode = getPaystackKeyMode(secretKey);
    if (pkMode && skMode && pkMode !== skMode) {
      return jsonResponse(
        {
          error: `Paystack key mismatch: Public Key is ${pkMode.toUpperCase()} while Secret Key is ${skMode.toUpperCase()}. Update both keys in Cloudflare Environment Variables.`,
        },
        500
      );
    }

    const body = await parseJsonBody<{
      reference?: string;
      username?: string;
      fromName?: string;
      fromEmail?: string;
      message?: string;
    }>(req);
    if (!body?.reference || !body?.username) {
      return jsonResponse({ error: 'Payment reference and creator username are required.' }, 400);
    }

    const reference = body.reference.trim();
    const username = body.username.trim().toLowerCase();
    const fromName = (body.fromName || 'Anonymous Supporter').trim().slice(0, 80) || 'Anonymous Supporter';
    const fromEmail = (body.fromEmail || '').trim().slice(0, 120);
    const message = (body.message || '').trim().slice(0, 240);

    const creator = await env.DB.prepare('SELECT * FROM users WHERE username = ?').bind(username).first<UserRow>();
    if (!creator || creator.is_blocked === 1) {
      return jsonResponse({ error: 'Creator account not found.' }, 404);
    }

    const existingTip = await env.DB.prepare(
      'SELECT to_user_id, amount_kobo, commission_kobo, net_kobo FROM tips WHERE paystack_reference = ?'
    )
      .bind(reference)
      .first<{ to_user_id: string; amount_kobo: number; commission_kobo: number; net_kobo: number }>();

    if (existingTip) {
      if (existingTip.to_user_id === creator.id) {
        return jsonResponse({
          verified: true,
          amountKobo: Number(existingTip.amount_kobo),
          commissionKobo: Number(existingTip.commission_kobo),
          netKobo: Number(existingTip.net_kobo),
          reference,
          alreadyRecorded: true,
        });
      }
      return jsonResponse({ error: 'This payment reference has already been processed.' }, 409);
    }

    const dupPro = await env.DB.prepare('SELECT id FROM pro_payments WHERE paystack_reference = ?')
      .bind(reference)
      .first();
    if (dupPro) {
      return jsonResponse({ error: 'This payment reference has already been processed.' }, 409);
    }
    const dupSale = await env.DB.prepare('SELECT id FROM product_sales WHERE paystack_reference = ?')
      .bind(reference)
      .first();
    if (dupSale) {
      return jsonResponse({ error: 'This payment reference has already been processed.' }, 409);
    }
    const dupSupport = await env.DB.prepare('SELECT id FROM platform_supports WHERE paystack_reference = ?')
      .bind(reference)
      .first();
    if (dupSupport) {
      return jsonResponse({ error: 'This payment reference has already been processed.' }, 409);
    }

    const verification = await verifyPaystackTransaction(reference, secretKey);
    if (!verification.ok || !verification.amountKobo || verification.amountKobo < 10000) {
      await logSystemError(env.DB, {
        source: 'payment',
        severity: 'error',
        message: verification.error || 'Tip Paystack verification failed (below minimum or unverified)',
        path: '/api/payments/verify-tip',
        context: { reference, creatorUsername: creator.username, amountKobo: verification.amountKobo ?? null },
      });
      return jsonResponse(
        { error: verification.error || 'Could not verify payment with Paystack (minimum ₦100).' },
        400
      );
    }
    const metaType = String(verification.metadata?.type || '').trim();
    const metaUsername = String(verification.metadata?.to_username || '').trim().toLowerCase();
    if ((metaType && metaType !== 'tip') || (metaUsername && metaUsername !== creator.username)) {
      return jsonResponse({ error: 'Payment reference does not match this creator tip.' }, 400);
    }

    const result = await recordVerifiedTip(env.DB, {
      creator,
      reference,
      amountKobo: verification.amountKobo,
      fromName,
      fromEmail,
      message,
    });

    if (result.status === 'conflict') {
      return jsonResponse({ error: 'This payment reference has already been processed.' }, 409);
    }

    return jsonResponse({
      verified: true,
      amountKobo: result.amountKobo,
      commissionKobo: result.commissionKobo,
      netKobo: result.netKobo,
      reference,
      alreadyRecorded: result.status === 'already_credited',
    });
  }

  // Verify Paystack Pro Subscription (₦1,000 / 30 days)
  if (method === 'POST' && path === '/api/payments/verify-pro') {
    const user = await getAuthUser(req, env);
    if (!user) return jsonResponse({ error: 'Unauthorized' }, 401);

    const secretKey = (env.PAYSTACK_SECRET_KEY || '').trim();
    const publicKey = (env.PAYSTACK_PUBLIC_KEY || '').trim();
    if (!secretKey) {
      return jsonResponse({ error: 'Paystack secret key is not configured on the server.' }, 500);
    }
    const pkMode = getPaystackKeyMode(publicKey);
    const skMode = getPaystackKeyMode(secretKey);
    if (pkMode && skMode && pkMode !== skMode) {
      return jsonResponse(
        {
          error: `Paystack key mismatch: Public Key is ${pkMode.toUpperCase()} while Secret Key is ${skMode.toUpperCase()}. Update both keys in Cloudflare Environment Variables.`,
        },
        500
      );
    }

    const body = await parseJsonBody<{ reference?: string }>(req);
    const reference = (body?.reference || '').trim();
    if (!reference) return jsonResponse({ error: 'Payment reference is required.' }, 400);

    const existingPro = await env.DB.prepare('SELECT user_id, expires_at FROM pro_payments WHERE paystack_reference = ?')
      .bind(reference)
      .first<{ user_id: string; expires_at: string }>();
    if (existingPro) {
      if (existingPro.user_id === user.id) {
        return jsonResponse({
          verified: true,
          user: sanitizeUser(user),
          pro_expires_at: existingPro.expires_at,
          alreadyRecorded: true,
        });
      }
      return jsonResponse({ error: 'This payment reference has already been processed.' }, 409);
    }

    const dupTip = await env.DB.prepare('SELECT id FROM tips WHERE paystack_reference = ?').bind(reference).first();
    if (dupTip) {
      return jsonResponse({ error: 'This payment reference has already been processed.' }, 409);
    }
    const dupSale = await env.DB.prepare('SELECT id FROM product_sales WHERE paystack_reference = ?')
      .bind(reference)
      .first();
    if (dupSale) {
      return jsonResponse({ error: 'This payment reference has already been processed.' }, 409);
    }
    const dupSupport = await env.DB.prepare('SELECT id FROM platform_supports WHERE paystack_reference = ?')
      .bind(reference)
      .first();
    if (dupSupport) {
      return jsonResponse({ error: 'This payment reference has already been processed.' }, 409);
    }

    const expectedKobo = proPriceNgn * 100;
    const verification = await verifyPaystackTransaction(reference, secretKey);
    if (!verification.ok || !verification.amountKobo || verification.amountKobo < expectedKobo) {
      await logSystemError(env.DB, {
        source: 'payment',
        severity: 'error',
        message: verification.error || 'Pro subscription Paystack verification failed',
        path: '/api/payments/verify-pro',
        context: { reference, userId: user.id, amountKobo: verification.amountKobo ?? null },
      });
      return jsonResponse(
        { error: verification.error || `Payment amount must be at least ₦${proPriceNgn} for Pro.` },
        400
      );
    }
    const metaType = String(verification.metadata?.type || '').trim();
    const metaUserId = String(verification.metadata?.user_id || '').trim();
    if ((metaType && metaType !== 'pro_subscription') || (metaUserId && metaUserId !== user.id)) {
      return jsonResponse({ error: 'Payment reference does not match this Pro subscription.' }, 400);
    }

    const result = await recordVerifiedPro(env.DB, {
      user,
      reference,
      amountKobo: verification.amountKobo,
    });
    if (result.status === 'conflict') {
      return jsonResponse({ error: 'This payment reference has already been processed.' }, 409);
    }

    return jsonResponse({
      verified: true,
      user: result.user ? sanitizeUser(result.user) : null,
      pro_expires_at: result.expiresAt,
      alreadyRecorded: result.status === 'already_credited',
    });
  }

  // Verify Paystack Digital Store Purchase (Reveals external_url / embed ONLY after confirmed payment)
  if (method === 'POST' && path === '/api/payments/verify-product') {
    const secretKey = (env.PAYSTACK_SECRET_KEY || '').trim();
    const publicKey = (env.PAYSTACK_PUBLIC_KEY || '').trim();
    if (!secretKey) {
      return jsonResponse({ error: 'Paystack secret key is not configured on the server.' }, 500);
    }
    const pkMode = getPaystackKeyMode(publicKey);
    const skMode = getPaystackKeyMode(secretKey);
    if (pkMode && skMode && pkMode !== skMode) {
      return jsonResponse(
        {
          error: `Paystack key mismatch: Public Key is ${pkMode.toUpperCase()} while Secret Key is ${skMode.toUpperCase()}. Update both keys in Cloudflare Environment Variables.`,
        },
        500
      );
    }

    const body = await parseJsonBody<{
      reference?: string;
      productId?: string;
      buyerEmail?: string;
    }>(req);
    const reference = (body?.reference || '').trim();
    const productId = (body?.productId || '').trim();
    const buyerEmail = (body?.buyerEmail || '').trim().slice(0, 120);

    if (!reference || !productId) {
      return jsonResponse({ error: 'Payment reference and productId are required.' }, 400);
    }

    const product = await env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(productId).first<ProductRow>();
    if (!product) {
      return jsonResponse({ error: 'Product not found.' }, 404);
    }
    const seller = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(product.user_id).first<UserRow>();
    if (!seller || seller.is_blocked === 1) {
      return jsonResponse({ error: 'Seller account is unavailable.' }, 404);
    }

    const existingSale = await env.DB.prepare(
      'SELECT product_id, amount_kobo, commission_kobo, net_kobo FROM product_sales WHERE paystack_reference = ?'
    )
      .bind(reference)
      .first<{ product_id: string; amount_kobo: number; commission_kobo: number; net_kobo: number }>();

    if (existingSale) {
      if (existingSale.product_id === product.id) {
        const embed = parseProductEmbed(product.product_type as ProductType, product.external_url);
        return jsonResponse({
          verified: true,
          reference,
          amountKobo: Number(existingSale.amount_kobo),
          commissionKobo: Number(existingSale.commission_kobo),
          netKobo: Number(existingSale.net_kobo),
          alreadyRecorded: true,
          delivery: {
            productId: product.id,
            title: product.title,
            productType: product.product_type,
            externalUrl: product.external_url,
            embed,
          },
        });
      }
      return jsonResponse({ error: 'This payment reference has already been processed.' }, 409);
    }

    const dupTip = await env.DB.prepare('SELECT id FROM tips WHERE paystack_reference = ?').bind(reference).first();
    const dupPro = await env.DB.prepare('SELECT id FROM pro_payments WHERE paystack_reference = ?').bind(reference).first();
    const dupSupport = await env.DB.prepare('SELECT id FROM platform_supports WHERE paystack_reference = ?')
      .bind(reference)
      .first();
    if (dupTip || dupPro || dupSupport) {
      return jsonResponse({ error: 'This payment reference has already been processed.' }, 409);
    }

    const verification = await verifyPaystackTransaction(reference, secretKey);
    if (!verification.ok || !verification.amountKobo || verification.amountKobo < Number(product.price_kobo)) {
      await logSystemError(env.DB, {
        source: 'payment',
        severity: 'error',
        message: verification.error || 'Product purchase Paystack verification failed',
        path: '/api/payments/verify-product',
        context: { reference, productId: product.id, amountKobo: verification.amountKobo ?? null },
      });
      return jsonResponse(
        { error: verification.error || 'Could not verify full product payment with Paystack.' },
        400
      );
    }
    const metaType = String(verification.metadata?.type || '').trim();
    const metaProductId = String(verification.metadata?.product_id || '').trim();
    if ((metaType && metaType !== 'product_sale') || (metaProductId && metaProductId !== product.id)) {
      return jsonResponse({ error: 'Payment reference does not match this product purchase.' }, 400);
    }

    const result = await recordVerifiedProductSale(env.DB, {
      product,
      seller,
      reference,
      amountKobo: verification.amountKobo,
      buyerEmail,
    });

    if (result.status === 'conflict') {
      return jsonResponse({ error: 'This payment reference has already been processed.' }, 409);
    }

    const embed = parseProductEmbed(product.product_type as ProductType, product.external_url);
    return jsonResponse({
      verified: true,
      reference,
      amountKobo: result.amountKobo,
      commissionKobo: result.commissionKobo,
      netKobo: result.netKobo,
      alreadyRecorded: result.status === 'already_credited',
      delivery: {
        productId: product.id,
        title: product.title,
        productType: product.product_type,
        externalUrl: product.external_url,
        embed,
      },
    });
  }

  // Verify Paystack TAP9JA Platform Support (100% goes to Admin Earnings, NOT creator)
  if (method === 'POST' && path === '/api/payments/verify-platform-support') {
    const secretKey = (env.PAYSTACK_SECRET_KEY || '').trim();
    const publicKey = (env.PAYSTACK_PUBLIC_KEY || '').trim();
    if (!secretKey) {
      return jsonResponse({ error: 'Paystack secret key is not configured on the server.' }, 500);
    }
    const pkMode = getPaystackKeyMode(publicKey);
    const skMode = getPaystackKeyMode(secretKey);
    if (pkMode && skMode && pkMode !== skMode) {
      return jsonResponse(
        {
          error: `Paystack key mismatch: Public Key is ${pkMode.toUpperCase()} while Secret Key is ${skMode.toUpperCase()}. Update both keys in Cloudflare Environment Variables.`,
        },
        500
      );
    }

    const body = await parseJsonBody<{
      reference?: string;
      supporterName?: string;
      supporterEmail?: string;
      sourceUsername?: string;
    }>(req);
    const reference = (body?.reference || '').trim();
    if (!reference) {
      return jsonResponse({ error: 'Payment reference is required.' }, 400);
    }

    const supporterName = (body?.supporterName || 'TAP9JA Supporter').trim().slice(0, 80) || 'TAP9JA Supporter';
    const supporterEmail = (body?.supporterEmail || '').trim().toLowerCase().slice(0, 120);
    const sourceUsername = (body?.sourceUsername || '').trim().toLowerCase().slice(0, 50);

    const existing = await env.DB.prepare(
      'SELECT amount_kobo, receipt_sent FROM platform_supports WHERE paystack_reference = ?'
    )
      .bind(reference)
      .first<{ amount_kobo: number; receipt_sent: number }>();

    if (existing) {
      const res = await recordVerifiedPlatformSupport(env.DB, env, {
        reference,
        amountKobo: Number(existing.amount_kobo),
        supporterName,
        supporterEmail,
        sourceUsername,
      });
      return jsonResponse({
        verified: true,
        amountKobo: res.amountKobo,
        reference,
        receiptSent: res.receiptSent,
        alreadyRecorded: true,
      });
    }

    const [dupTip, dupPro, dupSale] = await Promise.all([
      env.DB.prepare('SELECT id FROM tips WHERE paystack_reference = ?').bind(reference).first(),
      env.DB.prepare('SELECT id FROM pro_payments WHERE paystack_reference = ?').bind(reference).first(),
      env.DB.prepare('SELECT id FROM product_sales WHERE paystack_reference = ?').bind(reference).first(),
    ]);
    if (dupTip || dupPro || dupSale) {
      return jsonResponse({ error: 'This payment reference has already been processed.' }, 409);
    }

    const verification = await verifyPaystackTransaction(reference, secretKey);
    if (!verification.ok || !verification.amountKobo || verification.amountKobo < 10000) {
      await logSystemError(env.DB, {
        source: 'payment',
        severity: 'error',
        message: verification.error || 'Platform support Paystack verification failed',
        path: '/api/payments/verify-platform-support',
        context: { reference, amountKobo: verification.amountKobo ?? null },
      });
      return jsonResponse(
        { error: verification.error || 'Could not verify support payment with Paystack (minimum ₦100).' },
        400
      );
    }
    const metaType = String(verification.metadata?.type || '').trim();
    if (metaType && metaType !== 'platform_support') {
      return jsonResponse({ error: 'Payment reference does not match TAP9JA support.' }, 400);
    }

    const finalEmail = supporterEmail || verification.customerEmail || '';
    const result = await recordVerifiedPlatformSupport(env.DB, env, {
      reference,
      amountKobo: verification.amountKobo,
      supporterName,
      supporterEmail: finalEmail,
      sourceUsername,
    });

    if (result.status === 'conflict') {
      return jsonResponse({ error: 'This payment reference has already been processed.' }, 409);
    }

    return jsonResponse({
      verified: true,
      amountKobo: result.amountKobo,
      reference,
      receiptSent: result.receiptSent,
      alreadyRecorded: result.status === 'already_credited',
    });
  }

  // Paystack Webhook (Server-to-Server backup & bank-transfer / mobile fallback)
  if (method === 'POST' && path === '/api/payments/webhook') {
    const secretKey = (env.PAYSTACK_SECRET_KEY || '').trim();
    if (!secretKey) {
      await logSystemError(env.DB, {
        source: 'webhook',
        severity: 'error',
        message: 'Paystack webhook received but PAYSTACK_SECRET_KEY is not configured',
        path: '/api/payments/webhook',
      });
      return jsonResponse({ error: 'Paystack secret key is not configured.' }, 500);
    }

    const rawBody = await req.text();
    const signature = req.headers.get('x-paystack-signature') || '';
    const validSig = await verifyPaystackWebhookSignature(rawBody, signature, secretKey);
    if (!validSig) {
      await logSystemError(env.DB, {
        source: 'webhook',
        severity: 'warning',
        message: 'Invalid Paystack webhook signature rejected',
        path: '/api/payments/webhook',
        context: { hasSignature: Boolean(signature) },
      });
      return jsonResponse({ error: 'Invalid Paystack webhook signature.' }, 401);
    }

    let eventPayload: {
      event?: string;
      data?: {
        status?: string;
        reference?: string;
        amount?: number;
        currency?: string;
        customer?: { email?: string };
        metadata?: unknown;
      };
    } | null = null;
    try {
      eventPayload = JSON.parse(rawBody);
    } catch {
      await logSystemError(env.DB, {
        source: 'webhook',
        severity: 'warning',
        message: 'Invalid JSON body in Paystack webhook',
        path: '/api/payments/webhook',
      });
      return jsonResponse({ error: 'Invalid JSON webhook body' }, 400);
    }

    if (eventPayload?.event !== 'charge.success' || eventPayload.data?.status !== 'success') {
      return jsonResponse({ received: true, ignored: true });
    }

    const tx = eventPayload.data;
    const reference = (tx.reference || '').trim();
    const amountKobo = Number(tx.amount || 0);
    if (!reference || amountKobo <= 0 || (tx.currency && tx.currency !== 'NGN')) {
      return jsonResponse({ received: true, ignored: true });
    }

    let meta: Record<string, unknown> = {};
    if (typeof tx.metadata === 'string') {
      try {
        meta = JSON.parse(tx.metadata) as Record<string, unknown>;
      } catch {
        meta = {};
      }
    } else if (tx.metadata && typeof tx.metadata === 'object') {
      meta = tx.metadata as Record<string, unknown>;
    }

    const metaType = String(meta.type || '').trim();

    if (metaType === 'product_sale' || reference.toLowerCase().startsWith('prod_')) {
      const productId = String(meta.product_id || '').trim();
      if (productId) {
        const product = await env.DB.prepare('SELECT * FROM products WHERE id = ?')
          .bind(productId)
          .first<ProductRow>();
        if (product && amountKobo >= Number(product.price_kobo)) {
          const seller = await env.DB.prepare('SELECT * FROM users WHERE id = ?')
            .bind(product.user_id)
            .first<UserRow>();
          if (seller && seller.is_blocked !== 1) {
            const buyerEmail = String(meta.buyer_email || tx.customer?.email || '').trim().slice(0, 120);
            await recordVerifiedProductSale(env.DB, {
              product,
              seller,
              reference,
              amountKobo,
              buyerEmail,
            });
          }
        }
      }
    } else if (metaType === 'tip' && amountKobo >= 10000) {
      const toUsername = String(meta.to_username || '').trim().toLowerCase();
      if (toUsername) {
        const creator = await env.DB.prepare('SELECT * FROM users WHERE username = ?')
          .bind(toUsername)
          .first<UserRow>();
        if (creator && creator.is_blocked !== 1) {
          const fromName = String(meta.from_name || 'Anonymous Supporter').trim().slice(0, 80) || 'Anonymous Supporter';
          const fromEmail = String(meta.from_email || tx.customer?.email || '').trim().slice(0, 120);
          const message = String(meta.message || '').trim().slice(0, 240);
          await recordVerifiedTip(env.DB, {
            creator,
            reference,
            amountKobo,
            fromName,
            fromEmail,
            message,
          });
        }
      }
    } else if (metaType === 'pro_subscription' && amountKobo >= proPriceNgn * 100) {
      const userId = String(meta.user_id || '').trim();
      const username = String(meta.username || '').trim().toLowerCase();
      let targetUser: UserRow | null = null;
      if (userId) {
        targetUser = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first<UserRow>();
      } else if (username) {
        targetUser = await env.DB.prepare('SELECT * FROM users WHERE username = ?').bind(username).first<UserRow>();
      }
      if (targetUser && targetUser.is_blocked !== 1) {
        await recordVerifiedPro(env.DB, {
          user: targetUser,
          reference,
          amountKobo,
        });
      }
    } else if ((metaType === 'platform_support' || reference.toLowerCase().startsWith('sup_')) && amountKobo >= 10000) {
      const supporterName = String(meta.supporter_name || 'TAP9JA Supporter').trim().slice(0, 80) || 'TAP9JA Supporter';
      const supporterEmail = String(meta.supporter_email || tx.customer?.email || '').trim().toLowerCase().slice(0, 120);
      const sourceUsername = String(meta.source_username || '').trim().toLowerCase().slice(0, 50);
      await recordVerifiedPlatformSupport(env.DB, env, {
        reference,
        amountKobo,
        supporterName,
        supporterEmail,
        sourceUsername,
      });
    }

    return jsonResponse({ received: true });
  }

  // Admin Login
  if (method === 'POST' && path === '/api/admin/login') {
    const adminIpHash = await hashIp(extractClientIp(req));
    const adminLimit = await checkRateLimit(env.DB, `admin_login:${adminIpHash || 'anon'}`, 8, 900);
    if (!adminLimit.allowed) {
      return jsonResponse(
        { error: 'Too many admin login attempts. Please wait 15 minutes and try again.' },
        429
      );
    }

    const adminEmail = (env.OWNER_EMAIL || env.ADMIN_EMAIL || '').trim().toLowerCase();
    const adminPassword = env.ADMIN_PASSWORD || '';
    if (!adminEmail || !adminPassword) {
      return jsonResponse(
        { error: 'Admin login is not configured on the server.' },
        500
      );
    }

    const body = await parseJsonBody<{ email?: string; password?: string }>(req);
    if (!body?.email || !body?.password) {
      return jsonResponse({ error: 'Email and password are required.' }, 400);
    }

    const inputEmail = body.email.trim().toLowerCase();
    if (!safeEqual(inputEmail, adminEmail) || !safeEqual(body.password, adminPassword)) {
      return jsonResponse({ error: 'Invalid admin credentials.' }, 401);
    }

    let secret: string;
    try {
      secret = getJwtSecret(env);
    } catch {
      return jsonResponse({ error: 'Server authentication is temporarily unavailable.' }, 500);
    }

    const token = await signJwt({ sub: 'admin', role: 'admin', email: adminEmail }, secret, 60 * 60 * 12);
    return jsonResponse({ token, email: adminEmail });
  }

  // Admin Protected Routes
  if (path.startsWith('/api/admin/')) {
    let isAdmin = false;
    try {
      isAdmin = await requireAdmin(req, env);
    } catch {
      return jsonResponse({ error: 'Server authentication not configured.' }, 500);
    }
    if (!isAdmin) return jsonResponse({ error: 'Admin authorization required.' }, 401);

    // Admin System Health (booleans only — NEVER exposes secrets, keys, or admin email)
    if (method === 'GET' && path === '/api/admin/health') {
      let dbOk = false;
      let openErrorsCount = 0;
      try {
        await env.DB.prepare('SELECT 1 AS ok').first();
        dbOk = true;
        const openRow = await env.DB.prepare(
          "SELECT COUNT(*) AS cnt FROM error_logs WHERE status = 'open'"
        ).first<{ cnt: number }>();
        openErrorsCount = Number(openRow?.cnt || 0);
      } catch {
        dbOk = false;
      }

      const pk = (env.PAYSTACK_PUBLIC_KEY || '').trim();
      const sk = (env.PAYSTACK_SECRET_KEY || '').trim();
      const pkMode = getPaystackKeyMode(pk);
      const skMode = getPaystackKeyMode(sk);
      const paystackPublicKeyConfigured = Boolean(pk);
      const paystackSecretKeyConfigured = Boolean(sk);
      const paystackKeyModeMatch = Boolean(pkMode && skMode && pkMode === skMode);
      const paystackMode: 'live' | 'test' | 'unknown' | 'unconfigured' = !pk && !sk
        ? 'unconfigured'
        : pkMode || skMode || 'unknown';

      const resendApiKeyConfigured = Boolean((env.RESEND_API_KEY || '').trim());
      const jwtSecretConfigured = Boolean(env.JWT_SECRET && env.JWT_SECRET.trim().length >= 8);
      const adminEmailConfigured = Boolean((env.OWNER_EMAIL || env.ADMIN_EMAIL || '').trim());
      const adminPasswordConfigured = Boolean(env.ADMIN_PASSWORD && env.ADMIN_PASSWORD.length > 0);

      return jsonResponse({
        paystackMode,
        openErrorsCount,
        checks: {
          dbOk,
          paystackPublicKeyConfigured,
          paystackSecretKeyConfigured,
          paystackKeyModeMatch,
          resendApiKeyConfigured,
          jwtSecretConfigured,
          adminEmailConfigured,
          adminPasswordConfigured,
        },
      });
    }

    // Admin Error Logs List (filter by source/status)
    if (method === 'GET' && path === '/api/admin/errors') {
      const sourceParam = (url.searchParams.get('source') || '').trim().toLowerCase();
      const statusParam = (url.searchParams.get('status') || '').trim().toLowerCase();
      const allowedSources = ['frontend', 'api', 'payment', 'webhook', 'email'];
      const allowedStatuses = ['open', 'resolved'];

      const where: string[] = [];
      const binds: string[] = [];
      if (allowedSources.includes(sourceParam)) {
        where.push('source = ?');
        binds.push(sourceParam);
      }
      if (allowedStatuses.includes(statusParam)) {
        where.push('status = ?');
        binds.push(statusParam);
      }

      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
      const listRes = await env.DB.prepare(
        `SELECT id, source, severity, message, path, context_json, status, created_at, resolved_at
         FROM error_logs
         ${whereSql}
         ORDER BY created_at DESC
         LIMIT 200`
      )
        .bind(...binds)
        .all<{
          id: string;
          source: string;
          severity: string;
          message: string;
          path: string;
          context_json: string;
          status: string;
          created_at: string;
          resolved_at: string | null;
        }>();

      const [openRow, resolvedRow] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS cnt FROM error_logs WHERE status = 'open'").first<{ cnt: number }>(),
        env.DB.prepare("SELECT COUNT(*) AS cnt FROM error_logs WHERE status = 'resolved'").first<{ cnt: number }>(),
      ]);

      return jsonResponse({
        errors: listRes.results || [],
        openCount: Number(openRow?.cnt || 0),
        resolvedCount: Number(resolvedRow?.cnt || 0),
      });
    }

    // Admin Toggle Error Resolved / Open
    const toggleErrMatch = path.match(/^\/api\/admin\/errors\/([^/]+)\/toggle-resolve$/);
    if (method === 'POST' && toggleErrMatch) {
      const errId = decodeURIComponent(toggleErrMatch[1]);
      const existing = await env.DB.prepare('SELECT id, status FROM error_logs WHERE id = ?')
        .bind(errId)
        .first<{ id: string; status: string }>();
      if (!existing) {
        return jsonResponse({ error: 'Error log not found.' }, 404);
      }
      const nextStatus = existing.status === 'resolved' ? 'open' : 'resolved';
      const resolvedAt = nextStatus === 'resolved' ? new Date().toISOString() : null;
      await env.DB.prepare('UPDATE error_logs SET status = ?, resolved_at = ? WHERE id = ?')
        .bind(nextStatus, resolvedAt, errId)
        .run();
      return jsonResponse({ id: errId, status: nextStatus, resolved_at: resolvedAt });
    }

    // Admin Clear Resolved Error Logs ONLY (never deletes open logs or any user data)
    if (method === 'DELETE' && path === '/api/admin/errors/clear-resolved') {
      const countRow = await env.DB.prepare(
        "SELECT COUNT(*) AS cnt FROM error_logs WHERE status = 'resolved'"
      ).first<{ cnt: number }>();
      const deleted = Number(countRow?.cnt || 0);
      await env.DB.prepare("DELETE FROM error_logs WHERE status = 'resolved'").run();
      return jsonResponse({ deleted });
    }

    if (method === 'GET' && path === '/api/admin/overview') {
      // Sync all expired pros before reporting stats
      await env.DB.prepare(
        "UPDATE users SET is_pro = 0 WHERE is_pro = 1 AND (pro_expires_at IS NULL OR pro_expires_at <= ?)"
      )
        .bind(new Date().toISOString())
        .run();

      const usersRes = await env.DB.prepare('SELECT * FROM users ORDER BY created_at DESC').all<UserRow>();
      const users = usersRes.results.map((row) => ({
        ...sanitizeUser(row),
        abuse_reasons: parseAbuseReasons(row.abuse_reasons),
      }));

      const tipsRes = await env.DB.prepare('SELECT * FROM tips ORDER BY created_at DESC LIMIT 500').all<{
        id: string;
        to_user_id: string;
        to_username: string;
        from_name: string;
        from_email: string;
        message: string;
        amount_kobo: number;
        commission_kobo: number;
        net_kobo: number;
        paystack_reference: string;
        status: string;
        created_at: string;
      }>();

      const proRes = await env.DB.prepare('SELECT * FROM pro_payments ORDER BY created_at DESC LIMIT 500').all<{
        id: string;
        user_id: string;
        username: string;
        amount_kobo: number;
        paystack_reference: string;
        expires_at: string;
        created_at: string;
      }>();

      const payoutsRes = await env.DB.prepare('SELECT * FROM payouts ORDER BY paid_at DESC LIMIT 200').all();

      const supportAgg = await env.DB.prepare(
        'SELECT COUNT(*) as total_count, COALESCE(SUM(amount_kobo), 0) as total_kobo FROM platform_supports'
      ).first<{ total_count: number; total_kobo: number }>();

      const recentSupportsRes = await env.DB.prepare(
        `SELECT id, supporter_name, supporter_email, source_username, amount_kobo, paystack_reference, receipt_sent, created_at
         FROM platform_supports ORDER BY created_at DESC LIMIT 200`
      ).all<{
        id: string;
        supporter_name: string;
        supporter_email: string;
        source_username: string;
        amount_kobo: number;
        paystack_reference: string;
        receipt_sent: number;
        created_at: string;
      }>();

      const prodAgg = await env.DB.prepare(
        'SELECT COUNT(*) as total_products, COALESCE(SUM(is_active), 0) as active_products FROM products'
      ).first<{ total_products: number; active_products: number }>();

      const salesAgg = await env.DB.prepare(
        'SELECT COUNT(*) as total_sales, COALESCE(SUM(amount_kobo), 0) as total_revenue, COALESCE(SUM(commission_kobo), 0) as total_commission FROM product_sales'
      ).first<{ total_sales: number; total_revenue: number; total_commission: number }>();

      // CRITICAL PRIVACY: Admin sales table uses masked buyer email and NEVER queries/returns external_url!
      const recentSalesRes = await env.DB.prepare(
        `SELECT id, product_id, product_title, product_type, seller_username, buyer_email,
                amount_kobo, commission_kobo, net_kobo, paystack_reference, created_at
         FROM product_sales ORDER BY created_at DESC LIMIT 200`
      ).all<{
        id: string;
        product_id: string;
        product_title: string;
        product_type: string;
        seller_username: string;
        buyer_email: string;
        amount_kobo: number;
        commission_kobo: number;
        net_kobo: number;
        paystack_reference: string;
        created_at: string;
      }>();

      const totalUsers = users.length;
      const proUsers = users.filter((u) => u.is_pro).length;
      const freeUsers = totalUsers - proUsers;
      const totalTipsVolumeKobo = tipsRes.results.reduce((s, t) => s + Number(t.amount_kobo || 0), 0);
      const totalCommissionKobo = tipsRes.results.reduce((s, t) => s + Number(t.commission_kobo || 0), 0);
      const totalPendingPayoutKobo = users.reduce((s, u) => s + Number(u.pending_balance_kobo || 0), 0);
      const totalProRevenueKobo = proRes.results.reduce((s, p) => s + Number(p.amount_kobo || 0), 0);
      const totalPlatformSupportKobo = Number(supportAgg?.total_kobo ?? 0);
      const totalPlatformSupportCount = Number(supportAgg?.total_count ?? 0);

      let freeThemeUsers = 0;
      let premiumThemeUsers = 0;
      const themeCounts: Record<string, number> = {};
      for (const u of users) {
        themeCounts[u.theme] = (themeCounts[u.theme] || 0) + 1;
        if (isPremiumTheme(u.theme)) premiumThemeUsers += 1;
        else freeThemeUsers += 1;
      }

      const payoutQueue = users.filter((u) => u.pending_balance_kobo > 0);

      return jsonResponse({
        stats: {
          totalUsers,
          freeUsers,
          proUsers,
          totalTipsVolumeKobo,
          totalCommissionKobo,
          totalPendingPayoutKobo,
          totalProRevenueKobo,
          totalProPaymentsCount: proRes.results.length,
          totalPlatformSupportKobo,
          totalPlatformSupportCount,
        },
        storeStats: {
          totalProducts: Number(prodAgg?.total_products ?? 0),
          activeProducts: Number(prodAgg?.active_products ?? 0),
          totalSales: Number(salesAgg?.total_sales ?? 0),
          totalStoreRevenueKobo: Number(salesAgg?.total_revenue ?? 0),
          totalStoreCommissionKobo: Number(salesAgg?.total_commission ?? 0),
          freeThemeUsers,
          premiumThemeUsers,
          themeCounts,
        },
        recentProductSales: recentSalesRes.results.map((s) => ({
          id: s.id,
          product_id: s.product_id,
          product_title: s.product_title,
          product_type: s.product_type,
          seller_username: s.seller_username,
          buyer_email_masked: maskEmail(s.buyer_email),
          amount_kobo: Number(s.amount_kobo),
          commission_kobo: Number(s.commission_kobo),
          net_kobo: Number(s.net_kobo),
          paystack_reference: s.paystack_reference,
          created_at: s.created_at,
        })),
        platformSupports: recentSupportsRes.results.map((s) => ({
          id: s.id,
          supporter_name: s.supporter_name,
          supporter_email_masked: maskEmail(s.supporter_email),
          source_username: s.source_username,
          amount_kobo: Number(s.amount_kobo),
          paystack_reference: s.paystack_reference,
          receipt_sent: Boolean(s.receipt_sent),
          created_at: s.created_at,
        })),
        users,
        tips: tipsRes.results,
        proPayments: proRes.results,
        payoutQueue,
        payoutHistory: payoutsRes.results,
      });
    }

    const blockMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/toggle-block$/);
    if (method === 'POST' && blockMatch) {
      const userId = decodeURIComponent(blockMatch[1]);
      const user = await env.DB.prepare('SELECT id, username, is_blocked FROM users WHERE id = ?')
        .bind(userId)
        .first<{ id: string; username: string; is_blocked: number }>();
      if (!user) return jsonResponse({ error: 'User not found' }, 404);
      const nextBlocked = user.is_blocked === 1 ? 0 : 1;
      await env.DB.prepare('UPDATE users SET is_blocked = ? WHERE id = ?').bind(nextBlocked, userId).run();
      await logAdminAction(env.DB, {
        action: nextBlocked === 1 ? 'block_user' : 'unblock_user',
        targetType: 'user',
        targetId: user.id,
        targetLabel: `@${user.username}`,
        details: { is_blocked: Boolean(nextBlocked) },
      });
      return jsonResponse({ is_blocked: Boolean(nextBlocked) });
    }

    // Admin Full User Details (NEVER queries or returns product external_url or raw hashes)
    const userDetailsMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/details$/);
    if (method === 'GET' && userDetailsMatch) {
      const userId = decodeURIComponent(userDetailsMatch[1]);
      const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first<UserRow>();
      if (!target) return jsonResponse({ error: 'User not found' }, 404);

      const [linksRes, productsRes, tipAgg, saleAgg, payoutsRes, eventsAgg] = await Promise.all([
        env.DB.prepare(
          `SELECT id, title, url, platform, is_active, position, clicks, created_at
           FROM links WHERE user_id = ? ORDER BY position ASC, created_at DESC`
        )
          .bind(userId)
          .all<{
            id: string;
            title: string;
            url: string;
            platform: string;
            is_active: number;
            position: number;
            clicks: number;
            created_at: string;
          }>(),
        // CRITICAL PRIVACY: Never select external_url in admin moderation routes!
        env.DB.prepare(
          `SELECT id, title, description, price_kobo, product_type, cover_url, preview_url, is_active, sales_count, created_at, updated_at
           FROM products WHERE user_id = ? ORDER BY created_at DESC`
        )
          .bind(userId)
          .all<{
            id: string;
            title: string;
            description: string;
            price_kobo: number;
            product_type: string;
            cover_url: string;
            preview_url: string;
            is_active: number;
            sales_count: number;
            created_at: string;
            updated_at: string;
          }>(),
        env.DB.prepare(
          'SELECT COUNT(*) as cnt, COALESCE(SUM(net_kobo), 0) as total_net FROM tips WHERE to_user_id = ?'
        )
          .bind(userId)
          .first<{ cnt: number; total_net: number }>(),
        env.DB.prepare(
          'SELECT COUNT(*) as cnt, COALESCE(SUM(net_kobo), 0) as total_net FROM product_sales WHERE seller_id = ?'
        )
          .bind(userId)
          .first<{ cnt: number; total_net: number }>(),
        env.DB.prepare(
          `SELECT id, bank_code, bank_name, account_number, account_name, amount_kobo, paid_at
           FROM payouts WHERE user_id = ? ORDER BY paid_at DESC LIMIT 50`
        )
          .bind(userId)
          .all<{
            id: string;
            bank_code: string;
            bank_name: string;
            account_number: string;
            account_name: string;
            amount_kobo: number;
            paid_at: string;
          }>(),
        env.DB.prepare('SELECT COUNT(*) as cnt FROM abuse_events WHERE user_id = ?')
          .bind(userId)
          .first<{ cnt: number }>(),
      ]);

      const safe = sanitizeUser(target);
      const abuseReasons = parseAbuseReasons(target.abuse_reasons);

      return jsonResponse({
        user: {
          ...safe,
          abuse_reasons: abuseReasons,
        },
        links: (linksRes.results || []).map((l) => ({
          ...l,
          is_active: Boolean(l.is_active),
          clicks: Number(l.clicks || 0),
        })),
        products: (productsRes.results || []).map((p) => ({
          id: p.id,
          title: p.title,
          description: p.description,
          price_kobo: Number(p.price_kobo || 0),
          product_type: p.product_type,
          cover_url: p.cover_url,
          preview_url: p.preview_url,
          is_active: Boolean(p.is_active),
          sales_count: Number(p.sales_count || 0),
          created_at: p.created_at,
          updated_at: p.updated_at,
        })),
        stats: {
          tipsCount: Number(tipAgg?.cnt || 0),
          tipEarningsKobo: Number(tipAgg?.total_net || 0),
          salesCount: Number(saleAgg?.cnt || 0),
          storeEarningsKobo: Number(saleAgg?.total_net || 0),
        },
        payouts: payoutsRes.results || [],
        antiAbuse: {
          email_verified: safe.email_verified,
          abuse_score: safe.abuse_score,
          account_status: safe.account_status,
          abuse_reasons: abuseReasons,
          eventsCount: Number(eventsAgg?.cnt || 0),
        },
      });
    }

    // Admin Grant Pro (1-365 days; extends from current expiry if active, or now if expired/free)
    const grantProMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/grant-pro$/);
    if (method === 'POST' && grantProMatch) {
      const userId = decodeURIComponent(grantProMatch[1]);
      const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first<UserRow>();
      if (!target) return jsonResponse({ error: 'User not found' }, 404);

      const body = await parseJsonBody<{ days?: number }>(req);
      const rawDays = Number(body?.days);
      const days = Math.round(rawDays);
      if (!Number.isFinite(rawDays) || days < 1 || days > 365) {
        return jsonResponse({ error: 'Days must be a whole number between 1 and 365.' }, 400);
      }

      const nowMs = Date.now();
      const currentlyActive = isProActive(target.is_pro, target.pro_expires_at);
      const existingExpiryMs = target.pro_expires_at ? Date.parse(target.pro_expires_at) : NaN;
      const baseMs =
        currentlyActive && Number.isFinite(existingExpiryMs) && existingExpiryMs > nowMs
          ? existingExpiryMs
          : nowMs;
      const nextExpiresAt = new Date(baseMs + days * 24 * 60 * 60 * 1000).toISOString();

      await env.DB.prepare('UPDATE users SET is_pro = 1, pro_expires_at = ? WHERE id = ?')
        .bind(nextExpiresAt, userId)
        .run();

      await createUserNotification(env.DB, {
        userId,
        kind: 'pro',
        title: `Pro granted (+${days} ${days === 1 ? 'day' : 'days'})`,
        message: `Admin activated TAP9JA Pro on your account until ${new Date(nextExpiresAt).toLocaleDateString('en-NG')}.`,
      });

      await logAdminAction(env.DB, {
        action: 'grant_pro',
        targetType: 'user',
        targetId: userId,
        targetLabel: `@${target.username}`,
        details: { days, extendedFromActive: currentlyActive, pro_expires_at: nextExpiresAt },
      });

      return jsonResponse({
        is_pro: true,
        pro_expires_at: nextExpiresAt,
        days,
      });
    }

    // Admin Revoke Pro
    const revokeProMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/revoke-pro$/);
    if (method === 'POST' && revokeProMatch) {
      const userId = decodeURIComponent(revokeProMatch[1]);
      const target = await env.DB.prepare('SELECT id, username FROM users WHERE id = ?')
        .bind(userId)
        .first<{ id: string; username: string }>();
      if (!target) return jsonResponse({ error: 'User not found' }, 404);

      await env.DB.prepare('UPDATE users SET is_pro = 0, pro_expires_at = NULL WHERE id = ?')
        .bind(userId)
        .run();

      await logAdminAction(env.DB, {
        action: 'revoke_pro',
        targetType: 'user',
        targetId: userId,
        targetLabel: `@${target.username}`,
      });

      return jsonResponse({
        is_pro: false,
        pro_expires_at: null,
      });
    }

    // Admin Moderate Link: Hide/Show Toggle
    const toggleLinkMatch = path.match(/^\/api\/admin\/links\/([^/]+)\/toggle$/);
    if (method === 'POST' && toggleLinkMatch) {
      const linkId = decodeURIComponent(toggleLinkMatch[1]);
      const linkRow = await env.DB.prepare('SELECT id, user_id, title, is_active FROM links WHERE id = ?')
        .bind(linkId)
        .first<{ id: string; user_id: string; title: string; is_active: number }>();
      if (!linkRow) return jsonResponse({ error: 'Link not found' }, 404);

      const nextActive = linkRow.is_active === 1 ? 0 : 1;
      await env.DB.prepare('UPDATE links SET is_active = ? WHERE id = ?').bind(nextActive, linkId).run();
      await logAdminAction(env.DB, {
        action: nextActive === 1 ? 'show_link' : 'hide_link',
        targetType: 'link',
        targetId: linkRow.id,
        targetLabel: linkRow.title,
        details: { userId: linkRow.user_id, is_active: Boolean(nextActive) },
      });

      return jsonResponse({ id: linkRow.id, is_active: Boolean(nextActive) });
    }

    // Admin Moderate Link: Delete
    const delLinkMatch = path.match(/^\/api\/admin\/links\/([^/]+)$/);
    if (method === 'DELETE' && delLinkMatch) {
      const linkId = decodeURIComponent(delLinkMatch[1]);
      const linkRow = await env.DB.prepare('SELECT id, user_id, title FROM links WHERE id = ?')
        .bind(linkId)
        .first<{ id: string; user_id: string; title: string }>();
      if (!linkRow) return jsonResponse({ error: 'Link not found' }, 404);

      await env.DB.prepare('DELETE FROM link_clicks WHERE link_id = ?').bind(linkId).run();
      await env.DB.prepare('DELETE FROM links WHERE id = ?').bind(linkId).run();
      await logAdminAction(env.DB, {
        action: 'delete_link',
        targetType: 'link',
        targetId: linkRow.id,
        targetLabel: linkRow.title,
        details: { userId: linkRow.user_id },
      });

      return jsonResponse({ deleted: true });
    }

    // Admin Moderate Product: Hide/Show Toggle (NEVER queries external_url)
    const toggleProdMatch = path.match(/^\/api\/admin\/products\/([^/]+)\/toggle$/);
    if (method === 'POST' && toggleProdMatch) {
      const productId = decodeURIComponent(toggleProdMatch[1]);
      const prodRow = await env.DB.prepare(
        'SELECT id, user_id, username, title, is_active FROM products WHERE id = ?'
      )
        .bind(productId)
        .first<{ id: string; user_id: string; username: string; title: string; is_active: number }>();
      if (!prodRow) return jsonResponse({ error: 'Product not found' }, 404);

      const nextActive = prodRow.is_active === 1 ? 0 : 1;
      await env.DB.prepare('UPDATE products SET is_active = ?, updated_at = ? WHERE id = ?')
        .bind(nextActive, new Date().toISOString(), productId)
        .run();
      await logAdminAction(env.DB, {
        action: nextActive === 1 ? 'show_product' : 'hide_product',
        targetType: 'product',
        targetId: prodRow.id,
        targetLabel: `${prodRow.title} (@${prodRow.username})`,
        details: { userId: prodRow.user_id, is_active: Boolean(nextActive) },
      });

      return jsonResponse({ id: prodRow.id, is_active: Boolean(nextActive) });
    }

    // Admin Moderate Product: Delete (NEVER queries external_url)
    const delProdMatch = path.match(/^\/api\/admin\/products\/([^/]+)$/);
    if (method === 'DELETE' && delProdMatch) {
      const productId = decodeURIComponent(delProdMatch[1]);
      const prodRow = await env.DB.prepare(
        'SELECT id, user_id, username, title FROM products WHERE id = ?'
      )
        .bind(productId)
        .first<{ id: string; user_id: string; username: string; title: string }>();
      if (!prodRow) return jsonResponse({ error: 'Product not found' }, 404);

      await env.DB.prepare('DELETE FROM products WHERE id = ?').bind(productId).run();
      await logAdminAction(env.DB, {
        action: 'delete_product',
        targetType: 'product',
        targetId: prodRow.id,
        targetLabel: `${prodRow.title} (@${prodRow.username})`,
        details: { userId: prodRow.user_id },
      });

      return jsonResponse({ deleted: true });
    }

    // Admin Audit Logs (latest 200 entries)
    if (method === 'GET' && path === '/api/admin/audit-logs') {
      const logsRes = await env.DB.prepare(
        `SELECT id, action, target_type, target_id, target_label, details_json, created_at
         FROM admin_audit_logs
         ORDER BY created_at DESC
         LIMIT 200`
      ).all<{
        id: string;
        action: string;
        target_type: string;
        target_id: string;
        target_label: string;
        details_json: string;
        created_at: string;
      }>();

      return jsonResponse({ logs: logsRes.results || [] });
    }

    // Admin Support & Report Tickets Inbox
    if (method === 'GET' && path === '/api/admin/support-tickets') {
      const statusParam = url.searchParams.get('status') || '';
      const typeParam = url.searchParams.get('type') || '';

      const whereClauses: string[] = [];
      const bindings: unknown[] = [];

      if (statusParam === 'open' || statusParam === 'resolved') {
        whereClauses.push('status = ?');
        bindings.push(statusParam);
      }
      if (['support', 'report_profile', 'payout_help'].includes(typeParam)) {
        whereClauses.push('ticket_type = ?');
        bindings.push(typeParam);
      }

      const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
      const ticketsRes = await env.DB.prepare(
        `SELECT id, ticket_type, name, email, target_username, subject, message, status, admin_note, created_at, resolved_at
         FROM support_tickets
         ${whereSql}
         ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, created_at DESC
         LIMIT 200`
      )
        .bind(...bindings)
        .all<{
          id: string;
          ticket_type: 'support' | 'report_profile' | 'payout_help';
          name: string;
          email: string;
          target_username: string;
          subject: string;
          message: string;
          status: 'open' | 'resolved';
          admin_note: string;
          created_at: string;
          resolved_at: string | null;
        }>();

      const openCountRow = await env.DB.prepare(
        "SELECT COUNT(*) as total FROM support_tickets WHERE status = 'open'"
      ).first<{ total: number }>();

      return jsonResponse({
        tickets: ticketsRes.results || [],
        openCount: Number(openCountRow?.total ?? 0),
      });
    }

    const supportTicketMatch = path.match(/^\/api\/admin\/support-tickets\/([^/]+)$/);
    if (supportTicketMatch) {
      const ticketId = supportTicketMatch[1];

      if (method === 'PUT') {
        const existing = await env.DB.prepare(
          'SELECT id, ticket_type, subject, status, admin_note, resolved_at FROM support_tickets WHERE id = ?'
        )
          .bind(ticketId)
          .first<{
            id: string;
            ticket_type: string;
            subject: string;
            status: 'open' | 'resolved';
            admin_note: string;
            resolved_at: string | null;
          }>();
        if (!existing) return jsonResponse({ error: 'Ticket not found.' }, 404);

        const body = await parseJsonBody<{ status?: string; admin_note?: string }>(req);
        if (!body) return jsonResponse({ error: 'Invalid JSON payload' }, 400);

        let nextStatus: 'open' | 'resolved' = existing.status;
        if (body.status !== undefined) {
          if (body.status !== 'open' && body.status !== 'resolved') {
            return jsonResponse({ error: 'Status must be open or resolved.' }, 400);
          }
          nextStatus = body.status;
        }

        const nextNote =
          body.admin_note !== undefined
            ? typeof body.admin_note === 'string'
              ? body.admin_note.trim().slice(0, 1000)
              : ''
            : existing.admin_note;

        const nextResolvedAt =
          nextStatus === 'resolved'
            ? existing.resolved_at || new Date().toISOString()
            : null;

        await env.DB.prepare(
          'UPDATE support_tickets SET status = ?, admin_note = ?, resolved_at = ? WHERE id = ?'
        )
          .bind(nextStatus, nextNote, nextResolvedAt, ticketId)
          .run();

        await logAdminAction(env.DB, {
          action: nextStatus === existing.status ? 'update_support_ticket_note' : nextStatus === 'resolved' ? 'resolve_support_ticket' : 'reopen_support_ticket',
          targetType: 'support_ticket',
          targetId: ticketId,
          targetLabel: existing.subject.slice(0, 80),
          details: { ticket_type: existing.ticket_type, status: nextStatus, note_length: nextNote.length },
        });

        const updated = await env.DB.prepare(
          `SELECT id, ticket_type, name, email, target_username, subject, message, status, admin_note, created_at, resolved_at
           FROM support_tickets WHERE id = ?`
        )
          .bind(ticketId)
          .first();

        return jsonResponse({ ticket: updated });
      }

      if (method === 'DELETE') {
        const existing = await env.DB.prepare(
          'SELECT id, ticket_type, subject FROM support_tickets WHERE id = ?'
        )
          .bind(ticketId)
          .first<{ id: string; ticket_type: string; subject: string }>();
        if (!existing) return jsonResponse({ error: 'Ticket not found.' }, 404);

        await env.DB.prepare('DELETE FROM support_tickets WHERE id = ?').bind(ticketId).run();

        await logAdminAction(env.DB, {
          action: 'delete_support_ticket',
          targetType: 'support_ticket',
          targetId: ticketId,
          targetLabel: existing.subject.slice(0, 80),
          details: { ticket_type: existing.ticket_type },
        });

        return jsonResponse({ deleted: true });
      }
    }

    // Admin CSV / JSON Export & Pagination (masked emails, NO external_url, NO password/device/IP hashes)
    const exportMatch = path.match(/^\/api\/admin\/export\/(users|tips|sales|pro|supports|payouts)$/);
    if (method === 'GET' && exportMatch) {
      const exportType = exportMatch[1] as 'users' | 'tips' | 'sales' | 'pro' | 'supports' | 'payouts';
      const format = (url.searchParams.get('format') || 'csv').toLowerCase();
      const rawLimit = Number(url.searchParams.get('limit') || (format === 'json' ? 200 : 5000));
      const rawOffset = Number(url.searchParams.get('offset') || 0);
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.round(rawLimit)), 10000) : 5000;
      const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.round(rawOffset)) : 0;
      const dateStr = new Date().toISOString().slice(0, 10);

      const toCsvResponse = (headers: string[], rows: Array<Array<{ v: unknown; num?: boolean }>>) => {
        const csvLines = [
          headers.map((h) => escapeCsvCell(h)).join(','),
          ...rows.map((r) => r.map((cell) => escapeCsvCell(cell.v, Boolean(cell.num))).join(',')),
        ];
        return new Response(csvLines.join('\n'), {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="tap9ja-${exportType}-${dateStr}.csv"`,
            'Cache-Control': 'no-store, no-cache, must-revalidate',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      };

      if (format === 'csv') {
        await logAdminAction(env.DB, {
          action: 'export_csv',
          targetType: exportType,
          targetLabel: `${exportType}.csv`,
          details: { limit, offset },
        });
      }

      if (exportType === 'users') {
        const res = await env.DB.prepare(
          'SELECT * FROM users ORDER BY created_at DESC LIMIT ? OFFSET ?'
        )
          .bind(limit, offset)
          .all<UserRow>();
        const safeUsers = (res.results || []).map((row) => ({
          ...sanitizeUser(row),
          abuse_reasons: parseAbuseReasons(row.abuse_reasons),
        }));
        if (format === 'json') return jsonResponse({ rows: safeUsers });
        return toCsvResponse(
          [
            'username',
            'email',
            'name',
            'plan',
            'pro_expires_at',
            'email_verified',
            'account_status',
            'abuse_score',
            'is_blocked',
            'pending_ngn',
            'total_earnings_ngn',
            'total_views',
            'created_at',
          ],
          safeUsers.map((u) => [
            { v: u.username },
            { v: u.email },
            { v: u.name },
            { v: u.is_pro ? 'Pro' : 'Free' },
            { v: u.pro_expires_at || '' },
            { v: u.email_verified ? 'Yes' : 'No' },
            { v: u.account_status },
            { v: u.abuse_score, num: true },
            { v: u.is_blocked ? 'Yes' : 'No' },
            { v: (Number(u.pending_balance_kobo || 0) / 100).toFixed(2), num: true },
            { v: (Number(u.total_earnings_kobo || 0) / 100).toFixed(2), num: true },
            { v: Number(u.total_views || 0), num: true },
            { v: u.created_at },
          ])
        );
      }

      if (exportType === 'tips') {
        const res = await env.DB.prepare(
          `SELECT id, to_username, from_name, from_email, message, amount_kobo, commission_kobo, net_kobo, paystack_reference, created_at
           FROM tips ORDER BY created_at DESC LIMIT ? OFFSET ?`
        )
          .bind(limit, offset)
          .all<{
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
          }>();
        const rows = (res.results || []).map((t) => ({
          id: t.id,
          to_username: t.to_username,
          from_name: t.from_name,
          from_email_masked: t.from_email ? maskEmail(t.from_email) : '',
          message: t.message,
          amount_kobo: Number(t.amount_kobo || 0),
          commission_kobo: Number(t.commission_kobo || 0),
          net_kobo: Number(t.net_kobo || 0),
          paystack_reference: t.paystack_reference,
          created_at: t.created_at,
        }));
        if (format === 'json') return jsonResponse({ rows });
        return toCsvResponse(
          ['from_name', 'from_email_masked', 'to_username', 'amount_ngn', 'commission_ngn', 'net_ngn', 'reference', 'created_at'],
          rows.map((t) => [
            { v: t.from_name },
            { v: t.from_email_masked },
            { v: t.to_username },
            { v: (t.amount_kobo / 100).toFixed(2), num: true },
            { v: (t.commission_kobo / 100).toFixed(2), num: true },
            { v: (t.net_kobo / 100).toFixed(2), num: true },
            { v: t.paystack_reference },
            { v: t.created_at },
          ])
        );
      }

      if (exportType === 'sales') {
        // CRITICAL PRIVACY: Never query external_url and always mask buyer_email!
        const res = await env.DB.prepare(
          `SELECT id, product_id, product_title, product_type, seller_username, buyer_email,
                  amount_kobo, commission_kobo, net_kobo, paystack_reference, created_at
           FROM product_sales ORDER BY created_at DESC LIMIT ? OFFSET ?`
        )
          .bind(limit, offset)
          .all<{
            id: string;
            product_id: string;
            product_title: string;
            product_type: string;
            seller_username: string;
            buyer_email: string;
            amount_kobo: number;
            commission_kobo: number;
            net_kobo: number;
            paystack_reference: string;
            created_at: string;
          }>();
        const rows = (res.results || []).map((s) => ({
          id: s.id,
          product_id: s.product_id,
          product_title: s.product_title,
          product_type: s.product_type,
          seller_username: s.seller_username,
          buyer_email_masked: maskEmail(s.buyer_email),
          amount_kobo: Number(s.amount_kobo || 0),
          commission_kobo: Number(s.commission_kobo || 0),
          net_kobo: Number(s.net_kobo || 0),
          paystack_reference: s.paystack_reference,
          created_at: s.created_at,
        }));
        if (format === 'json') return jsonResponse({ rows });
        return toCsvResponse(
          ['product_title', 'product_type', 'seller_username', 'buyer_email_masked', 'amount_ngn', 'commission_ngn', 'net_ngn', 'reference', 'created_at'],
          rows.map((s) => [
            { v: s.product_title },
            { v: s.product_type },
            { v: s.seller_username },
            { v: s.buyer_email_masked },
            { v: (s.amount_kobo / 100).toFixed(2), num: true },
            { v: (s.commission_kobo / 100).toFixed(2), num: true },
            { v: (s.net_kobo / 100).toFixed(2), num: true },
            { v: s.paystack_reference },
            { v: s.created_at },
          ])
        );
      }

      if (exportType === 'pro') {
        const res = await env.DB.prepare(
          'SELECT id, user_id, username, amount_kobo, paystack_reference, expires_at, created_at FROM pro_payments ORDER BY created_at DESC LIMIT ? OFFSET ?'
        )
          .bind(limit, offset)
          .all<{
            id: string;
            user_id: string;
            username: string;
            amount_kobo: number;
            paystack_reference: string;
            expires_at: string;
            created_at: string;
          }>();
        const rows = res.results || [];
        if (format === 'json') return jsonResponse({ rows });
        return toCsvResponse(
          ['username', 'amount_ngn', 'reference', 'paid_at', 'expires_at'],
          rows.map((p) => [
            { v: p.username },
            { v: (Number(p.amount_kobo || 0) / 100).toFixed(2), num: true },
            { v: p.paystack_reference },
            { v: p.created_at },
            { v: p.expires_at },
          ])
        );
      }

      if (exportType === 'supports') {
        const res = await env.DB.prepare(
          `SELECT id, supporter_name, supporter_email, source_username, amount_kobo, paystack_reference, receipt_sent, created_at
           FROM platform_supports ORDER BY created_at DESC LIMIT ? OFFSET ?`
        )
          .bind(limit, offset)
          .all<{
            id: string;
            supporter_name: string;
            supporter_email: string;
            source_username: string;
            amount_kobo: number;
            paystack_reference: string;
            receipt_sent: number;
            created_at: string;
          }>();
        const rows = (res.results || []).map((s) => ({
          id: s.id,
          supporter_name: s.supporter_name,
          supporter_email_masked: maskEmail(s.supporter_email),
          source_username: s.source_username,
          amount_kobo: Number(s.amount_kobo || 0),
          paystack_reference: s.paystack_reference,
          receipt_sent: Boolean(s.receipt_sent),
          created_at: s.created_at,
        }));
        if (format === 'json') return jsonResponse({ rows });
        return toCsvResponse(
          ['supporter_name', 'supporter_email_masked', 'source_username', 'amount_ngn', 'receipt_sent', 'reference', 'created_at'],
          rows.map((s) => [
            { v: s.supporter_name },
            { v: s.supporter_email_masked },
            { v: s.source_username },
            { v: (s.amount_kobo / 100).toFixed(2), num: true },
            { v: s.receipt_sent ? 'Yes' : 'No' },
            { v: s.paystack_reference },
            { v: s.created_at },
          ])
        );
      }

      // exportType === 'payouts'
      const res = await env.DB.prepare(
        'SELECT id, username, bank_code, bank_name, account_number, account_name, amount_kobo, paid_at FROM payouts ORDER BY paid_at DESC LIMIT ? OFFSET ?'
      )
        .bind(limit, offset)
        .all<{
          id: string;
          username: string;
          bank_code: string;
          bank_name: string;
          account_number: string;
          account_name: string;
          amount_kobo: number;
          paid_at: string;
        }>();
      const rows = res.results || [];
      if (format === 'json') return jsonResponse({ rows });
      return toCsvResponse(
        ['username', 'bank_code', 'bank_name', 'account_number', 'account_name', 'amount_ngn', 'paid_at'],
        rows.map((p) => [
          { v: p.username },
          { v: p.bank_code },
          { v: p.bank_name },
          { v: p.account_number },
          { v: p.account_name },
          { v: (Number(p.amount_kobo || 0) / 100).toFixed(2), num: true },
          { v: p.paid_at },
        ])
      );
    }

    // Admin Inspect User Anti-Abuse Events (NEVER returns raw hashes or password hashes)
    const abuseEventsMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/abuse-events$/);
    if (method === 'GET' && abuseEventsMatch) {
      const userId = decodeURIComponent(abuseEventsMatch[1]);
      const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first<UserRow>();
      if (!target) return jsonResponse({ error: 'User not found' }, 404);

      const eventsRes = await env.DB.prepare(
        `SELECT id, event_type, score_delta, score_after, reason, created_at
         FROM abuse_events
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 100`
      )
        .bind(userId)
        .all<{
          id: string;
          event_type: string;
          score_delta: number;
          score_after: number;
          reason: string;
          created_at: string;
        }>();

      const safe = sanitizeUser(target);
      const abuseReasons = parseAbuseReasons(target.abuse_reasons);

      return jsonResponse({
        user: {
          ...safe,
          abuse_reasons: abuseReasons,
        },
        abuse_score: safe.abuse_score,
        account_status: safe.account_status,
        email_verified: safe.email_verified,
        abuse_reasons: abuseReasons,
        abuse_events: eventsRes.results || [],
      });
    }

    // Admin Manually Verify User Email
    const verifyUserEmailMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/verify-email$/);
    if (method === 'POST' && verifyUserEmailMatch) {
      const userId = decodeURIComponent(verifyUserEmailMatch[1]);
      const target = await env.DB.prepare('SELECT id, email_verified, abuse_score FROM users WHERE id = ?')
        .bind(userId)
        .first<{ id: string; email_verified: number; abuse_score: number }>();
      if (!target) return jsonResponse({ error: 'User not found' }, 404);

      await env.DB.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').bind(userId).run();
      await env.DB.prepare('UPDATE email_verifications SET used = 1 WHERE user_id = ? AND used = 0')
        .bind(userId)
        .run();
      await env.DB.prepare(
        `INSERT INTO abuse_events (id, user_id, event_type, score_delta, score_after, reason, created_at)
         VALUES (?, ?, 'admin_verify_email', 0, ?, 'admin_manual_email_verification', ?)`
      )
        .bind(generateId(), userId, Number(target.abuse_score ?? 0), new Date().toISOString())
        .run();

      return jsonResponse({ email_verified: true });
    }

    // Admin Reset / Clear False-Positive Abuse Score
    const resetAbuseMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/reset-abuse$/);
    if (method === 'POST' && resetAbuseMatch) {
      const userId = decodeURIComponent(resetAbuseMatch[1]);
      const target = await env.DB.prepare('SELECT id, abuse_score FROM users WHERE id = ?')
        .bind(userId)
        .first<{ id: string; abuse_score: number }>();
      if (!target) return jsonResponse({ error: 'User not found' }, 404);

      const oldScore = Number(target.abuse_score ?? 0);
      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        "UPDATE users SET abuse_score = 0, account_status = 'normal', abuse_reasons = '[]' WHERE id = ?"
      )
        .bind(userId)
        .run();
      await env.DB.prepare(
        `INSERT INTO abuse_events (id, user_id, event_type, score_delta, score_after, reason, created_at)
         VALUES (?, ?, 'admin_reset_abuse', ?, 0, 'admin_cleared_false_positive', ?)`
      )
        .bind(generateId(), userId, -oldScore, nowIso)
        .run();

      await logAdminAction(env.DB, {
        action: 'reset_user_abuse',
        targetType: 'user',
        targetId: userId,
        details: { previousScore: oldScore },
      });

      return jsonResponse({
        abuse_score: 0,
        account_status: 'normal',
        abuse_reasons: [],
      });
    }

    // Admin Manually Restrict Free Account With Reason
    const restrictUserMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/restrict$/);
    if (method === 'POST' && restrictUserMatch) {
      const userId = decodeURIComponent(restrictUserMatch[1]);
      const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first<UserRow>();
      if (!target) return jsonResponse({ error: 'User not found' }, 404);

      if (isProActive(target.is_pro, target.pro_expires_at)) {
        return jsonResponse({ error: 'Cannot manually restrict an active Pro account.' }, 400);
      }

      const body = await parseJsonBody<{ reason?: string }>(req);
      const rawReason = typeof body?.reason === 'string' ? body.reason.trim() : '';
      const reason = rawReason
        ? rawReason.replace(/[\u0000-\u001F\u007F]/g, ' ').slice(0, 120)
        : 'admin_manual_restriction';

      const currentScore = Number(target.abuse_score ?? 0);
      const updated = await recordAbuseDelta(env.DB, {
        userId,
        currentScore,
        currentReasonsJson: target.abuse_reasons || '[]',
        eventType: 'admin_manual_restrict',
        scoreDelta: Math.max(0, 60 - currentScore),
        reason,
        forceRestricted: true,
      });

      return jsonResponse({
        abuse_score: updated.abuseScore,
        account_status: updated.accountStatus,
        abuse_reasons: updated.abuseReasons,
      });
    }

    const delUserMatch = path.match(/^\/api\/admin\/users\/([^/]+)$/);
    if (method === 'DELETE' && delUserMatch) {
      const userId = decodeURIComponent(delUserMatch[1]);
      const existingUser = await env.DB.prepare('SELECT id, username FROM users WHERE id = ?')
        .bind(userId)
        .first<{ id: string; username: string }>();
      await env.DB.prepare('DELETE FROM links WHERE user_id = ?').bind(userId).run();
      await env.DB.prepare('DELETE FROM products WHERE user_id = ?').bind(userId).run();
      await env.DB.prepare('DELETE FROM notifications WHERE user_id = ?').bind(userId).run();
      await env.DB.prepare('DELETE FROM page_views WHERE user_id = ?').bind(userId).run();
      await env.DB.prepare('DELETE FROM link_clicks WHERE user_id = ?').bind(userId).run();
      await env.DB.prepare('DELETE FROM email_verifications WHERE user_id = ?').bind(userId).run();
      await env.DB.prepare('DELETE FROM password_resets WHERE user_id = ?').bind(userId).run();
      await env.DB.prepare('DELETE FROM abuse_events WHERE user_id = ?').bind(userId).run();
      // Keep device_tokens intact so persistent device tracking survives account deletion
      await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId).run();
      await logAdminAction(env.DB, {
        action: 'delete_user',
        targetType: 'user',
        targetId: userId,
        targetLabel: existingUser ? `@${existingUser.username}` : userId,
      });
      return jsonResponse({ deleted: true });
    }

    if (method === 'POST' && path === '/api/admin/payouts/mark-paid') {
      const body = await parseJsonBody<{ userIds?: string[] }>(req);
      if (!body?.userIds || !Array.isArray(body.userIds) || body.userIds.length === 0) {
        return jsonResponse({ error: 'Select at least one creator payout to mark as paid.' }, 400);
      }

      const paidAt = new Date().toISOString();
      let processedCount = 0;

      for (const uid of body.userIds) {
        const u = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(uid).first<UserRow>();
        if (!u || u.pending_balance_kobo <= 0) continue;

        await env.DB.prepare(
          `INSERT INTO payouts (id, user_id, username, bank_code, bank_name, account_number, account_name, amount_kobo, paid_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            generateId(),
            u.id,
            u.username,
            u.bank_code || '-',
            u.bank_name || 'Bank not set',
            u.account_number || '-',
            u.account_name || u.name,
            u.pending_balance_kobo,
            paidAt
          )
          .run();

        await env.DB.prepare('UPDATE users SET pending_balance_kobo = 0, payout_requested_at = NULL WHERE id = ?')
          .bind(u.id)
          .run();

        await createUserNotification(env.DB, {
          userId: u.id,
          kind: 'payout',
          title: `Payout paid: ₦${Math.round(Number(u.pending_balance_kobo) / 100).toLocaleString('en-NG')}`,
          message: `Your balance was marked paid to ${u.bank_name || 'your bank account'}.`,
        });

        processedCount += 1;
      }

      if (processedCount > 0) {
        await logAdminAction(env.DB, {
          action: 'mark_payouts_paid',
          targetType: 'payout',
          targetLabel: `${processedCount} creator(s)`,
          details: { processedCount, paidAt },
        });
      }

      return jsonResponse({ processedCount, paidAt });
    }

    if (method === 'GET' && path === '/api/admin/ad-settings') {
      const enabledRow = await env.DB.prepare("SELECT value, updated_at FROM app_settings WHERE key = 'ads_enabled'")
        .first<{ value: string; updated_at: string }>();
      const codeRow = await env.DB.prepare("SELECT value, updated_at FROM app_settings WHERE key = 'ad_code'")
        .first<{ value: string; updated_at: string }>();

      return jsonResponse({
        adsEnabled: enabledRow?.value === '1' || enabledRow?.value === 'true',
        adCode: codeRow?.value || '',
        updatedAt: codeRow?.updated_at || enabledRow?.updated_at || null,
      });
    }

    if (method === 'PUT' && path === '/api/admin/ad-settings') {
      const body = await parseJsonBody<{ adsEnabled?: boolean; adCode?: string }>(req);
      if (!body) return jsonResponse({ error: 'Invalid JSON payload' }, 400);

      const adsEnabled = Boolean(body.adsEnabled);
      const adCode = typeof body.adCode === 'string' ? body.adCode.trim() : '';
      if (adCode.length > 25000) {
        return jsonResponse({ error: 'Ad code snippet is too large (max 25,000 characters).' }, 400);
      }

      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO app_settings (key, value, updated_at) VALUES ('ads_enabled', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
        .bind(adsEnabled ? '1' : '0', nowIso)
        .run();

      await env.DB.prepare(
        `INSERT INTO app_settings (key, value, updated_at) VALUES ('ad_code', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
        .bind(adCode, nowIso)
        .run();

      await logAdminAction(env.DB, {
        action: 'update_ad_settings',
        targetType: 'settings',
        targetId: 'ads',
        targetLabel: 'Ad Settings',
        details: { adsEnabled, adCodeLength: adCode.length },
      });

      return jsonResponse({
        adsEnabled,
        adCode,
        updatedAt: nowIso,
      });
    }

    // Admin Site Settings (Maintenance Mode, Registrations toggle, Support Email, Payout Schedule)
    if (method === 'GET' && path === '/api/admin/site-settings') {
      const settings = await loadSiteSettings();
      return jsonResponse(settings);
    }

    if (method === 'PUT' && path === '/api/admin/site-settings') {
      const body = await parseJsonBody<{
        maintenanceMode?: boolean;
        maintenanceMessage?: string;
        registrationsEnabled?: boolean;
        supportEmail?: string;
        payoutScheduleText?: string;
      }>(req);
      if (!body) return jsonResponse({ error: 'Invalid JSON payload' }, 400);

      const maintenanceMode = Boolean(body.maintenanceMode);
      const registrationsEnabled = body.registrationsEnabled === undefined ? true : Boolean(body.registrationsEnabled);
      const maintenanceMessage =
        typeof body.maintenanceMessage === 'string'
          ? body.maintenanceMessage.trim()
          : 'TAP9JA is undergoing brief scheduled maintenance. Please check back shortly.';
      if (maintenanceMessage.length > 400) {
        return jsonResponse({ error: 'Maintenance message must be 400 characters or fewer.' }, 400);
      }

      const supportEmail = typeof body.supportEmail === 'string' ? body.supportEmail.trim().toLowerCase() : '';
      if (supportEmail && (supportEmail.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(supportEmail))) {
        return jsonResponse({ error: 'Please enter a valid support email address (or leave it empty).' }, 400);
      }

      const payoutScheduleText =
        typeof body.payoutScheduleText === 'string'
          ? body.payoutScheduleText.trim()
          : 'Payouts are processed every Friday to your Nigerian bank account.';
      if (payoutScheduleText.length > 240) {
        return jsonResponse({ error: 'Payout schedule text must be 240 characters or fewer.' }, 400);
      }

      const nowIso = new Date().toISOString();
      const entries: Array<[string, string]> = [
        ['maintenance_mode', maintenanceMode ? '1' : '0'],
        ['maintenance_message', maintenanceMessage],
        ['registrations_enabled', registrationsEnabled ? '1' : '0'],
        ['support_email', supportEmail],
        ['payout_schedule_text', payoutScheduleText],
      ];
      for (const [key, val] of entries) {
        await env.DB.prepare(
          `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
        )
          .bind(key, val, nowIso)
          .run();
      }

      await logAdminAction(env.DB, {
        action: 'update_site_settings',
        targetType: 'settings',
        targetId: 'site',
        targetLabel: 'Site Settings',
        details: {
          maintenanceMode,
          registrationsEnabled,
          hasSupportEmail: Boolean(supportEmail),
          payoutTextLength: payoutScheduleText.length,
        },
      });

      return jsonResponse({
        maintenanceMode,
        maintenanceMessage,
        registrationsEnabled,
        supportEmail,
        payoutScheduleText,
        updatedAt: nowIso,
      });
    }

    // Admin Broadcast Announcement Editor (displayed on creator dashboards)
    if (method === 'PUT' && path === '/api/admin/announcement') {
      const body = await parseJsonBody<{ enabled?: boolean; message?: string; tone?: string }>(req);
      if (!body) return jsonResponse({ error: 'Invalid JSON payload' }, 400);

      const enabled = Boolean(body.enabled);
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      if (message.length > 400) {
        return jsonResponse({ error: 'Announcement message must be 400 characters or fewer.' }, 400);
      }
      const tone: 'info' | 'success' | 'warning' =
        body.tone === 'success' || body.tone === 'warning' ? body.tone : 'info';
      const nowIso = new Date().toISOString();

      await env.DB.prepare(
        `INSERT INTO app_settings (key, value, updated_at) VALUES ('announcement_enabled', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
        .bind(enabled ? '1' : '0', nowIso)
        .run();

      await env.DB.prepare(
        `INSERT INTO app_settings (key, value, updated_at) VALUES ('announcement_message', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
        .bind(message, nowIso)
        .run();

      await env.DB.prepare(
        `INSERT INTO app_settings (key, value, updated_at) VALUES ('announcement_tone', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
        .bind(tone, nowIso)
        .run();

      await logAdminAction(env.DB, {
        action: 'update_announcement',
        targetType: 'settings',
        targetId: 'announcement',
        targetLabel: 'Creator Announcement',
        details: { enabled, tone, length: message.length },
      });

      return jsonResponse({ enabled, message, tone, updatedAt: nowIso });
    }

    // Admin Product Promo Settings (Master ON/OFF switch + delay)
    if (method === 'PUT' && path === '/api/admin/promo-settings') {
      const body = await parseJsonBody<{ enabled?: boolean; cooldownSeconds?: number }>(req);
      if (!body) return jsonResponse({ error: 'Invalid JSON payload' }, 400);

      const enabled = Boolean(body.enabled);
      const rawCooldown = Number(body.cooldownSeconds);
      const cooldownSeconds =
        Number.isFinite(rawCooldown) && rawCooldown >= 0 ? Math.min(3600, Math.round(rawCooldown)) : 15;
      const nowIso = new Date().toISOString();

      await env.DB.prepare(
        `INSERT INTO app_settings (key, value, updated_at) VALUES ('admin_promo_enabled', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
        .bind(enabled ? '1' : '0', nowIso)
        .run();

      await env.DB.prepare(
        `INSERT INTO app_settings (key, value, updated_at) VALUES ('admin_promo_cooldown_sec', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
        .bind(String(cooldownSeconds), nowIso)
        .run();

      await logAdminAction(env.DB, {
        action: 'update_promo_settings',
        targetType: 'settings',
        targetId: 'promo',
        targetLabel: 'Product Promo Settings',
        details: { enabled, cooldownSeconds },
      });

      return jsonResponse({
        enabled,
        cooldownSeconds,
        updatedAt: nowIso,
      });
    }

    // Admin Product Promo Overview, Products & Full Click/Impression Analytics
    if (method === 'GET' && path === '/api/admin/promo-products') {
      const [enabledRow, cooldownRow, productsRes] = await Promise.all([
        env.DB.prepare("SELECT value, updated_at FROM app_settings WHERE key = 'admin_promo_enabled'")
          .first<{ value: string; updated_at: string }>(),
        env.DB.prepare("SELECT value, updated_at FROM app_settings WHERE key = 'admin_promo_cooldown_sec'")
          .first<{ value: string; updated_at: string }>(),
        env.DB.prepare(
          'SELECT * FROM admin_promo_products ORDER BY position ASC, created_at ASC'
        ).all<AdminPromoProductRow>(),
      ]);

      const enabled = enabledRow?.value === '1' || enabledRow?.value === 'true';
      const rawCooldown = Number(cooldownRow?.value);
      const cooldownSeconds =
        Number.isFinite(rawCooldown) && rawCooldown >= 0 ? Math.min(3600, Math.round(rawCooldown)) : 15;

      const nowMs = Date.now();
      const todayStr = new Date(nowMs).toISOString().slice(0, 10);
      const weekStartStr = new Date(nowMs - 6 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const monthStartStr = new Date(nowMs - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

      const perProdEventsRes = await env.DB.prepare(
        `SELECT
           product_id,
           COALESCE(SUM(CASE WHEN event_type = 'impression' AND event_date = ? THEN 1 ELSE 0 END), 0) as today_impressions,
           COALESCE(SUM(CASE WHEN event_type = 'click' AND event_date = ? THEN 1 ELSE 0 END), 0) as today_clicks,
           COALESCE(SUM(CASE WHEN event_type = 'impression' AND event_date >= ? THEN 1 ELSE 0 END), 0) as week_impressions,
           COALESCE(SUM(CASE WHEN event_type = 'click' AND event_date >= ? THEN 1 ELSE 0 END), 0) as week_clicks,
           COALESCE(SUM(CASE WHEN event_type = 'impression' AND event_date >= ? THEN 1 ELSE 0 END), 0) as month_impressions,
           COALESCE(SUM(CASE WHEN event_type = 'click' AND event_date >= ? THEN 1 ELSE 0 END), 0) as month_clicks
         FROM admin_promo_events
         WHERE event_date >= ?
         GROUP BY product_id`
      )
        .bind(todayStr, todayStr, weekStartStr, weekStartStr, monthStartStr, monthStartStr, monthStartStr)
        .all<{
          product_id: string;
          today_impressions: number;
          today_clicks: number;
          week_impressions: number;
          week_clicks: number;
          month_impressions: number;
          month_clicks: number;
        }>();

      const perProdMap = new Map(perProdEventsRes.results.map((r) => [r.product_id, r]));

      // Daily series for the last 14 days
      const days14: string[] = [];
      for (let i = 13; i >= 0; i--) {
        days14.push(new Date(nowMs - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
      }

      const dailyRes = await env.DB.prepare(
        `SELECT
           event_date,
           COALESCE(SUM(CASE WHEN event_type = 'impression' THEN 1 ELSE 0 END), 0) as impressions,
           COALESCE(SUM(CASE WHEN event_type = 'click' THEN 1 ELSE 0 END), 0) as clicks
         FROM admin_promo_events
         WHERE event_date >= ?
         GROUP BY event_date`
      )
        .bind(days14[0])
        .all<{ event_date: string; impressions: number; clicks: number }>();

      const dailyMap = new Map(dailyRes.results.map((r) => [r.event_date, r]));
      const dailySeries = days14.map((date) => {
        const found = dailyMap.get(date);
        return {
          date,
          label: new Date(`${date}T00:00:00Z`).toLocaleDateString('en-NG', {
            month: 'short',
            day: 'numeric',
            timeZone: 'UTC',
          }),
          impressions: Number(found?.impressions ?? 0),
          clicks: Number(found?.clicks ?? 0),
        };
      });

      let totalImpressions = 0;
      let totalClicks = 0;
      let todayImp = 0;
      let todayClk = 0;
      let weekImp = 0;
      let weekClk = 0;
      let monthImp = 0;
      let monthClk = 0;
      let activeProducts = 0;

      const products = productsRes.results.map((p) => {
        const impressions = Number(p.impressions || 0);
        const clicks = Number(p.clicks || 0);
        const ctr = impressions > 0 ? Math.round((clicks / impressions) * 1000) / 10 : 0;
        const ev = perProdMap.get(p.id);
        const tImp = Number(ev?.today_impressions ?? 0);
        const tClk = Number(ev?.today_clicks ?? 0);
        const wImp = Number(ev?.week_impressions ?? 0);
        const wClk = Number(ev?.week_clicks ?? 0);
        const mImp = Number(ev?.month_impressions ?? 0);
        const mClk = Number(ev?.month_clicks ?? 0);

        totalImpressions += impressions;
        totalClicks += clicks;
        todayImp += tImp;
        todayClk += tClk;
        weekImp += wImp;
        weekClk += wClk;
        monthImp += mImp;
        monthClk += mClk;
        if (p.is_active === 1) activeProducts += 1;

        return {
          id: p.id,
          title: p.title,
          target_url: p.target_url,
          media_type: p.media_type === 'video' ? 'video' : 'image',
          media_url: p.media_url,
          is_active: p.is_active === 1,
          position: Number(p.position || 0),
          impressions,
          clicks,
          ctr,
          today_impressions: tImp,
          today_clicks: tClk,
          week_impressions: wImp,
          week_clicks: wClk,
          month_impressions: mImp,
          month_clicks: mClk,
          created_at: p.created_at,
          updated_at: p.updated_at,
        };
      });

      const overallCtr = totalImpressions > 0 ? Math.round((totalClicks / totalImpressions) * 1000) / 10 : 0;

      return jsonResponse({
        enabled,
        cooldownSeconds,
        maxProducts: ADMIN_PROMO_MAX_PRODUCTS,
        updatedAt: cooldownRow?.updated_at || enabledRow?.updated_at || null,
        summary: {
          totalProducts: products.length,
          activeProducts,
          totalImpressions,
          totalClicks,
          overallCtr,
          today: { impressions: todayImp, clicks: todayClk },
          week: { impressions: weekImp, clicks: weekClk },
          month: { impressions: monthImp, clicks: monthClk },
        },
        dailySeries,
        products,
      });
    }

    // Create Admin Promo Product (Max 10)
    if (method === 'POST' && path === '/api/admin/promo-products') {
      const body = await parseJsonBody<{
        title?: string;
        targetUrl?: string;
        mediaType?: string;
        mediaUrl?: string;
        isActive?: boolean;
      }>(req);
      if (!body) return jsonResponse({ error: 'Invalid JSON payload' }, 400);

      const countRow = await env.DB.prepare('SELECT COUNT(*) as total FROM admin_promo_products').first<{
        total: number;
      }>();
      if ((countRow?.total ?? 0) >= ADMIN_PROMO_MAX_PRODUCTS) {
        return jsonResponse(
          { error: `Maximum of ${ADMIN_PROMO_MAX_PRODUCTS} admin products allowed. Delete one before adding another.` },
          400
        );
      }

      const targetUrl = sanitizeHttpUrl(body.targetUrl);
      if (!targetUrl) {
        return jsonResponse({ error: 'Product Link is compulsory and must be a valid https:// or http:// URL.' }, 400);
      }

      const mediaType = body.mediaType === 'video' ? 'video' : body.mediaType === 'image' ? 'image' : '';
      if (!mediaType) {
        return jsonResponse({ error: 'Select either Image or Video display type.' }, 400);
      }

      const mediaUrl = sanitizeHttpUrl(body.mediaUrl);
      if (!mediaUrl) {
        return jsonResponse(
          { error: `Enter a valid https:// or http:// embed link for your ${mediaType}.` },
          400
        );
      }

      let hostnameFallback = 'Offer';
      try {
        hostnameFallback = new URL(targetUrl).hostname.replace(/^www\./, '');
      } catch {
        hostnameFallback = 'Offer';
      }
      const rawTitle = (body.title || '').trim().slice(0, 100);
      const title = rawTitle || `Product #${(countRow?.total ?? 0) + 1} (${hostnameFallback})`;

      const maxPosRow = await env.DB.prepare('SELECT COALESCE(MAX(position), -1) as maxPos FROM admin_promo_products')
        .first<{ maxPos: number }>();
      const position = (maxPosRow?.maxPos ?? -1) + 1;
      const isActive = body.isActive === false ? 0 : 1;
      const nowIso = new Date().toISOString();
      const id = generateId();

      await env.DB.prepare(
        `INSERT INTO admin_promo_products (
          id, title, target_url, media_type, media_url, is_active, position, impressions, clicks, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`
      )
        .bind(id, title, targetUrl, mediaType, mediaUrl, isActive, position, nowIso, nowIso)
        .run();

      return jsonResponse({ id, title, created_at: nowIso }, 201);
    }

    // Update or Delete Admin Promo Product
    const promoMatch = path.match(/^\/api\/admin\/promo-products\/([^/]+)$/);
    if (promoMatch) {
      const promoId = promoMatch[1];
      const existing = await env.DB.prepare('SELECT * FROM admin_promo_products WHERE id = ?')
        .bind(promoId)
        .first<AdminPromoProductRow>();
      if (!existing) return jsonResponse({ error: 'Promo product not found' }, 404);

      if (method === 'PUT') {
        const body = await parseJsonBody<{
          title?: string;
          targetUrl?: string;
          mediaType?: string;
          mediaUrl?: string;
          isActive?: boolean;
        }>(req);
        if (!body) return jsonResponse({ error: 'Invalid JSON payload' }, 400);

        const targetUrl = body.targetUrl !== undefined ? sanitizeHttpUrl(body.targetUrl) : existing.target_url;
        if (!targetUrl) {
          return jsonResponse({ error: 'Product Link is compulsory and must be a valid https:// or http:// URL.' }, 400);
        }

        const mediaType =
          body.mediaType !== undefined
            ? body.mediaType === 'video'
              ? 'video'
              : body.mediaType === 'image'
                ? 'image'
                : ''
            : existing.media_type;
        if (!mediaType) {
          return jsonResponse({ error: 'Select either Image or Video display type.' }, 400);
        }

        const mediaUrl = body.mediaUrl !== undefined ? sanitizeHttpUrl(body.mediaUrl) : existing.media_url;
        if (!mediaUrl) {
          return jsonResponse(
            { error: `Enter a valid https:// or http:// embed link for your ${mediaType}.` },
            400
          );
        }

        const title =
          body.title !== undefined
            ? body.title.trim().slice(0, 100) || existing.title
            : existing.title;
        const isActive = body.isActive !== undefined ? (body.isActive ? 1 : 0) : existing.is_active;
        const nowIso = new Date().toISOString();

        await env.DB.prepare(
          `UPDATE admin_promo_products
           SET title = ?, target_url = ?, media_type = ?, media_url = ?, is_active = ?, updated_at = ?
           WHERE id = ?`
        )
          .bind(title, targetUrl, mediaType, mediaUrl, isActive, nowIso, promoId)
          .run();

        return jsonResponse({ updated: true });
      }

      if (method === 'DELETE') {
        await env.DB.prepare('DELETE FROM admin_promo_events WHERE product_id = ?').bind(promoId).run();
        await env.DB.prepare('DELETE FROM admin_promo_products WHERE id = ?').bind(promoId).run();
        return jsonResponse({ deleted: true });
      }
    }
  }

    return jsonResponse({ error: `Route not found: ${method} ${path}` }, 404);
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Unknown error';
    console.error('Unhandled API error:', errMsg);
    await logSystemError(env.DB, {
      source: 'api',
      severity: 'error',
      message: errMsg,
      path: reqPath,
      context: { method: reqMethod },
    });
    return jsonResponse({ error: 'Internal server error' }, 500);
  }
}
