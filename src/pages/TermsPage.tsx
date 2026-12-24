import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { BrandMark } from '../components/BrandMark';

const TERMS_SECTIONS = [
  {
    title: '01. Using TAP9JA',
    paragraphs: [
      'TAP9JA provides link-in-bio pages, embedded media sections, Naira tipping, and digital product storefronts for creators, artists, and online vendors. By creating an account or using any page on TAP9JA, you agree to these terms.',
      'You must be at least 18 years old, or have permission from a parent or legal guardian, to receive payouts or sell digital products on the platform. You are responsible for keeping your password confidential and for all activity under your account.',
    ],
  },
  {
    title: '02. Free Plan & TAP9JA Pro (30-Day Billing)',
    paragraphs: [
      'The Free starter plan is available at ₦0 per month and includes up to 5 active links, 1 music embed, Light and Dark themes, Paystack Tip Jar access, a QR code, and a TAP9JA footer watermark. Free creator pages may display platform ads or promotional placements.',
      'TAP9JA Pro costs ₦1,000 per 30 days and is billed as a one-time 30-day pass via Paystack rather than an automatic recurring debit unless otherwise stated at checkout. Pro unlocks unlimited links, dual YouTube and Spotify embeds, all 5 themes, a verified blue tick, full 7-day analytics, watermark removal, and ad-free viewing.',
      'If your 30-day Pro pass expires without renewal, your page stays online and automatically reverts to Free plan limits (showing your first 5 links and standard theme) until you renew.',
    ],
  },
  {
    title: '03. Platform Fees & Digital Store Rules',
    paragraphs: [
      'For every verified Paystack tip and Digital Store sale, TAP9JA retains a 10% platform service fee and credits 90% of the gross payment to your Pending Balance. Third-party payment processing fees may apply according to Paystack policies.',
      'When listing digital products (files, videos, courses, or links), you confirm that you own the rights or have permission to sell them and that your delivery link works reliably. Delivery links are strictly private and released only to buyers after server-side payment verification.',
    ],
  },
  {
    title: '04. Friday Payouts & Bank Details',
    paragraphs: [
      'Creators may request payouts from their Dashboard once they have a positive Pending Balance and valid Nigerian bank account details on file (including Access, GTB, UBA, First Bank, Kuda, OPay, or other supported banks).',
      'Payout requests are reviewed and processed by the TAP9JA team every Friday. Please double-check your bank name, account number, and account name before requesting a payout, as TAP9JA is not responsible for transfers sent to incorrect details supplied by the account owner.',
      'TAP9JA may temporarily hold or review payouts if there is suspected payment fraud, chargeback risk, impersonation, or a breach of these terms.',
    ],
  },
  {
    title: '05. Prohibited Content & Anti-Abuse',
    paragraphs: [
      'You may not use TAP9JA to host, promote, or sell scams, phishing links, impersonation pages, counterfeit goods, malware, hate speech, harassment, illegal drugs, non-consensual explicit media, or any content prohibited by Nigerian law.',
      'Creating multiple accounts to evade free-plan limits, using disposable email services for abuse, or attempting to exploit payment or verification systems may result in account restriction, link or product removal, or permanent termination without notice.',
    ],
  },
  {
    title: '06. Account Changes, Suspension & Deletion',
    paragraphs: [
      'You may update your profile, disable your Tip Jar, change your password, or permanently delete your account at any time from your Dashboard. Deleting your account removes your public bio page, links, products, and notifications immediately.',
      'TAP9JA retains minimal transaction and payout ledger records where required for accounting, dispute resolution, and fraud prevention. We reserve the right to update these terms as the platform grows, with the updated date reflected at the top of this page.',
    ],
  },
  {
    title: '07. Contact & Reporting',
    paragraphs: [
      'If you have questions about these terms, need payout assistance, or want to report a fraudulent or abusive profile, please submit a request through our Contact Support & Report page.',
    ],
  },
];

export default function TermsPage() {
  useEffect(() => {
    document.title = 'Terms of Service — TAP9JA';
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
            <Link to="/terms" className="text-slate-950 font-semibold whitespace-nowrap shrink-0">
              Terms
            </Link>
            <Link to="/privacy" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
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
            Legal · Last updated December 2026
          </p>
          <h1
            className="text-3xl sm:text-4xl font-display font-extrabold tracking-tight text-slate-950"
            style={{ textWrap: 'balance' }}
          >
            Terms of Service
          </h1>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-2xl">
            Plain-language rules covering free and Pro 30-day plans, the 10% platform fee, Friday bank payouts, and acceptable use on TAP9JA.
          </p>
        </div>

        <article className="rounded-3xl bg-white border border-slate-200 divide-y divide-slate-100">
          {TERMS_SECTIONS.map((section) => (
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
                    Contact Support &amp; Report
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
            <Link to="/terms" className="text-slate-900 font-semibold">
              Terms
            </Link>
            <Link to="/privacy" className="hover:text-slate-900">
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
