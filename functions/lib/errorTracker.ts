import { generateId } from './crypto.ts';
import type { D1DatabaseLike } from './db.ts';

export type ErrorSource = 'frontend' | 'api' | 'payment' | 'webhook' | 'email';
export type ErrorSeverity = 'error' | 'warning';

const ALLOWED_SOURCES = new Set<ErrorSource>(['frontend', 'api', 'payment', 'webhook', 'email']);
const SENSITIVE_KEY_RE = /(password|passwd|secret|token|authorization|cookie|api[-_]?key|signature|reset[-_]?code|verify[-_]?code|code_hash)/i;

// Lightweight in-memory rate limit for public frontend crash reports (keyed by IP hash only)
const REPORT_WINDOW_MS = 60 * 1000;
const REPORT_MAX_PER_WINDOW = 15;
const reportBuckets = new Map<string, number[]>();

export function allowPublicErrorReport(ipHash: string): boolean {
  const key = ipHash || 'anon';
  const now = Date.now();
  const cutoff = now - REPORT_WINDOW_MS;

  // Prevent unbounded memory growth
  if (reportBuckets.size > 500) {
    for (const [k, stamps] of reportBuckets.entries()) {
      const kept = stamps.filter((t) => t > cutoff);
      if (kept.length === 0) reportBuckets.delete(k);
      else reportBuckets.set(k, kept);
    }
  }

  const prev = (reportBuckets.get(key) || []).filter((t) => t > cutoff);
  if (prev.length >= REPORT_MAX_PER_WINDOW) {
    reportBuckets.set(key, prev);
    return false;
  }
  prev.push(now);
  reportBuckets.set(key, prev);
  return true;
}

export function redactSensitiveText(raw: unknown, maxLen = 400): string {
  const text = String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';

  const redacted = text
    // Bearer headers / tokens
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    // Paystack secret/public keys
    .replace(/\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9]+\b/gi, '[REDACTED_KEY]')
    // Resend API keys
    .replace(/\bre_[A-Za-z0-9_]{12,}\b/g, '[REDACTED_KEY]')
    // JWTs
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_JWT]')
    // Emails
    .replace(/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, '[EMAIL]@$1');

  return redacted.slice(0, maxLen);
}

export function sanitizeContextObject(raw: unknown): Record<string, string | number | boolean | null> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string | number | boolean | null> = {};
  let count = 0;

  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 12) break;
    const key = k.trim().slice(0, 40);
    if (!key) continue;
    if (SENSITIVE_KEY_RE.test(key)) {
      out[key] = '[REDACTED]';
    } else if (typeof v === 'string') {
      out[key] = redactSensitiveText(v, 220);
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[key] = v;
    } else if (typeof v === 'boolean' || v === null) {
      out[key] = v;
    }
    count += 1;
  }

  return out;
}

export async function logSystemError(
  db: D1DatabaseLike,
  entry: {
    source: ErrorSource;
    severity?: ErrorSeverity;
    message: string;
    path?: string;
    context?: Record<string, unknown>;
  }
): Promise<void> {
  try {
    const source: ErrorSource = ALLOWED_SOURCES.has(entry.source) ? entry.source : 'api';
    const severity: ErrorSeverity = entry.severity === 'warning' ? 'warning' : 'error';
    const message = redactSensitiveText(entry.message, 400) || 'Unknown error';
    const safePath = redactSensitiveText(entry.path || '', 180);
    const contextObj = sanitizeContextObject(entry.context);
    const contextJson = JSON.stringify(contextObj).slice(0, 1500);
    const nowIso = new Date().toISOString();

    await db
      .prepare(
        `INSERT INTO error_logs (id, source, severity, message, path, context_json, status, created_at, resolved_at)
         VALUES (?, ?, ?, ?, ?, ?, 'open', ?, NULL)`
      )
      .bind(generateId(), source, severity, message, safePath, contextJson, nowIso)
      .run();
  } catch {
    // Logging must NEVER throw or disrupt live requests
  }
}
