import { RefreshCw, Wrench } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { apiFetch, type PublicConfig } from '../lib/api';
import { usePageResumeRefresh } from '../lib/usePageResumeRefresh';
import { BrandMark } from './BrandMark';

interface SiteConfigContextValue {
  loaded: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  registrationsEnabled: boolean;
  supportEmail: string;
  payoutScheduleText: string;
  refreshSiteConfig: () => Promise<void>;
}

const DEFAULT_VALUE: SiteConfigContextValue = {
  loaded: false,
  maintenanceMode: false,
  maintenanceMessage: 'TAP9JA is undergoing brief scheduled maintenance. Please check back shortly.',
  registrationsEnabled: true,
  supportEmail: '',
  payoutScheduleText: 'Payouts are processed every Friday to your Nigerian bank account.',
  refreshSiteConfig: async () => {},
};

const SiteConfigContext = createContext<SiteConfigContextValue>(DEFAULT_VALUE);

export function useSiteConfig() {
  return useContext(SiteConfigContext);
}

export function SiteConfigGate({ children }: { children: ReactNode }) {
  const location = useLocation();
  const isAdminRoute = location.pathname === '/admin' || location.pathname.startsWith('/admin/');

  const [config, setConfig] = useState<Omit<SiteConfigContextValue, 'refreshSiteConfig'>>({
    loaded: false,
    maintenanceMode: false,
    maintenanceMessage: DEFAULT_VALUE.maintenanceMessage,
    registrationsEnabled: true,
    supportEmail: '',
    payoutScheduleText: DEFAULT_VALUE.payoutScheduleText,
  });
  const [refreshing, setRefreshing] = useState(false);

  const fetchConfig = useCallback(async () => {
    try {
      const res = await apiFetch<PublicConfig>('/api/config', {
        authMode: 'none',
        cache: 'no-store',
      });
      setConfig({
        loaded: true,
        maintenanceMode: Boolean(res.maintenanceMode),
        maintenanceMessage: res.maintenanceMessage || DEFAULT_VALUE.maintenanceMessage,
        registrationsEnabled: res.registrationsEnabled !== false,
        supportEmail: res.supportEmail || '',
        payoutScheduleText: res.payoutScheduleText || DEFAULT_VALUE.payoutScheduleText,
      });
    } catch {
      // Never lock out users on a transient network blink
      setConfig((prev) => ({ ...prev, loaded: true }));
    }
  }, []);

  useEffect(() => {
    fetchConfig();
  }, [fetchConfig]);

  usePageResumeRefresh(fetchConfig, { enabled: true, minIntervalMs: 3000 });

  const handleRetry = async () => {
    setRefreshing(true);
    try {
      await fetchConfig();
    } finally {
      setRefreshing(false);
    }
  };

  const contextValue: SiteConfigContextValue = {
    ...config,
    refreshSiteConfig: fetchConfig,
  };

  if (config.maintenanceMode && !isAdminRoute) {
    return (
      <SiteConfigContext.Provider value={contextValue}>
        <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col items-center justify-center px-6 py-16 text-center">
          <BrandMark />
          <div className="mt-8 w-full max-w-md rounded-3xl bg-white border border-slate-200 p-8 space-y-4 shadow-sm">
            <div className="mx-auto h-12 w-12 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center">
              <Wrench className="h-6 w-6" />
            </div>
            <h1
              className="text-2xl font-display font-extrabold tracking-tight text-slate-950"
              style={{ textWrap: 'balance' }}
            >
              We&apos;ll be right back
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">{config.maintenanceMessage}</p>
            {config.supportEmail && (
              <p className="text-xs text-slate-500">
                Urgent inquiries:{' '}
                <a
                  href={`mailto:${encodeURIComponent(config.supportEmail)}`}
                  className="font-semibold text-emerald-700 hover:underline"
                >
                  {config.supportEmail}
                </a>
              </p>
            )}
            <div className="pt-2">
              <button
                type="button"
                onClick={handleRetry}
                disabled={refreshing}
                className="h-10 px-5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>{refreshing ? 'Checking...' : 'Check again'}</span>
              </button>
            </div>
          </div>
          <p className="mt-6 text-xs text-slate-400">© {new Date().getFullYear()} TAP9JA.com</p>
        </div>
      </SiteConfigContext.Provider>
    );
  }

  return <SiteConfigContext.Provider value={contextValue}>{children}</SiteConfigContext.Provider>;
}
