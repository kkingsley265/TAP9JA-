const reportedFingerprints = new Map<string, number>();
let totalReportsThisLoad = 0;
let handlersInstalled = false;

const DEDUPE_WINDOW_MS = 60 * 1000;
const MAX_REPORTS_PER_LOAD = 10;

function sanitizeClientMessage(raw: unknown): string {
  return String(raw ?? 'Unknown frontend error')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9]+\b/gi, '[REDACTED_KEY]')
    .replace(/\bre_[A-Za-z0-9_]{12,}\b/g, '[REDACTED_KEY]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_JWT]')
    .slice(0, 350);
}

export function reportFrontendError(
  message: string,
  context?: {
    kind?: string;
    componentStack?: string;
    lineno?: number;
    colno?: number;
  }
): void {
  try {
    if (totalReportsThisLoad >= MAX_REPORTS_PER_LOAD) return;

    const cleanMessage = sanitizeClientMessage(message);
    if (!cleanMessage || cleanMessage === 'Script error.') return;

    // Ignore harmless browser extension or resize-observer noise
    if (/ResizeObserver loop|Non-Error promise rejection captured/i.test(cleanMessage)) {
      return;
    }

    const path = typeof window !== 'undefined' ? window.location.pathname : '';
    const fingerprint = `${path}|${cleanMessage.slice(0, 120)}`;
    const now = Date.now();
    const last = reportedFingerprints.get(fingerprint) || 0;
    if (now - last < DEDUPE_WINDOW_MS) return;

    reportedFingerprints.set(fingerprint, now);
    totalReportsThisLoad += 1;

    const payload = JSON.stringify({
      message: cleanMessage,
      path,
      severity: 'error',
      context: {
        kind: context?.kind || 'runtime',
        lineno: context?.lineno ?? null,
        colno: context?.colno ?? null,
        component: context?.componentStack ? context.componentStack.trim().split('\n')[0]?.slice(0, 140) : '',
      },
    });

    fetch('/api/public/error-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => {
      // Never throw from error reporter
    });
  } catch {
    // Ignore reporter failures
  }
}

export function installGlobalErrorHandlers(): void {
  if (handlersInstalled || typeof window === 'undefined') return;
  handlersInstalled = true;

  window.addEventListener('error', (event) => {
    const msg = event.error instanceof Error ? event.error.message : event.message;
    reportFrontendError(msg || 'Unhandled window error', {
      kind: 'window_error',
      lineno: event.lineno,
      colno: event.colno,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : 'Unhandled promise rejection';
    reportFrontendError(msg, { kind: 'unhandled_rejection' });
  });
}
