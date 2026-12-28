import { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import {
  AccountingPolicySetting,
  FxRate,
  Organization,
  StatementApproval,
} from '../types/accounting';
import {
  formatMoney,
  getFrameworkDisplayName,
} from '../data/frameworksCatalog';
import {
  buildOhadaClosingEntry,
  ComplianceCheckItem,
  exportRowsToCsv,
  FinancialStatementsResult,
  translateFinancialStatements,
} from '../lib/accountingEngine';
import { saveJournalEntry, saveStatementApproval } from '../lib/firestoreService';

interface Props {
  org: Organization;
  statements: FinancialStatementsResult;
  policies: AccountingPolicySetting[];
  approvals: StatementApproval[];
  fxRates?: FxRate[];
  complianceChecks: ComplianceCheckItem[];
  userName: string;
  onRefresh: () => Promise<void>;
}

type ReportTab = 'trial_balance' | 'balance_sheet' | 'income_statement' | 'cash_flow' | 'equity' | 'notes' | 'ratios' | 'closing';

export function FinancialReportsView({
  org,
  statements,
  policies,
  approvals,
  fxRates = [],
  complianceChecks,
  userName,
  onRefresh,
}: Props) {
  const [tab, setTab] = useState<ReportTab>('balance_sheet');
  const [selectedFxId, setSelectedFxId] = useState<string>('');
  const [allocateLegalReserve, setAllocateLegalReserve] = useState(
    org.primaryFrameworkId === 'ohada_syscohada'
  );
  const [reviewNotes, setReviewNotes] = useState('');
  const [signingOff, setSigningOff] = useState(false);
  const [postingClosing, setPostingClosing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const selectedFx = fxRates.find((r) => r.id === selectedFxId);
  const displayStatements = useMemo(() => {
    if (!selectedFx) return statements;
    return translateFinancialStatements(statements, selectedFx);
  }, [statements, selectedFx]);

  const currency = selectedFx ? selectedFx.toCurrency : (org.presentationCurrency || org.functionalCurrency);
  const fw = org.primaryFrameworkId;
  const isCashFlowExempt =
    (fw === 'uk_gaap' && (org.frameworkVariant === 'FRS_105' || org.frameworkVariant === 'FRS_102_1A')) ||
    (fw === 'ohada_syscohada' && org.frameworkVariant === 'simplified');

  const showPrior = Boolean(displayStatements.hasComparativeData);

  const labels: Record<ReportTab, string> = {
    trial_balance: fw === 'ohada_syscohada' ? 'Balance Générale' : 'Trial Balance',
    balance_sheet:
      fw === 'ohada_syscohada'
        ? 'Bilan (Actif / Passif)'
        : fw === 'uk_gaap'
        ? 'Balance Sheet'
        : 'Financial Position',
    income_statement:
      fw === 'ohada_syscohada'
        ? 'Compte de Résultat'
        : fw === 'uk_gaap'
        ? 'Profit & Loss'
        : 'Profit or Loss',
    cash_flow: fw === 'ohada_syscohada' ? 'TFT (Cash Flow)' : 'Cash Flows',
    equity: 'Changes in Equity',
    notes: fw === 'ohada_syscohada' ? 'Notes Annexes' : 'Notes & Policies',
    ratios: 'Financial Ratios',
    closing: fw === 'ohada_syscohada' ? 'OHADA Closing' : 'Year-End Close',
  };

  const closingPreview = useMemo(
    () => buildOhadaClosingEntry(statements.trialBalance, allocateLegalReserve),
    [statements.trialBalance, allocateLegalReserve]
  );

  const validationPassed = complianceChecks.every((c) => c.status !== 'issue');

  const handleExportCsv = () => {
    if (tab === 'trial_balance') {
      exportRowsToCsv(
        `trial-balance-${org.primaryFrameworkId}-${org.fiscalYear}.csv`,
        ['Code', 'Account', 'Category', 'Period Debit', 'Period Credit', 'Ending Debit', 'Ending Credit'],
        displayStatements.trialBalance.map((r) => [
          r.code,
          r.name,
          r.statementCategory,
          r.periodDebit.toFixed(2),
          r.periodCredit.toFixed(2),
          r.endingDebit.toFixed(2),
          r.endingCredit.toFixed(2),
        ])
      );
      return;
    }
    const rows: (string | number)[][] = [];
    for (const s of [...displayStatements.balanceSheetAssets, ...displayStatements.balanceSheetLiabEquity]) {
      rows.push([s.title, '', s.total.toFixed(2), s.priorTotal?.toFixed(2) || '']);
      s.lines.forEach((l) => rows.push([l.code || '', l.label, l.amount.toFixed(2), l.priorAmount?.toFixed(2) || '']));
    }
    exportRowsToCsv(`financial-position-${org.primaryFrameworkId}-${org.fiscalYear}.csv`, ['Code / Section', 'Line Item', `Amount (${currency})`, 'Prior Year'], rows);
  };

  const handleApproveStatement = async (e: React.FormEvent) => {
    e.preventDefault();
    setSigningOff(true);
    setFeedback(null);
    try {
      await saveStatementApproval(org.id, {
        frameworkId: org.primaryFrameworkId,
        period: `FY-${org.fiscalYear}`,
        statementTitle: `${labels[tab]} (${getFrameworkDisplayName(org.primaryFrameworkId, org.frameworkVariant)})`,
        reviewNotes: reviewNotes.trim(),
        validationPassed,
        approvedBy: userName,
      });
      setReviewNotes('');
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Statement approval sign-off recorded.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to record approval.' });
    } finally {
      setSigningOff(false);
    }
  };

  const handlePostClosingEntry = async () => {
    if (closingPreview.lines.length < 2) return;
    setPostingClosing(true);
    setFeedback(null);
    try {
      const totalDr = closingPreview.lines.reduce((s, l) => s + l.debit, 0);
      const totalCr = closingPreview.lines.reduce((s, l) => s + l.credit, 0);
      const isOhada = fw === 'ohada_syscohada';
      await saveJournalEntry(org.id, {
        frameworkId: org.primaryFrameworkId,
        entryNumber: `CLS-${org.fiscalYear}-01`,
        date: org.fiscalYearEnd || `${org.fiscalYear}-12-31`,
        period: `${org.fiscalYear}-12`,
        journalCode: isOhada ? 'OD' : 'GJ',
        description: isOhada
          ? `Year-end closing entry transferring P&L accounts to ${closingPreview.netResult >= 0 ? '131 Bénéfice' : '139 Perte'}${allocateLegalReserve && closingPreview.legalReserveAmount > 0 ? ' & 111 Réserve légale' : ''}`
          : `Year-end closing entry transferring revenue and expense balances to Retained Earnings`,
        reference: `CLOSE-FY${org.fiscalYear}`,
        treatmentTopic: 'Closing',
        status: 'posted',
        totalDebit: totalDr,
        totalCredit: totalCr,
        lines: closingPreview.lines,
        preparedBy: userName,
        isClosingEntry: true,
      });
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Year-end closing journal posted to the ledger.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to post closing entry.' });
    } finally {
      setPostingClosing(false);
    }
  };

  const fmtVar = (cur: number, prior?: number) => {
    if (prior === undefined || Math.abs(prior) < 0.01) return '—';
    const pct = ((cur - prior) / Math.abs(prior)) * 100;
    return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`;
  };

  const fwPolicies = policies.filter((p) => p.frameworkId === org.primaryFrameworkId);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200 no-print">
        <div>
          <p className="text-xs text-slate-500">
            {getFrameworkDisplayName(org.primaryFrameworkId, org.frameworkVariant)} · FY {org.fiscalYear} · {currency}
            {org.earlyAdoptIfrs18 ? ' · IFRS 18 Layout' : ''}
            {selectedFx ? ` · IAS 21 translated from ${selectedFx.fromCurrency}` : ''}
          </p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-900">Financial Statements &amp; Reporting</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {fxRates.length > 0 && (
            <select
              value={selectedFxId}
              onChange={(e) => setSelectedFxId(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 bg-white"
            >
              <option value="">Functional: {org.functionalCurrency}</option>
              {fxRates.map((r) => (
                <option key={r.id} value={r.id}>
                  IAS 21 → {r.toCurrency} ({r.period} · C:{r.closingRate})
                </option>
              ))}
            </select>
          )}
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" /> Print / PDF
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 no-print">
        {(Object.keys(labels) as ReportTab[]).map((key) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              tab === key ? 'bg-white text-slate-900' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {labels[key]}
          </button>
        ))}
      </div>

      {feedback && (
        <div
          className={`p-3 border text-xs break-words no-print ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Print-only Statutory Cover Header */}
      <div className="hidden print:block border-b-2 border-slate-900 pb-6 mb-6">
        <div className="text-xs uppercase tracking-widest text-slate-500">Statutory Financial Statements</div>
        <h1 className="text-3xl font-bold text-slate-900 mt-1">{org.name}</h1>
        <p className="text-sm text-slate-700 mt-1">
          {getFrameworkDisplayName(org.primaryFrameworkId, org.frameworkVariant)} · Fiscal Year {org.fiscalYear} · Currency: {currency}
        </p>
        <p className="text-xs text-slate-500 mt-1">
          {org.country} · Reg. {org.registrationNumber || 'N/A'} · Tax Regime: {org.taxRegime || 'Standard'}
        </p>
      </div>

      {/* Statement Body */}
      <div className="bg-white border border-slate-200 p-6 lg:p-8">
        <div className="pb-4 border-b border-slate-200 mb-6 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">{org.name}</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {labels[tab]} · Period ending {org.fiscalYearEnd || `${org.fiscalYear}-12-31`} · Prepared under {getFrameworkDisplayName(org.primaryFrameworkId, org.frameworkVariant)}
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500">All figures in {currency}</span>
        </div>

        {tab === 'trial_balance' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pr-4">Code</th>
                  <th className="py-2.5 px-4">Account Name</th>
                  <th className="py-2.5 px-4 text-right">Period Debit</th>
                  <th className="py-2.5 px-4 text-right">Period Credit</th>
                  <th className="py-2.5 px-4 text-right">Ending Debit</th>
                  <th className="py-2.5 pl-4 text-right">Ending Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {displayStatements.trialBalance.map((row) => (
                  <tr key={row.code} className="hover:bg-slate-50">
                    <td className="py-2 pr-4 font-mono text-slate-700">{row.code}</td>
                    <td className="py-2 px-4 text-slate-900">{row.name}</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600">
                      {row.periodDebit > 0 ? formatMoney(row.periodDebit, currency) : '—'}
                    </td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600">
                      {row.periodCredit > 0 ? formatMoney(row.periodCredit, currency) : '—'}
                    </td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900">
                      {row.endingDebit > 0 ? formatMoney(row.endingDebit, currency) : '—'}
                    </td>
                    <td className="py-2 pl-4 text-right font-mono tabular-nums text-slate-900">
                      {row.endingCredit > 0 ? formatMoney(row.endingCredit, currency) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-900 text-xs font-semibold">
                  <td colSpan={4} className="py-3 pr-4 text-slate-900">
                    Total Trial Balance ({displayStatements.isBalanced ? 'Balanced' : 'Out of Balance'})
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{formatMoney(displayStatements.totalDebits, currency)}</td>
                  <td className="py-3 pl-4 text-right font-mono tabular-nums">{formatMoney(displayStatements.totalCredits, currency)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {tab === 'balance_sheet' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 pb-2 border-b border-slate-900">
                {fw === 'ohada_syscohada' ? 'ACTIF' : 'Assets'}
              </h4>
              <div className="space-y-6 mt-4">
                {displayStatements.balanceSheetAssets.map((sec) => (
                  <div key={sec.title}>
                    <div className="text-xs font-semibold text-slate-600 mb-2 flex justify-between">
                      <span>{sec.title}</span>
                      {showPrior && <span className="font-mono text-slate-400">Current / Prior / Var</span>}
                    </div>
                    <div className="divide-y divide-slate-100 text-xs">
                      {sec.lines.map((l, i) => (
                        <div key={i} className="py-1.5 flex items-center justify-between gap-4">
                          <span className="text-slate-700">
                            {l.code && <span className="font-mono text-slate-400 mr-2">{l.code}</span>}
                            {l.label}
                          </span>
                          <span className="font-mono tabular-nums text-slate-900 whitespace-nowrap">
                            {formatMoney(l.amount, currency)}
                            {showPrior && (
                              <span className="text-slate-400 ml-3">
                                {formatMoney(l.priorAmount ?? 0, currency)} · {fmtVar(l.amount, l.priorAmount)}
                              </span>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="pt-1.5 mt-1 border-t border-slate-200 flex justify-between text-xs font-semibold">
                      <span>Subtotal {sec.title}</span>
                      <span className="font-mono tabular-nums">{formatMoney(sec.total, currency)}</span>
                    </div>
                  </div>
                ))}
                <div className="pt-3 border-t-2 border-slate-900 flex justify-between text-sm font-semibold">
                  <span>{fw === 'ohada_syscohada' ? 'TOTAL ACTIF' : 'Total Assets'}</span>
                  <span className="font-mono tabular-nums">{formatMoney(displayStatements.totalAssets, currency)}</span>
                </div>
              </div>
            </div>

            <div>
              <h4 className="text-sm font-semibold text-slate-900 pb-2 border-b border-slate-900">
                {fw === 'ohada_syscohada' ? 'PASSIF (Capitaux propres & Dettes)' : 'Equity & Liabilities'}
              </h4>
              <div className="space-y-6 mt-4">
                {displayStatements.balanceSheetLiabEquity.map((sec) => (
                  <div key={sec.title}>
                    <div className="text-xs font-semibold text-slate-600 mb-2">{sec.title}</div>
                    <div className="divide-y divide-slate-100 text-xs">
                      {sec.lines.map((l, i) => (
                        <div key={i} className={`py-1.5 flex items-center justify-between gap-4 ${l.isSubtotal ? 'font-medium text-slate-900' : ''}`}>
                          <span className="text-slate-700">
                            {l.code && <span className="font-mono text-slate-400 mr-2">{l.code}</span>}
                            {l.label}
                          </span>
                          <span className="font-mono tabular-nums text-slate-900 whitespace-nowrap">
                            {formatMoney(l.amount, currency)}
                            {showPrior && l.priorAmount !== undefined && (
                              <span className="text-slate-400 ml-3">{formatMoney(l.priorAmount, currency)}</span>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="pt-1.5 mt-1 border-t border-slate-200 flex justify-between text-xs font-semibold">
                      <span>Subtotal {sec.title}</span>
                      <span className="font-mono tabular-nums">{formatMoney(sec.total, currency)}</span>
                    </div>
                  </div>
                ))}
                <div className="pt-3 border-t-2 border-slate-900 flex justify-between text-sm font-semibold">
                  <span>{fw === 'ohada_syscohada' ? 'TOTAL PASSIF' : 'Total Equity & Liabilities'}</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(displayStatements.totalEquity + displayStatements.totalLiabilities, currency)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'income_statement' && (
          <div className="max-w-3xl space-y-6">
            {displayStatements.incomeStatementSections.map((sec) => (
              <div key={sec.title}>
                <h4 className="text-sm font-semibold text-slate-900 pb-2 border-b border-slate-900">{sec.title}</h4>
                <div className="divide-y divide-slate-100 mt-2">
                  {sec.lines.map((l, i) => (
                    <div
                      key={i}
                      className={`py-2.5 flex items-center justify-between gap-4 text-sm ${
                        l.isTotal
                          ? 'border-t-2 border-slate-900 font-semibold text-slate-900 pt-3'
                          : l.isSubtotal
                          ? 'font-semibold text-slate-900 bg-slate-50 px-2'
                          : 'text-slate-700'
                      }`}
                    >
                      <span>{l.label}</span>
                      <span className="font-mono tabular-nums whitespace-nowrap">
                        {formatMoney(l.amount, currency)}
                        {showPrior && l.priorAmount !== undefined && (
                          <span className="text-xs text-slate-400 ml-3">{formatMoney(l.priorAmount, currency)}</span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'cash_flow' && (
          <div className="max-w-3xl space-y-6">
            {isCashFlowExempt && (
              <div className="p-3 bg-amber-50 border border-amber-200 text-xs text-amber-900">
                Note: Under {getFrameworkDisplayName(org.primaryFrameworkId, org.frameworkVariant)}, a statutory Cash Flow Statement is exempt / optional. Shown below for internal management insight.
              </div>
            )}
            <div className="p-3 bg-slate-50 border border-slate-200 text-xs flex flex-wrap justify-between gap-2">
              <span className="text-slate-700">
                Opening Cash: <span className="font-mono tabular-nums font-medium">{formatMoney(displayStatements.openingCash, currency)}</span>
                {' · '}Net Change: <span className="font-mono tabular-nums font-medium">{formatMoney(displayStatements.netCashChange, currency)}</span>
              </span>
              <span className={displayStatements.cashFlowReconciles ? 'text-emerald-800 font-medium' : 'text-amber-800 font-medium'}>
                {displayStatements.cashFlowReconciles ? 'Indirect Cash Flow Reconciles' : 'Variance Detected (Check Cash Flow Categories)'}
              </span>
            </div>
            {displayStatements.cashFlowSections.map((sec) => (
              <div key={sec.title}>
                <h4 className="text-sm font-semibold text-slate-900 pb-2 border-b border-slate-200">{sec.title}</h4>
                <div className="divide-y divide-slate-100 text-sm">
                  {sec.lines.map((l, i) => (
                    <div key={i} className="py-2 flex items-center justify-between gap-4 text-slate-700">
                      <span>{l.label}</span>
                      <span className="font-mono tabular-nums">{formatMoney(l.amount, currency)}</span>
                    </div>
                  ))}
                  <div className="py-2 flex items-center justify-between font-semibold text-slate-900">
                    <span>Net Cash from {sec.title.split(' ')[0]}</span>
                    <span className="font-mono tabular-nums">{formatMoney(sec.total, currency)}</span>
                  </div>
                </div>
              </div>
            ))}
            <div className="pt-3 border-t-2 border-slate-900 flex justify-between text-sm font-semibold">
              <span>Ending Cash &amp; Cash Equivalents</span>
              <span className="font-mono tabular-nums">{formatMoney(displayStatements.endingCash, currency)}</span>
            </div>
          </div>
        )}

        {tab === 'equity' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-900 text-xs font-medium text-slate-600">
                  <th className="py-2.5 pr-4">Movement</th>
                  <th className="py-2.5 px-4 text-right">Share Capital</th>
                  <th className="py-2.5 px-4 text-right">Reserves &amp; OCI</th>
                  <th className="py-2.5 px-4 text-right">Period Profit</th>
                  <th className="py-2.5 pl-4 text-right">Total Equity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                <tr>
                  <td className="py-3 pr-4 text-slate-700">Capital &amp; Opening Reserves</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{formatMoney(displayStatements.changesInEquity.shareCapital, currency)}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{formatMoney(displayStatements.changesInEquity.reserves, currency)}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">—</td>
                  <td className="py-3 pl-4 text-right font-mono tabular-nums">{formatMoney(displayStatements.changesInEquity.shareCapital + displayStatements.changesInEquity.reserves, currency)}</td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-slate-700">Total Profit / (Loss) for Period</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">—</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">—</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{formatMoney(displayStatements.changesInEquity.netIncome, currency)}</td>
                  <td className="py-3 pl-4 text-right font-mono tabular-nums">{formatMoney(displayStatements.changesInEquity.netIncome, currency)}</td>
                </tr>
                {selectedFx && Math.abs(displayStatements.changesInEquity.fxTranslationReserve || 0) >= 0.01 && (
                  <tr>
                    <td className="py-3 pr-4 text-slate-700">IAS 21 FX Translation Reserve (OCI)</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">—</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatMoney(displayStatements.changesInEquity.fxTranslationReserve || 0, currency)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">—</td>
                    <td className="py-3 pl-4 text-right font-mono tabular-nums">{formatMoney(displayStatements.changesInEquity.fxTranslationReserve || 0, currency)}</td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-900 font-semibold text-xs">
                  <td className="py-3 pr-4">Closing Equity Balance</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{formatMoney(displayStatements.changesInEquity.shareCapital, currency)}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {formatMoney(displayStatements.changesInEquity.reserves + (displayStatements.changesInEquity.fxTranslationReserve || 0), currency)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{formatMoney(displayStatements.changesInEquity.netIncome, currency)}</td>
                  <td className="py-3 pl-4 text-right font-mono tabular-nums">{formatMoney(displayStatements.changesInEquity.totalEquity, currency)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {tab === 'notes' && (
          <div className="space-y-6 max-w-3xl text-sm">
            <div>
              <h4 className="font-semibold text-slate-900">Note 1. Basis of Preparation</h4>
              <p className="mt-1.5 text-slate-700 leading-relaxed">
                These financial statements have been prepared for {org.name} ({org.country}) under {getFrameworkDisplayName(org.primaryFrameworkId, org.frameworkVariant)} for the fiscal period ending {org.fiscalYearEnd || `${org.fiscalYear}-12-31`}. Functional currency is {org.functionalCurrency} and presentation currency is {currency}. Tax regime: {org.taxRegime || 'Standard statutory regime'}.
              </p>
            </div>
            {fwPolicies.map((p, idx) => (
              <div key={p.id} className="pt-4 border-t border-slate-200">
                <h4 className="font-semibold text-slate-900">
                  Note {idx + 2}. {p.policyArea}
                  <span className="ml-2 text-xs font-mono font-normal text-slate-500">
                    ({p.sourceType === 'official_standard' ? p.standardRef : 'Internal Policy'} · v{p.version || '1.0'})
                  </span>
                </h4>
                <p className="mt-1 text-slate-800">{p.selectedTreatment}</p>
                {p.disclosureText && <p className="mt-1 text-xs text-slate-600 leading-relaxed">{p.disclosureText}</p>}
              </div>
            ))}
          </div>
        )}

        {tab === 'ratios' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {displayStatements.ratios.map((r) => (
              <div key={r.label} className="border border-slate-200 p-5 bg-slate-50/50">
                <div className="text-xs text-slate-500">{r.label}</div>
                <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">{r.value}</div>
                <div className="mt-1 text-xs text-slate-500">{r.note}</div>
              </div>
            ))}
          </div>
        )}

        {tab === 'closing' && (
          <div className="space-y-5 max-w-3xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">
                  {fw === 'ohada_syscohada'
                    ? 'SYSCOHADA Year-End Closing (Classes 6/7/8 → 131 / 139)'
                    : 'Year-End Income Statement Closing Entry'}
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Preview the balanced closing journal clearing revenue and expense accounts into equity.
                </p>
              </div>
              {fw === 'ohada_syscohada' && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allocateLegalReserve}
                    onChange={(e) => setAllocateLegalReserve(e.target.checked)}
                    className="accent-emerald-900"
                  />
                  Allocate 10% Legal Reserve (Account 111)
                </label>
              )}
            </div>

            {closingPreview.lines.length < 2 ? (
              <div className="p-6 border border-slate-200 text-xs text-slate-500 text-center">
                No open revenue or expense balances available to close.
              </div>
            ) : (
              <>
                <div className="overflow-x-auto border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                        <th className="py-2 px-3">Code</th>
                        <th className="py-2 px-3">Account</th>
                        <th className="py-2 px-3 text-right">Debit</th>
                        <th className="py-2 px-3 text-right">Credit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {closingPreview.lines.map((l, idx) => (
                        <tr key={idx}>
                          <td className="py-2 px-3 font-mono">{l.accountCode}</td>
                          <td className="py-2 px-3">{l.accountName}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{l.debit > 0 ? formatMoney(l.debit, currency) : '—'}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{l.credit > 0 ? formatMoney(l.credit, currency) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <span className="text-xs text-slate-600">
                    Net Result: <strong className="font-mono">{formatMoney(closingPreview.netResult, currency)}</strong>
                    {allocateLegalReserve && closingPreview.legalReserveAmount > 0 && (
                      <span> · Legal Reserve (111): <strong className="font-mono">{formatMoney(closingPreview.legalReserveAmount, currency)}</strong></span>
                    )}
                  </span>
                  <button
                    disabled={postingClosing}
                    onClick={handlePostClosingEntry}
                    className="px-4 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                  >
                    {postingClosing ? 'Posting…' : 'Post Closing Journal'}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Accountant Sign-Off Panel */}
      <div className="bg-white border border-slate-200 p-6 no-print">
        <h3 className="text-base font-semibold text-slate-900 pb-3 border-b border-slate-200">
          Qualified Accountant Statement Approval
        </h3>
        <form onSubmit={handleApproveStatement} className="mt-4 flex flex-col md:flex-row gap-3 items-stretch md:items-end">
          <div className="flex-1">
            <label className="block text-xs font-medium text-slate-700 mb-1">Review Notes / Authorization Reference</label>
            <input
              value={reviewNotes}
              onChange={(e) => setReviewNotes(e.target.value)}
              placeholder="e.g., Reviewed against FY statutory checklist & supporting schedules"
              className="w-full px-3 py-2 text-sm border border-slate-300"
            />
          </div>
          <button
            type="submit"
            disabled={signingOff}
            className="px-5 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {signingOff ? 'Recording…' : `Sign Off ${labels[tab]}`}
          </button>
        </form>
        {approvals.length > 0 && (
          <div className="mt-5 pt-4 border-t border-slate-200 divide-y divide-slate-100 text-xs">
            {approvals.slice(0, 4).map((a) => (
              <div key={a.id} className="py-2 flex flex-wrap justify-between gap-2 text-slate-600">
                <span>
                  <strong className="text-slate-900">{a.statementTitle}</strong> · Approved by {a.approvedBy}
                  {a.reviewNotes ? ` — ${a.reviewNotes}` : ''}
                </span>
                <span className="font-mono text-slate-500">{a.period}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
