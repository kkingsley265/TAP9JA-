import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { BrandMark } from '../components/BrandMark';

export default function NotFoundPage() {
  useEffect(() => {
    document.title = 'Page Not Found — TAP9JA';
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="bg-white/90 border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <Link to="/" className="whitespace-nowrap shrink-0">
            <BrandMark />
          </Link>
          <div className="flex items-center gap-3 shrink-0">
            <Link
              to="/login"
              className="px-4 py-2 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              Log in
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center px-6 py-16 text-center">
        <p className="text-xs font-mono-nums font-semibold text-emerald-700">Error 404</p>
        <h1
          className="text-4xl sm:text-5xl font-display font-extrabold tracking-tight text-slate-950 mt-2"
          style={{ textWrap: 'balance' }}
        >
          Page not found
        </h1>
        <p className="text-sm sm:text-base text-slate-600 mt-3 max-w-md leading-relaxed">
          The page you are looking for does not exist or may have moved. Head back home or sign in to your creator dashboard.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/"
            className="h-11 px-6 rounded-2xl bg-gradient-to-r from-emerald-600 to-purple-700 text-white text-sm font-semibold hover:opacity-95 transition-opacity inline-flex items-center whitespace-nowrap"
          >
            Go to Home
          </Link>
          <Link
            to="/login"
            className="h-11 px-6 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-900 text-sm font-semibold inline-flex items-center whitespace-nowrap transition-colors"
          >
            Creator Login
          </Link>
          <Link
            to="/contact"
            className="h-11 px-6 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold inline-flex items-center whitespace-nowrap transition-colors"
          >
            Contact Support
          </Link>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-wrap items-center justify-center gap-5 text-xs font-medium text-slate-500">
          <Link to="/terms" className="hover:text-slate-900">
            Terms
          </Link>
          <Link to="/privacy" className="hover:text-slate-900">
            Privacy
          </Link>
          <Link to="/contact" className="hover:text-slate-900">
            Contact
          </Link>
          <span>© {new Date().getFullYear()} TAP9JA.com</span>
        </div>
      </footer>
    </div>
  );
}
