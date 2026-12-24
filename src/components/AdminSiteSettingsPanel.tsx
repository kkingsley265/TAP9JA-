import { AlertTriangle, Loader2, RefreshCw, Settings } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiFetch, type AdminSiteSettings } from '../lib/api';

export function AdminSiteSettingsPanel({ onMessage }: { onMessage?: (msg: string) => void }) {
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState(
    'TAP9JA is undergoing brief scheduled maintenance. Please check back shortly.'
  );
  const [registrationsEnabled, setRegistrationsEnabled] = useState(true);
  const [supportEmail, setSupportEmail] = useState('');
  const [payoutScheduleText, setPayoutScheduleText] = useState(
    'Payouts are processed every Friday to your Nigerian bank account.'
  );
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<AdminSiteSettings>('/api/admin/site-settings', {
        authMode: 'admin',
      });
      setMaintenanceMode(Boolean(res.maintenanceMode));
      setMaintenanceMessage(
        res.maintenanceMessage ||
          'TAP9JA is undergoing brief scheduled maintenance. Please check back shortly.'
      );
      setRegistrationsEnabled(res.registrationsEnabled !== false);
      setSupportEmail(res.supportEmail || '');
      setPayoutScheduleText(
        res.payoutScheduleText ||
          'Payouts are processed every Friday to your Nigerian bank account.'
      );
      setUpdatedAt(res.updatedAt || null);
    } catch (err) {
      onMessage?.(err instanceof Error ? err.message : 'Failed to load site settings.');
    } finally {
      setLoading(false);
    }
  }, [onMessage]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<AdminSiteSettings>('/api/admin/site-settings', {
        method: 'PUT',
        authMode: 'admin',
        body: JSON.stringify({
          maintenanceMode,
          maintenanceMessage: maintenanceMessage.trim(),
          registrationsEnabled,
          supportEmail: supportEmail.trim(),
          payoutScheduleText: payoutScheduleText.trim(),
        }),
      });
      setMaintenanceMode(Boolean(res.maintenanceMode));
      setMaintenanceMessage(res.maintenanceMessage);
      setRegistrationsEnabled(res.registrationsEnabled !== false);
      setSupportEmail(res.supportEmail || '');
      setPayoutScheduleText(res.payoutScheduleText);
      setUpdatedAt(res.updatedAt || null);
      onMessage?.(
        res.maintenanceMode
          ? 'Site settings saved. Maintenance Mode is ON (Admin remains fully accessible).'
          : 'Site settings saved successfully.'
      );
    } catch (err) {
      onMessage?.(err instanceof Error ? err.message : 'Failed to save site settings.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-3xl bg-white border border-slate-200 p-12 flex justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="rounded-3xl bg-white border border-slate-200 p-6 sm:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
        <div className="flex items-start gap-3">
          <Settings className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-lg font-display font-bold text-slate-950">Site Controls &amp; Platform Settings</h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Control maintenance mode, new creator signups, public support contact, and payout schedule wording.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadSettings}
          disabled={loading || saving}
          className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer self-start sm:self-center"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Maintenance Mode */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-display font-bold text-slate-900">Maintenance Mode</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Shows a temporary maintenance notice to visitors and creators. Admin access stays 100% unlocked.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={maintenanceMode}
            onClick={() => setMaintenanceMode((prev) => !prev)}
            className={`h-10 px-5 rounded-2xl text-xs font-bold transition-colors shrink-0 cursor-pointer ${
              maintenanceMode
                ? 'bg-amber-600 text-white hover:bg-amber-700'
                : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
            }`}
          >
            {maintenanceMode ? 'Maintenance: ON' : 'Maintenance: OFF'}
          </button>
        </div>

        {maintenanceMode && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 flex items-start gap-2.5 text-xs text-amber-950">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              When saved, public pages, signups, and creator dashboards display your maintenance message.{' '}
              <span className="font-semibold">/admin</span> and <span className="font-semibold">/api/admin/*</span> remain fully accessible.
            </p>
          </div>
        )}

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="site-maint-msg" className="text-xs font-semibold text-slate-700">
              Maintenance Message
            </label>
            <span className="text-[11px] font-mono-nums text-slate-400">{maintenanceMessage.length}/400</span>
          </div>
          <textarea
            id="site-maint-msg"
            rows={2}
            maxLength={400}
            value={maintenanceMessage}
            onChange={(e) => setMaintenanceMessage(e.target.value)}
            className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 resize-none"
          />
        </div>
      </div>

      {/* New Registrations Toggle */}
      <div className="pt-5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-display font-bold text-slate-900">Allow New Registrations</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Turn off to temporarily pause new creator signups on /register while existing creators keep logging in normally.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={registrationsEnabled}
          onClick={() => setRegistrationsEnabled((prev) => !prev)}
          className={`h-10 px-5 rounded-2xl text-xs font-bold transition-colors shrink-0 cursor-pointer ${
            registrationsEnabled
              ? 'bg-emerald-600 text-white hover:bg-emerald-700'
              : 'bg-red-600 text-white hover:bg-red-700'
          }`}
        >
          {registrationsEnabled ? 'Signups: OPEN' : 'Signups: PAUSED'}
        </button>
      </div>

      {/* Support Email & Payout Schedule */}
      <div className="pt-5 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label htmlFor="site-support-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Public Support Email (Optional)
          </label>
          <input
            id="site-support-email"
            type="email"
            maxLength={160}
            value={supportEmail}
            onChange={(e) => setSupportEmail(e.target.value)}
            placeholder="support@yourdomain.com"
            className="w-full h-11 px-4 rounded-2xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
          />
          <p className="text-[11px] text-slate-500 mt-1">
            Shown on the maintenance screen when set. Leave blank to hide.
          </p>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="site-payout-text" className="text-xs font-semibold text-slate-700">
              Payout Schedule Text
            </label>
            <span className="text-[11px] font-mono-nums text-slate-400">{payoutScheduleText.length}/240</span>
          </div>
          <input
            id="site-payout-text"
            type="text"
            maxLength={240}
            value={payoutScheduleText}
            onChange={(e) => setPayoutScheduleText(e.target.value)}
            placeholder="Payouts are processed every Friday..."
            className="w-full h-11 px-4 rounded-2xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
          />
        </div>
      </div>

      <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
        <span className="text-[11px] font-mono-nums text-slate-500">
          {updatedAt ? `Last updated: ${new Date(updatedAt).toLocaleString('en-NG')}` : 'Using default site settings'}
        </span>
        <button
          type="submit"
          disabled={saving}
          className="h-11 px-7 rounded-2xl bg-gradient-to-r from-emerald-600 to-purple-700 text-white text-sm font-semibold hover:opacity-95 transition-opacity inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
        >
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          Save Site Settings
        </button>
      </div>
    </form>
  );
}
