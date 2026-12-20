import { generateId, sha256Hex } from './crypto.ts';
import type { D1DatabaseLike } from './db.ts';

export type AccountStatus = 'normal' | 'suspect' | 'restricted';

// 60+ commonly abused disposable / temporary email domains
export const DISPOSABLE_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  '10minutemail.com',
  '10minutemail.net',
  '20minutemail.com',
  '33mail.com',
  'anonaddy.me',
  'burnermail.io',
  'binkmail.com',
  'crazymailing.com',
  'deadaddress.com',
  'discard.email',
  'discardmail.com',
  'dispostable.com',
  'emailondeck.com',
  'fakeinbox.com',
  'fakemailgenerator.com',
  'filzmail.com',
  'getairmail.com',
  'getnada.com',
  'grr.la',
  'guerrillamail.biz',
  'guerrillamail.com',
  'guerrillamail.de',
  'guerrillamail.info',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamailblock.com',
  'harakirimail.com',
  'inboxbear.com',
  'inboxkitten.com',
  'incognitomail.org',
  'jetable.org',
  'mailcatch.com',
  'maildrop.cc',
  'mailexpire.com',
  'mailforspam.com',
  'mailinator.com',
  'mailinator.net',
  'mailinator2.com',
  'mailnesia.com',
  'mailnull.com',
  'mailtemp.info',
  'mintemail.com',
  'mohmal.com',
  'mytemp.email',
  'mytrashmail.com',
  'nada.email',
  'sharklasers.com',
  'spam4.me',
  'spambox.us',
  'spamgourmet.com',
  'spamhereplease.com',
  'temp-mail.io',
  'temp-mail.org',
  'tempail.com',
  'tempinbox.com',
  'tempmail.com',
  'tempmail.dev',
  'tempmail.net',
  'tempmailaddress.com',
  'tempmailo.com',
  'throwaway.email',
  'throwawaymail.com',
  'tmpmail.net',
  'tmpmail.org',
  'trashmail.com',
  'trashmail.me',
  'trashmail.net',
  'trashmail.org',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
]);

export function isDisposableEmail(email: string): boolean {
  const cleaned = (email || '').trim().toLowerCase();
  const atIdx = cleaned.lastIndexOf('@');
  if (atIdx < 0) return false;
  const domain = cleaned.slice(atIdx + 1).trim();
  if (!domain) return false;
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) return true;
  // Also block subdomains of known disposable domains (e.g. x.mailinator.com)
  const parts = domain.split('.');
  for (let i = 1; i < parts.length - 1; i++) {
    const parent = parts.slice(i).join('.');
    if (DISPOSABLE_EMAIL_DOMAINS.has(parent)) return true;
  }
  return false;
}

export function normalizeBasePattern(raw: string): string {
  const lower = (raw || '').trim().toLowerCase();
  const plusIdx = lower.indexOf('+');
  const noPlus = plusIdx > 0 ? lower.slice(0, plusIdx) : lower;
  // Strip dots, underscores, hyphens and trailing digits (e.g. john.doe_02 -> johndoe)
  return noPlus
    .replace(/[._-]+/g, '')
    .replace(/\d+$/g, '')
    .trim();
}

export function extractNormalizedEmailParts(email: string): { canonicalEmail: string; localBase: string; domain: string } {
  const cleaned = (email || '').trim().toLowerCase();
  const [rawLocal = '', rawDomain = ''] = cleaned.split('@');
  const domain = rawDomain.trim();
  const plusIdx = rawLocal.indexOf('+');
  const withoutPlus = plusIdx > 0 ? rawLocal.slice(0, plusIdx) : rawLocal;
  const isGmail = domain === 'gmail.com' || domain === 'googlemail.com';
  const canonicalLocal = isGmail ? withoutPlus.replace(/\./g, '') : withoutPlus;
  return {
    canonicalEmail: `${canonicalLocal}@${isGmail ? 'gmail.com' : domain}`,
    localBase: normalizeBasePattern(withoutPlus),
    domain,
  };
}

export function deriveAccountStatus(score: number): AccountStatus {
  const safe = Math.max(0, Math.round(Number(score) || 0));
  if (safe >= 60) return 'restricted';
  if (safe >= 30) return 'suspect';
  return 'normal';
}

export function getFreeLinkLimit(status: AccountStatus | string | null | undefined, abuseScore: number): number {
  const effective: AccountStatus =
    status === 'restricted' || abuseScore >= 60
      ? 'restricted'
      : status === 'suspect' || abuseScore >= 30
        ? 'suspect'
        : 'normal';
  if (effective === 'restricted') return 0;
  if (effective === 'suspect') return 2;
  return 5;
}

export function extractClientIp(req: Request): string {
  const cfIp = (req.headers.get('CF-Connecting-IP') || '').trim();
  if (cfIp) return normalizeIp(cfIp);
  const xff = (req.headers.get('X-Forwarded-For') || '').trim();
  if (xff) {
    const first = xff.split(',')[0]?.trim() || '';
    if (first) return normalizeIp(first);
  }
  const realIp = (req.headers.get('X-Real-IP') || '').trim();
  if (realIp) return normalizeIp(realIp);
  return '';
}

