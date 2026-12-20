const DEVICE_TOKEN_STORAGE_KEY = 'tap9ja_device_token';

async function sha256HexClient(value: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const data = new TextEncoder().encode(value);
      const digest = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // fallback below if Web Crypto unavailable
  }
  // Lightweight deterministic fallback hash if subtle crypto is blocked
  let h1 = 0xdeadbeef ^ value.length;
  let h2 = 0x41c6ce57 ^ value.length;
  for (let i = 0; i < value.length; i++) {
    const ch = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`.repeat(4);
}

function getCanvasSignature(): string {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 220;
    canvas.height = 50;
    const ctx = canvas.getContext('2d');
    if (!ctx) return 'no-canvas';
    ctx.textBaseline = 'top';
    ctx.font = '14px Arial, sans-serif';
    ctx.fillStyle = '#059669';
    ctx.fillRect(10, 6, 80, 24);
    ctx.fillStyle = '#6d28d9';
    ctx.fillText('TAP9JA-fp-v1', 14, 12);
    ctx.strokeStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(150, 25, 16, 0, Math.PI * 2);
    ctx.stroke();
    return canvas.toDataURL();
  } catch {
    return 'canvas-err';
  }
}

function getWebglSignature(): string {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl') as WebGLRenderingContext | null) ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) return 'no-webgl';
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugInfo) {
      const vendor = String(gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) || '');
      const renderer = String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '');
      return `${vendor}|${renderer}`;
    }
    return `${String(gl.getParameter(gl.VENDOR) || '')}|${String(gl.getParameter(gl.RENDERER) || '')}`;
  } catch {
    return 'webgl-err';
  }
}

export async function generateDeviceFingerprint(): Promise<string> {
  try {
    const screenInfo =
      typeof screen !== 'undefined'
        ? `${screen.width}x${screen.height}x${screen.colorDepth}x${window.devicePixelRatio || 1}`
        : 'no-screen';
    let tz = '';
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
      tz = '';
    }
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    const lang = nav ? `${nav.language || ''}|${(nav.languages || []).join(',')}` : '';
    const platform = nav
      ? `${nav.platform || ''}|${nav.hardwareConcurrency || ''}|${(nav as Navigator & { deviceMemory?: number }).deviceMemory || ''}`
      : '';
    const canvasSig = getCanvasSignature();
    const webglSig = getWebglSignature();

    const payload = [canvasSig, webglSig, screenInfo, tz, lang, platform].join('::');
    return await sha256HexClient(payload);
  } catch {
    return '';
  }
}

export function getStoredDeviceToken(): string {
  try {
    return window.localStorage.getItem(DEVICE_TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function storeDeviceToken(token: string | null | undefined): void {
  if (!token) return;
  try {
    window.localStorage.setItem(DEVICE_TOKEN_STORAGE_KEY, token);
  } catch {
    // ignore storage quota / privacy mode failures
  }
}
