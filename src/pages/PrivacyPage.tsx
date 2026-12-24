import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { BrandMark } from '../components/BrandMark';

const PRIVACY_SECTIONS = [
  {
    title: '01. Our Commitment Under the NDPR & NDPA',
    paragraphs: [
      'TAP9JA respects your privacy and handles personal data in alignment with the Nigeria Data Protection Regulation (NDPR) and the Nigeria Data Protection Act (NDPA). This policy explains what we collect, why we collect it, and the rights you have over your data.',
    ],
  },
  {
    title: '02. Information You Provide',
    paragraphs: [
      'When you create a creator account, we store your display name, username, email address, hashed password (secured using salted PBKDF2 hashing), profile bio, avatar link, social/music links, and optional WhatsApp number.',
      'If you choose to receive payouts, we store the bank name, bank code, account number, and account name you enter so payouts can be processed every Friday. When you contact support or report a profile, we store your submitted name, email, category, subject, and message to respond and investigate.',
    ],
  },
  {
    title: '03. Payments & Paystack Processing',
    paragraphs: [
      'All Naira tips, Pro 30-day upgrades, platform support donations, and Digital Store purchases are processed directly by Paystack. TAP9JA never receives or stores your card number, CVV, bank PIN, or card expiry details.',
      'We keep transaction references, amounts, timestamps, masked buyer/supporter email labels for creator visibility, and delivery confirmation status so we can credit balances accurately and verify disputes.',
    ],
  },
  {
    title: '04. Hashed Anti-Abuse Signals & Rate Limiting',
    paragraphs: [
      'To protect creators from spam, impersonation, and multi-account abuse, TAP9JA processes technical signals such as IP addresses, browser fingerprints, and device tokens strictly as one-way cryptographic hashes. Raw IP addresses are never stored in our database.',
      'Hashed rate-limiting counters are used temporarily to block automated password guessing, excessive form submissions, and denial-of-service abuse.',
    ],
  },
  {
    title: '05. Cookies, localStorage & Analytics',
    paragraphs: [
      'We use browser localStorage strictly to keep you signed in securely, remember dismissed announcement banners, and enforce ad/promo display cooldowns on Free plan pages. We do not sell your personal information to third-party data brokers.',
      'Public profile views and link clicks are counted in aggregate so creators can track page performance in their Dashboard.',
    ],
  },
  {
    title: '06. Your Rights & Account Deletion',
    paragraphs: [
      'You may access and edit your profile information, change your password, disable tipping, or permanently delete your account directly from your Dashboard under Edit Profile.',
      'When you delete your account, we immediately remove your profile, links, store listings, notifications, analytics events, verification codes, and password reset records. Limited financial ledger records (tips, product sales, Pro payments, and completed payouts) and non-personal hashed anti-abuse tokens may be retained strictly for accounting, legal compliance, and fraud prevention.',
    ],
  },
  {
    title: '07. Privacy Requests & Questions',
    paragraphs: [
      'If you would like to request assistance with your personal data, report a privacy violation, or ask a question about this policy, please reach out through our Contact Support page.',
    ],
  },
];

export default function PrivacyPage() {
  useEffect(() => {
    document.title = 'Privacy Policy — TAP9JA';
    window.scrollTo(0, 0);
  }, []);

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
            <Link to="/privacy" className="text-slate-950 font-semibold whitespace-nowrap shrink-0">
              Privacy
            </Link>
            <Link to="/contact" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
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

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <div className="mb-10 space-y-3">
          <p className="text-xs font-medium text-slate-500">
            NDPR-Aligned · Last updated December 2026
          </p>
          <h1
            className="text-3xl sm:text-4xl font-display font-extrabold tracking-tight text-slate-950"
            style={{ textWrap: 'balance' }}
          >
            Privacy Policy
          </h1>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-2xl">
            How TAP9JA protects your account details, uses Paystack for payments, keeps anti-abuse signals hashed, and honors your deletion rights.
          </p>
        </div>

        <article className="rounded-3xl bg-white border border-slate-200 divide-y divide-slate-100">
          {PRIVACY_SECTIONS.map((section) => (
            <section key={section.title} className="p-6 sm:p-8 space-y-3">
              <h2 className="text-lg font-display font-bold text-slate-950">{section.title}</h2>
              {section.paragraphs.map((text, idx) => (
                <p key={idx} className="text-sm sm:text-[15px] text-slate-600 leading-relaxed max-w-[70ch]">
                  {text}
                </p>
              ))}
              {section.title.startsWith('07.') && (
                <div className="pt-2">
                  <Link
                    to="/contact"
                    className="inline-flex items-center px-5 py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
                  >
                    Contact Support
                  </Link>
                </div>
              )}
            </section>
          ))}
        </article>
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
            <Link to="/privacy" className="text-slate-900 font-semibold">
              Privacy
            </Link>
            <Link to="/contact" className="hover:text-slate-900">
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