function normalizeIp(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  return trimmed;
}

export async function hashIp(rawIp: string): Promise<string> {
  const clean = normalizeIp(rawIp);
  if (!clean) return '';
  return sha256Hex(`tap9ja_ip_v1:${clean}`);
}

export async function hashDeviceFingerprint(rawFp: string | null | undefined): Promise<string> {
  const cleaned = (rawFp || '').trim().toLowerCase().slice(0, 256);
  if (!cleaned || cleaned.length < 8) return '';
  return sha256Hex(`tap9ja_fp_v1:${cleaned}`);
}

export async function hashDeviceToken(rawToken: string | null | undefined): Promise<string> {
  const cleaned = (rawToken || '').trim();
  if (!cleaned || cleaned.length < 16 || cleaned.length > 256) return '';
  return sha256Hex(`tap9ja_dt_v1:${cleaned}`);
}

export function generateDeviceToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function normalizeLinkUrlForComparison(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    const path = parsed.pathname.replace(/\/+$/, '').toLowerCase();
    // Ignore bare root domains of massive social platforms so unrelated users aren't falsely flagged
    const rootSocials = new Set([
      'instagram.com',
      'tiktok.com',
      'youtube.com',
      'facebook.com',
      'x.com',
      'twitter.com',
      'open.spotify.com',
      'spotify.com',
      'audiomack.com',
      'boomplay.com',
      'selar.co',
      't.me',
      'wa.me',
    ]);
    if (!path && !parsed.search && rootSocials.has(host)) {
      return '';
    }
    return `${host}${path}${parsed.search.toLowerCase()}`;
  } catch {
    return '';
  }
}

export function parseAbuseReasons(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string');
    }
  } catch {
    // ignore malformed json
  }
  return [];
}

