import { CheckCircle2, Loader2, ShieldAlert } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BrandMark } from '../components/BrandMark';
import { apiFetch, type SupportTicketType } from '../lib/api';

const TICKET_TYPES: Array<{ id: SupportTicketType; label: string; hint: string }> = [
  { id: 'support', label: 'General Support', hint: 'Account help, links, embeds, or bugs' },
  { id: 'payout_help', label: 'Payout Help', hint: 'Bank details, Friday transfers, or Pro billing' },
  { id: 'report_profile', label: 'Report a Profile', hint: 'Scams, impersonation, or prohibited content' },
];

export default function ContactPage() {
  const [searchParams] = useSearchParams();
  const reportParam = (searchParams.get('report') || '').trim().replace(/^@+/, '').toLowerCase();

  const [ticketType, setTicketType] = useState<SupportTicketType>(
    reportParam ? 'report_profile' : 'support'
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [targetUsername, setTargetUsername] = useState(reportParam);
  const [subject, setSubject] = useState(
    reportParam ? `Report profile @${reportParam}` : ''
  );
  const [message, setMessage] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedId, setSubmittedId] = useState<string | null>(null);

  useEffect(() => {
    document.title = reportParam ? `Report @${reportParam} — TAP9JA` : 'Contact Support — TAP9JA';
    window.scrollTo(0, 0);
  }, [reportParam]);

  useEffect(() => {
    if (reportParam) {
      setTicketType('report_profile');
      setTargetUsername(reportParam);
      setSubject((prev) => prev || `Report profile @${reportParam}`);
    }
  }, [reportParam]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ ok: boolean; id: string }>('/api/public/support', {
        method: 'POST',
        authMode: 'none',
        body: JSON.stringify({
          ticket_type: ticketType,
          name: name.trim(),
          email: email.trim(),
          target_username: targetUsername.trim().replace(/^@+/, ''),
          subject: subject.trim(),
          message: message.trim(),
        }),
      });
      setSubmittedId(res.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send your request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setSubmittedId(null);
    setError('');
    setName('');
    setEmail('');
    setTargetUsername('');
    setSubject('');
    setMessage('');
    setTicketType('support');
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <Link to="/" className="whitespace-nowrap shrink-0">
            <BrandMark />
          </Link>
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <Link to="/" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Home
            </Link>
            <Link to="/terms" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Terms
            </Link>
            <Link to="/privacy" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Privacy
            </Link>
            <Link to="/contact" className="text-slate-950 font-semibold whitespace-nowrap shrink-0">
              Contact
            </Link>
          </nav>
          <div className="flex items-center gap-3 shrink-0">
            <Link
              to="/register"
              className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-600 to-purple-700 text-white text-xs sm:text-sm font-semibold hover:opacity-95 transition-opacity whitespace-nowrap shrink-0"
            >
              Create Free Link
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <div className="mb-8 space-y-2.5">
          <p className="text-xs font-medium text-slate-500">
            Support &amp; Safety · Reviewed by the TAP9JA team
          </p>
          <h1
            className="text-3xl sm:text-4xl font-display font-extrabold tracking-tight text-slate-950"
            style={{ textWrap: 'balance' }}
          >
            Contact Support &amp; Report Abuse
          </h1>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            Need help with your account or Friday payout, or spotted a suspicious profile? Send us a message below.
          </p>
        </div>

        {submittedId ? (
          <div className="rounded-3xl bg-white border border-slate-200 p-8 text-center space-y-4">
            <div className="mx-auto h-12 w-12 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <h2 className="text-xl font-display font-bold text-slate-950">Request received</h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
              Thank you for reaching out. Our team has logged your request and will review it shortly.
            </p>
            <p className="text-xs font-mono-nums text-slate-500">
              Reference ID: {submittedId.slice(0, 12)}
            </p>
            <div className="pt-3 flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/"
                className="h-11 px-6 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold inline-flex items-center transition-colors"
              >
                Back to Home
              </Link>
              <button
                type="button"
                onClick={resetForm}
                className="h-11 px-6 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold cursor-pointer transition-colors"
              >
                Send Another Message
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="rounded-3xl bg-white border border-slate-200 p-6 sm:p-8 space-y-5">
            {/* Category Selector */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">How can we help?</label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {TICKET_TYPES.map((item) => {
                  const active = ticketType === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTicketType(item.id)}
                      className={`p-3 rounded-2xl border text-left transition-colors cursor-pointer ${
                        active
                          ? item.id === 'report_profile'
                            ? 'bg-red-50 border-red-300 text-red-950'
                            : 'bg-emerald-50 border-emerald-300 text-emerald-950'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span className="block text-xs font-bold">{item.label}</span>
                      <span className="block text-[11px] opacity-80 mt-0.5 leading-snug">{item.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {ticketType === 'report_profile' && (
              <div className="rounded-2xl bg-red-50 border border-red-200 p-3.5 flex items-start gap-2.5 text-xs text-red-900">
                <ShieldAlert className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  Include the TAP9JA username and explain clearly what violates our Terms (for example, impersonation, scam link, or unauthorized payment request).
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="contact-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Your Name
                </label>
                <input
                  id="contact-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full name"
                  className="w-full h-11 px-4 rounded-2xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                />
              </div>
              <div>
                <label htmlFor="contact-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Email Address
                </label>
                <input
                  id="contact-email"
                  type="email"
                  required
                  maxLength={160}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full h-11 px-4 rounded-2xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                />
              </div>
            </div>

            <div>
              <label htmlFor="contact-target" className="block text-xs font-semibold text-slate-700 mb-1.5">
                {ticketType === 'report_profile' ? 'Profile Username to Report' : 'Your TAP9JA Username (Optional)'}
              </label>
              <div className="flex items-center rounded-2xl border border-slate-200 bg-slate-50 focus-within:bg-white focus-within:ring-2 focus-within:ring-emerald-500/30 overflow-hidden">
                <span className="pl-4 pr-1 text-sm font-semibold text-slate-400 select-none">@</span>
                <input
                  id="contact-target"
                  type="text"
                  maxLength={32}
                  value={targetUsername}
                  onChange={(e) => setTargetUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, ''))}
                  placeholder="username"
                  className="w-full h-11 pr-4 bg-transparent text-sm focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="contact-subject" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Subject
              </label>
              <input
                id="contact-subject"
                type="text"
                required
                minLength={3}
                maxLength={140}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Brief summary of your request"
                className="w-full h-11 px-4 rounded-2xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="contact-message" className="text-xs font-semibold text-slate-700">
                  Message
                </label>
                <span className="text-[11px] font-mono-nums text-slate-400">{message.length}/2000</span>
              </div>
              <textarea
                id="contact-message"
                required
                minLength={10}
                maxLength={2000}
                rows={5}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Share as much detail as possible so we can help quickly..."
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 resize-y"
              />
            </div>

            {error && (
              <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-medium text-red-900">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 rounded-2xl bg-gradient-to-r from-emerald-600 to-purple-700 text-white text-sm font-semibold hover:opacity-95 transition-opacity inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {ticketType === 'report_profile' ? 'Submit Abuse Report' : 'Send Support Request'}
            </button>
          </form>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandMark size="sm" />
            <span className="text-xs text-slate-500">One Link. All Your Hustle.</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-5 text-xs font-medium text-slate-500">
            <Link to="/terms" className="hover:text-slate-900">
              Terms
            </Link>
            <Link to="/privacy" className="hover:text-slate-900">
              Privacy
            </Link>
            <Link to="/contact" className="text-slate-900 font-semibold">
              Contact
            </Link>
            <Link to="/login" className="hover:text-slate-900">
              Creator Login
            </Link>
            <span>© {new Date().getFullYear()} TAP9JA.com</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
