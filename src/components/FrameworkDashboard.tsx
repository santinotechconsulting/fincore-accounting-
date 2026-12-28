import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight } from 'lucide-react';
import {
  AccountMapping,
  AppSection,
  ChartOfAccount,
  GaapAdjustmentEntry,
  JournalEntry,
  Organization,
} from '../types/accounting';
import {
  formatMoney,
  FRAMEWORK_MAP,
  getFrameworkDisplayName,
} from '../data/frameworksCatalog';
import {
  ComplianceCheckItem,
  FinancialStatementsResult,
} from '../lib/accountingEngine';
import {
  ACCOUNTING_STANDARDS_SEED,
  STANDARDS_EFFECTIVE_DATES_SEED,
} from '../data/standardsLibrary';

interface Props {
  org: Organization;
  statements: FinancialStatementsResult;
  accounts: ChartOfAccount[];
  mappings: AccountMapping[];
  journals: JournalEntry[];
  adjustments: GaapAdjustmentEntry[];
  complianceChecks: ComplianceCheckItem[];
  onNavigate: (section: AppSection) => void;
}

export function FrameworkDashboard({
  org,
  statements,
  accounts,
  mappings,
  journals,
  adjustments,
  complianceChecks,
  onNavigate,
}: Props) {
  const fw = FRAMEWORK_MAP[org.primaryFrameworkId];
  const currency = org.presentationCurrency || org.functionalCurrency;
  const activeAccounts = accounts.filter((a) => a.isActive && a.frameworkId === org.primaryFrameworkId);
  const mappedCodes = new Set(
    mappings
      .filter((m) => m.sourceFrameworkId === org.primaryFrameworkId)
      .map((m) => m.sourceAccountCode)
  );
  const unmappedCount = activeAccounts.filter((a) => !mappedCodes.has(a.code)).length;
  const pendingAdjustments = adjustments.filter((a) => a.status !== 'approved').length;

  const applicableStandards = ACCOUNTING_STANDARDS_SEED.filter((s) => {
    if (org.primaryFrameworkId === 'ifrs' || org.primaryFrameworkId === 'uk_adopted_ifrs') {
      return s.frameworkId === 'ifrs' || s.frameworkId === 'ias_component' || (org.primaryFrameworkId === 'uk_adopted_ifrs' && s.frameworkId === 'uk_adopted_ifrs');
    }
    if (org.primaryFrameworkId === 'ias_component') {
      return s.frameworkId === 'ias_component' || s.frameworkId === 'ifrs';
    }
    return s.frameworkId === org.primaryFrameworkId;
  });

  const upcomingChanges = STANDARDS_EFFECTIVE_DATES_SEED.filter(
    (d) =>
      d.effectiveFrom >= '2026-01-01' &&
      (d.frameworkId === org.primaryFrameworkId ||
        ((org.primaryFrameworkId === 'ifrs' || org.primaryFrameworkId === 'uk_adopted_ifrs' || org.primaryFrameworkId === 'ias_component') &&
          (d.frameworkId === 'ifrs' || d.frameworkId === 'ias_component')))
  );

  const passCount = complianceChecks.filter((c) => c.status === 'pass').length;
  const issueCount = complianceChecks.filter((c) => c.status === 'issue').length;

  const balanceChartData = [
    { name: 'Assets', value: Math.max(0, Math.round(statements.totalAssets)) },
    { name: 'Liabilities', value: Math.max(0, Math.round(statements.totalLiabilities)) },
    { name: 'Equity', value: Math.max(0, Math.round(statements.totalEquity)) },
    { name: 'Cash', value: Math.max(0, Math.round(statements.endingCash)) },
  ];

  return (
    <div className="space-y-8">
      {/* Framework Context Header */}
      <div className="bg-white border border-slate-200 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div>
          <p className="text-xs text-slate-500">
            Active Accounting Framework · {org.country} · FY {org.fiscalYear}
          </p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-900">
            {getFrameworkDisplayName(org.primaryFrameworkId, org.frameworkVariant)}
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            {fw.issuingBody} · Version {fw.currentVersion} · Currency {currency}
            {org.earlyAdoptIfrs18 ? ' · Early-adopted IFRS 18' : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            onClick={() => onNavigate('journals')}
            className="px-4 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            Post Journal Entry
          </button>
          <button
            onClick={() => onNavigate('reports')}
            className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            Open Financial Reports
          </button>
        </div>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-5">
          <div className="text-xs text-slate-500">Total Assets</div>
          <div className="mt-2 text-xl lg:text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatMoney(statements.totalAssets, currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {statements.isBalanced ? 'Trial Balance balanced' : 'Out of balance'}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">Net Period Result</div>
          <div className="mt-2 text-xl lg:text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatMoney(statements.netIncome, currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {journals.length} journal entry(ies) recorded
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">Total Equity</div>
          <div className="mt-2 text-xl lg:text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatMoney(statements.totalEquity, currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Liabilities: {formatMoney(statements.totalLiabilities, currency)}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">Cash &amp; Equivalents</div>
          <div className="mt-2 text-xl lg:text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatMoney(statements.endingCash, currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Reporting readiness: {passCount}/{complianceChecks.length} checks passed
          </div>
        </div>
      </div>

      {/* Main 2-Column Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Financial Position Chart */}
        <div className="lg:col-span-2 bg-white border border-slate-200 p-6 flex flex-col">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Statement of Financial Position Summary</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Live totals calculated from active {fw.shortName} chart of accounts and posted entries ({currency})
              </p>
            </div>
            <button
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-900 hover:underline cursor-pointer whitespace-nowrap"
            >
              Full Statements <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-64 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={balanceChartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="2 2" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} axisLine={{ stroke: '#CBD5E1' }} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'IBM Plex Mono' }}
                  axisLine={false}
                  tickLine={false}
                  width={74}
                  tickFormatter={(v) => (v >= 1000000 ? `${(v / 1000000).toFixed(0)}M` : v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v))}
                />
                <Tooltip
                  formatter={(v: unknown) => [formatMoney(Number(v) || 0, currency), 'Amount']}
                  contentStyle={{ border: '1px solid #CBD5E1', borderRadius: 0, fontSize: 12 }}
                />
                <Bar dataKey="value" fill="#0F5132" maxBarSize={56} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Readiness & Operational Counters */}
        <div className="bg-white border border-slate-200 p-6 flex flex-col justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900 pb-4 border-b border-slate-200">
              Framework Readiness
            </h3>
            <dl className="divide-y divide-slate-200 text-sm">
              <div className="py-3 flex items-center justify-between gap-2">
                <dt className="text-slate-600">Applicable standards</dt>
                <dd className="font-mono tabular-nums font-medium text-slate-900">{applicableStandards.length}</dd>
              </div>
              <div className="py-3 flex items-center justify-between gap-2">
                <dt className="text-slate-600">Active accounts</dt>
                <dd className="font-mono tabular-nums font-medium text-slate-900">{activeAccounts.length}</dd>
              </div>
              <div className="py-3 flex items-center justify-between gap-2">
                <dt className="text-slate-600">Unmapped accounts</dt>
                <dd className={`font-mono tabular-nums font-medium ${unmappedCount > 0 ? 'text-amber-700' : 'text-emerald-800'}`}>
                  {unmappedCount}
                </dd>
              </div>
              <div className="py-3 flex items-center justify-between gap-2">
                <dt className="text-slate-600">Pending Multi-GAAP adj.</dt>
                <dd className={`font-mono tabular-nums font-medium ${pendingAdjustments > 0 ? 'text-amber-700' : 'text-emerald-800'}`}>
                  {pendingAdjustments}
                </dd>
              </div>
              <div className="py-3 flex items-center justify-between gap-2">
                <dt className="text-slate-600">Validation issues</dt>
                <dd className={`font-mono tabular-nums font-medium ${issueCount > 0 ? 'text-red-700' : 'text-emerald-800'}`}>
                  {issueCount}
                </dd>
              </div>
              <div className="py-3 flex items-center justify-between gap-2">
                <dt className="text-slate-600">Configuration status</dt>
                <dd className="font-medium text-emerald-900">Active</dd>
              </div>
            </dl>
          </div>
          <button
            onClick={() => onNavigate('compliance')}
            className="mt-4 w-full py-2 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Open Compliance Checklist
          </button>
        </div>
      </div>

      {/* Compliance Checklist + Upcoming Standards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 p-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-200">
            <h3 className="text-base font-semibold text-slate-900">Validation Checks</h3>
            <span className="text-xs text-slate-500">Not a statutory guarantee</span>
          </div>
          <ul className="divide-y divide-slate-200 mt-1">
            {complianceChecks.slice(0, 5).map((item) => (
              <li key={item.id} className="py-3 flex items-start justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-slate-900">{item.label}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{item.detail}</div>
                </div>
                <span
                  className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                    item.status === 'pass'
                      ? 'text-emerald-800'
                      : item.status === 'warning'
                      ? 'text-amber-700'
                      : 'text-red-700'
                  }`}
                >
                  {item.status === 'pass' ? 'Passed' : item.status === 'warning' ? 'Review' : 'Action required'}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="bg-white border border-slate-200 p-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-200">
            <h3 className="text-base font-semibold text-slate-900">Upcoming &amp; Recent Standards</h3>
            <button
              onClick={() => onNavigate('standards')}
              className="text-xs font-medium text-emerald-900 hover:underline cursor-pointer"
            >
              Standards Library
            </button>
          </div>
          {upcomingChanges.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">
              No pending effective-date changes registered for the current framework. Review the Standards Library for cross-framework updates.
            </p>
          ) : (
            <ul className="divide-y divide-slate-200 mt-1">
              {upcomingChanges.map((item) => (
                <li key={item.id} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{item.standardReference}</span>
                    <span className="text-xs font-mono text-slate-500 tabular-nums">
                      Effective {item.effectiveFrom}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">{item.changeSummary}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Impact: {item.impactLevel} · {item.earlyAdoptionAllowed ? 'Early adoption permitted' : 'Mandatory effective date'}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