export async function recordAbuseDelta(
  db: D1DatabaseLike,
  params: {
    userId: string;
    currentScore: number;
    currentReasonsJson: string;
    eventType: string;
    scoreDelta: number;
    reason: string;
    forceRestricted?: boolean;
  }
): Promise<{ abuseScore: number; accountStatus: AccountStatus; abuseReasons: string[] }> {
  const existingReasons = parseAbuseReasons(params.currentReasonsJson);
  const nextReasons = existingReasons.includes(params.reason)
    ? existingReasons
    : [...existingReasons, params.reason];
  let nextScore = Math.max(0, params.currentScore + Math.max(0, params.scoreDelta));
  if (params.forceRestricted && nextScore < 60) {
    nextScore = 60;
  }
  const nextStatus = deriveAccountStatus(nextScore);
  const nowIso = new Date().toISOString();

  await db
    .prepare(
      'UPDATE users SET abuse_score = ?, account_status = ?, abuse_reasons = ? WHERE id = ?'
    )
    .bind(nextScore, nextStatus, JSON.stringify(nextReasons), params.userId)
    .run();

  await db
    .prepare(
      `INSERT INTO abuse_events (id, user_id, event_type, score_delta, score_after, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(generateId(), params.userId, params.eventType, params.scoreDelta, nextScore, params.reason, nowIso)
    .run();

  return { abuseScore: nextScore, accountStatus: nextStatus, abuseReasons: nextReasons };
}

export async function evaluateRegistrationAbuse(
  db: D1DatabaseLike,
  params: {
    username: string;
    email: string;
    fingerprintHash: string;
    ipHash: string;
    incomingDeviceTokenHash: string;
  }
): Promise<{
  score: number;
  status: AccountStatus;
  reasons: string[];
}> {
  let score = 0;
  const reasons: string[] = [];
  let forceRestricted = false;

  // 1. Device Fingerprint duplicate check
  let fpMatch = false;
  if (params.fingerprintHash) {
    const fpRow = await db
      .prepare('SELECT id FROM users WHERE fingerprint_hash = ? LIMIT 1')
      .bind(params.fingerprintHash)
      .first<{ id: string }>();
    if (fpRow) {
      fpMatch = true;
      score += 60;
      reasons.push('duplicate_device_fingerprint');
      forceRestricted = true;
    }
  }

  // 2. IP hash check (24h window: >= 2 free accounts already -> 3rd account restricted)
  let ipMatch = false;
  if (params.ipHash) {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const ipCountRow = await db
      .prepare(
        'SELECT COUNT(*) as total FROM users WHERE ip_hash = ? AND is_pro = 0 AND created_at >= ?'
      )
      .bind(params.ipHash, since24h)
      .first<{ total: number }>();
    const recentFreeFromIp = Number(ipCountRow?.total ?? 0);

    const anyIpRow = await db
      .prepare('SELECT id FROM users WHERE ip_hash = ? LIMIT 1')
      .bind(params.ipHash)
      .first<{ id: string }>();
    ipMatch = Boolean(anyIpRow);

    if (recentFreeFromIp >= 2) {
      score += 60;
      reasons.push('ip_24h_limit_exceeded');
      forceRestricted = true;
    } else if (recentFreeFromIp >= 1) {
      score += 20;
      reasons.push('shared_ip_recent');
    }
  }

  // 3. Disposable Email check
  if (isDisposableEmail(params.email)) {
    score += 60;
    reasons.push('disposable_email');
    forceRestricted = true;
  }

  // 4. Persistent Device Token check
  if (params.incomingDeviceTokenHash) {
    const [dtRow, userDtRow] = await Promise.all([
      db
        .prepare('SELECT token_hash FROM device_tokens WHERE token_hash = ? LIMIT 1')
        .bind(params.incomingDeviceTokenHash)
        .first<{ token_hash: string }>(),
      db
        .prepare('SELECT id FROM users WHERE device_token_hash = ? LIMIT 1')
        .bind(params.incomingDeviceTokenHash)
        .first<{ id: string }>(),
    ]);
    if (dtRow || userDtRow) {
      score += 60;
      reasons.push('duplicate_device_token');
      forceRestricted = true;
    }
  }

  // 5. Similar username / email pattern check + Cross-Account Linking (2+ signals -> +40 & restricted)
  let patternMatch = false;
  const userBase = normalizeBasePattern(params.username);
  const newEmailParts = extractNormalizedEmailParts(params.email);

  const candidatesRes = await db
    .prepare(
      `SELECT id, username, email, fingerprint_hash, ip_hash
       FROM users
       ORDER BY created_at DESC
       LIMIT 300`
    )
    .all<{
      id: string;
      username: string;
      email: string;
      fingerprint_hash: string;
      ip_hash: string;
    }>();

  let maxSignalsOnSingleAccount = 0;

  for (const row of candidatesRes.results) {
    const rowUserBase = normalizeBasePattern(row.username);
    const rowEmailParts = extractNormalizedEmailParts(row.email);
    const rowFpMatch = Boolean(params.fingerprintHash && row.fingerprint_hash === params.fingerprintHash);
    const rowIpMatch = Boolean(params.ipHash && row.ip_hash === params.ipHash);
    const rowPatternMatch =
      (newEmailParts.canonicalEmail && rowEmailParts.canonicalEmail === newEmailParts.canonicalEmail) ||
      (userBase.length >= 3 && rowUserBase.length >= 3 && userBase === rowUserBase) ||
      (newEmailParts.localBase.length >= 4 &&
        rowEmailParts.localBase.length >= 4 &&
        newEmailParts.localBase === rowEmailParts.localBase);

    if (rowPatternMatch) {
      patternMatch = true;
    }

    const signals = (rowFpMatch ? 1 : 0) + (rowIpMatch ? 1 : 0) + (rowPatternMatch ? 1 : 0);
    if (signals > maxSignalsOnSingleAccount) {
      maxSignalsOnSingleAccount = signals;
    }
  }

  const globalSignals = (fpMatch ? 1 : 0) + (ipMatch ? 1 : 0) + (patternMatch ? 1 : 0);
  if (maxSignalsOnSingleAccount >= 2 || globalSignals >= 2) {
    score += 40;
    reasons.push('cross_account_linked');
    forceRestricted = true;
  }

  if (forceRestricted && score < 60) {
    score = 60;
  }

  return {
    score,
    status: deriveAccountStatus(score),
    reasons,
  };
}

export function buildVerificationEmailHtml(params: { name: string; code: string }): string {
  const safeName = (params.name || 'Creator')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  const safeCode = params.code.replace(/[^0-9]/g, '');

  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:24px;border:1px solid #e2e8f0;overflow:hidden;">
      <tr>
        <td style="padding:28px 32px;background:linear-gradient(135deg,#059669 0%,#6d28d9 100%);color:#ffffff;">
          <div style="font-size:20px;font-weight:800;letter-spacing:-0.02em;">TAP9JA</div>
          <div style="font-size:13px;opacity:0.9;margin-top:4px;">Verify your email address</div>
        </td>
      </tr>
      <tr>
        <td style="padding:32px;">
          <h1 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#0f172a;">Welcome, ${safeName}!</h1>
          <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#475569;">
            Enter the 6-digit verification code below in your TAP9JA dashboard to verify your email and unlock adding links:
          </p>
          <div style="margin:0 0 24px;padding:18px 20px;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:16px;text-align:center;">
            <div style="font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;margin-bottom:6px;">Verification Code</div>
            <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:32px;font-weight:800;letter-spacing:0.22em;color:#0f172a;">${safeCode}</div>
          </div>
          <p style="margin:0;font-size:12px;line-height:1.6;color:#64748b;">
            This code expires in <strong>30 minutes</strong> and can only be used once. If you did not create a TAP9JA account, you can ignore this email.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
