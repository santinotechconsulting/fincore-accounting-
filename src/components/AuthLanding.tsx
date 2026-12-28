import { useState } from 'react';
import { ArrowRight, BookOpen, GitCompare, KeyRound, ShieldCheck } from 'lucide-react';
import { ACCOUNTING_FRAMEWORKS } from '../data/frameworksCatalog';
import { DEMO_EXPIRY_LABEL, getDemoTimeRemaining, isDemoExpired } from '../lib/demoAccess';

interface Props {
  onSignIn: () => void;
  onDemoSignIn: (email: string, code: string) => void;
  signingIn: boolean;
  error: string | null;
  demoError: string | null;
  initialShowDemo?: boolean;
}

export function AuthLanding({
  onSignIn,
  onDemoSignIn,
  signingIn,
  error,
  demoError,
  initialShowDemo = false,
}: Props) {
  const [showDemo, setShowDemo] = useState(initialShowDemo || Boolean(demoError));
  const [demoEmail, setDemoEmail] = useState('');
  const [demoCode, setDemoCode] = useState('');
  const demoStatus = getDemoTimeRemaining();
  const expired = isDemoExpired();

  const handleDemoSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onDemoSignIn(demoEmail, demoCode);
  };
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar Contract: 3 zones, gap-8, single-line controls */}
      <header className="bg-white border-b border-slate-200 px-6 lg:px-10 h-16 flex items-center justify-between gap-8">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          FinCore
        </span>
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <a href="#frameworks" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
            Frameworks
          </a>
          <a href="#multi-gaap" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
            Multi-GAAP
          </a>
          <a href="#controls" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
            Governance
          </a>
        </nav>
        <button
          onClick={onSignIn}
          disabled={signingIn}
          className="px-4 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {signingIn ? 'Signing in…' : 'Sign In'}
        </button>
      </header>

      <main className="flex-1">
        {/* Hero Split */}
        <section className="max-w-6xl mx-auto px-6 lg:px-10 pt-16 pb-14 lg:pt-24 lg:pb-16">
          <div className="max-w-3xl">
            <p className="text-xs font-medium text-emerald-900 tracking-wide">
              Multi-Framework Institutional Accounting
            </p>
            <h1 className="mt-3 text-4xl lg:text-5xl font-semibold tracking-tight text-slate-900 leading-[1.1]">
              One accounting engine built for OHADA, UK GAAP, and IFRS
            </h1>
            <p className="mt-5 text-base lg:text-lg text-slate-600 leading-relaxed max-w-2xl">
              Configure independent accounting environments per organization with framework-specific charts of accounts, posting rules, statutory financial statements, and traceable Multi-GAAP reconciliation layers.
            </p>
            {error && (
              <div className="mt-5 p-3 bg-red-50 border border-red-200 text-sm text-red-800">
                {error}
              </div>
            )}
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                onClick={onSignIn}
                disabled={signingIn}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-emerald-900 hover:bg-emerald-800 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {signingIn ? 'Connecting with Google…' : 'Continue with Google'}
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowDemo((v) => !v)}
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-slate-800 border border-slate-300 bg-white hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <KeyRound className="w-4 h-4 text-emerald-900" />
                Demo Login
              </button>
              <a
                href="#frameworks"
                className="px-5 py-3 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors"
              >
                Review Supported Standards
              </a>
            </div>
            {showDemo && (
              <form
                onSubmit={handleDemoSubmit}
                className="mt-6 max-w-xl bg-white border border-slate-200 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-slate-200">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">14-Day Evaluation Demo Login</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Sandboxed sample workspace · Expires {DEMO_EXPIRY_LABEL}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-mono ${
                      expired ? 'text-red-700' : 'text-emerald-900'
                    }`}
                  >
                    {demoStatus.label}
                  </span>
                </div>
                {(demoError || expired) && (
                  <div className="p-3 bg-red-50 border border-red-200 text-xs text-red-800">
                    {demoError ||
                      `This 14-day demo login expired on ${DEMO_EXPIRY_LABEL} and is no longer usable.`}
                  </div>
                )}
                {!expired && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Demo Email
                        </label>
                        <input
                          type="email"
                          required
                          autoComplete="username"
                          value={demoEmail}
                          onChange={(e) => setDemoEmail(e.target.value)}
                          placeholder="demo@..."
                          className="w-full px-3 py-2 text-xs border border-slate-300 bg-white focus:outline-none focus:border-emerald-900"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Access Code
                        </label>
                        <input
                          type="password"
                          required
                          autoComplete="current-password"
                          value={demoCode}
                          onChange={(e) => setDemoCode(e.target.value)}
                          placeholder="Enter access code"
                          className="w-full px-3 py-2 text-xs font-mono border border-slate-300 bg-white focus:outline-none focus:border-emerald-900"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[11px] text-slate-500">
                        Explores OHADA &amp; UK GAAP sample books without touching live database records.
                      </p>
                      <button
                        type="submit"
                        className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Enter Demo
                      </button>
                    </div>
                  </>
                )}
              </form>
            )}
            <p className="mt-4 text-xs text-slate-500">
              SYSCOHADA Révisé · FRS 102 &amp; FRS 105 · UK-adopted IFRS · IAS 1–40 &amp; IFRS 18 (Jan 2027)
            </p>
          </div>
        </section>

        {/* Supported Frameworks Matrix */}
        <section id="frameworks" className="border-t border-slate-200 bg-white">
          <div className="max-w-6xl mx-auto px-6 lg:px-10 py-14">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-8 border-b border-slate-200">
              <div>
                <h2 className="text-2xl font-semibold text-slate-900">Six Configurable Accounting Environments</h2>
                <p className="mt-2 text-sm text-slate-600">
                  Each organization selects its own framework, currency, fiscal period, and statement layout without altering other entities.
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500 tabular-nums">6 frameworks · 25+ standards tracked</span>
            </div>

            <div className="overflow-x-auto mt-2">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-3 pr-4">Option</th>
                    <th className="py-3 px-4">Framework</th>
                    <th className="py-3 px-4">Primary Jurisdiction</th>
                    <th className="py-3 px-4">Current Basis</th>
                    <th className="py-3 pl-4">Default Currency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {ACCOUNTING_FRAMEWORKS.map((fw) => (
                    <tr key={fw.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-4 pr-4 font-mono text-xs text-slate-500 whitespace-nowrap">{fw.code}</td>
                      <td className="py-4 px-4">
                        <div className="font-semibold text-slate-900">{fw.name}</div>
                        <div className="text-xs text-slate-500 mt-0.5 max-w-md">{fw.description}</div>
                      </td>
                      <td className="py-4 px-4 text-slate-700">{fw.jurisdictionScope}</td>
                      <td className="py-4 px-4 text-slate-700 font-mono text-xs">{fw.currentVersion}</td>
                      <td className="py-4 pl-4 font-mono text-xs text-slate-700">{fw.defaultCurrency}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Architecture Principles */}
        <section id="multi-gaap" className="border-t border-slate-200 bg-slate-50">
          <div className="max-w-6xl mx-auto px-6 lg:px-10 py-14">
            <div id="controls" className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="bg-white border border-slate-200 p-6">
                <BookOpen className="w-5 h-5 text-emerald-900" />
                <h3 className="mt-4 text-base font-semibold text-slate-900">Distinct Rule Engines</h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Separates FRS 102 from FRS 105, integrates IAS within IFRS, and honors SYSCOHADA Normal &amp; SMT statutory layouts with Cameroon tax accounts.
                </p>
              </div>
              <div className="bg-white border border-slate-200 p-6">
                <GitCompare className="w-5 h-5 text-emerald-900" />
                <h3 className="mt-4 text-base font-semibold text-slate-900">Non-Destructive Multi-GAAP</h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Maintain primary books under OHADA or UK GAAP while posting traceable IFRS adjustment layers (e.g., IFRS 16 leases, IFRS 9 ECL) without mutating statutory records.
                </p>
              </div>
              <div className="bg-white border border-slate-200 p-6">
                <ShieldCheck className="w-5 h-5 text-emerald-900" />
                <h3 className="mt-4 text-base font-semibold text-slate-900">Audited Framework Switching</h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Framework transitions preserve historical ledgers, generate backup references, flag incompatible treatments, and require explicit approval before activation.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white px-6 lg:px-10 py-6">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-slate-500">
          <span>FinCore Accounting — Multi-Framework Accounting Platform</span>
          <span>Professional accounting review is required for statutory compliance.</span>
        </div>
      </footer>
    </div>
  );
}
