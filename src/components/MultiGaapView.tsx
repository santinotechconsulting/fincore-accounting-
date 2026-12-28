import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, Plus, Trash2 } from 'lucide-react';
import {
  AccountClassification,
  FrameworkId,
  GaapAdjustmentEntry,
  GaapAdjustmentLine,
  GaapReconciliationRecord,
  Organization,
} from '../types/accounting';
import {
  ACCOUNTING_FRAMEWORKS,
  formatMoney,
  getFrameworkDisplayName,
} from '../data/frameworksCatalog';
import {
  buildMultiGaapAdjustedStatements,
  buildMultiGaapReconciliation,
  exportRowsToCsv,
  FinancialStatementsResult,
} from '../lib/accountingEngine';
import {
  deleteDraftGaapAdjustment,
  saveGaapAdjustmentEntry,
  saveReconciliationRecord,
  updateDraftGaapAdjustment,
  updateGaapAdjustmentStatus,
} from '../lib/firestoreService';

interface Props {
  org: Organization;
  statements: FinancialStatementsResult;
  adjustments: GaapAdjustmentEntry[];
  reconciliations: GaapReconciliationRecord[];
  userName: string;
  onRefresh: () => Promise<void>;
}

export function MultiGaapView({
  org,
  statements,
  adjustments,
  reconciliations,
  userName,
  onRefresh,
}: Props) {
  const defaultTarget: FrameworkId =
    org.primaryFrameworkId === 'ifrs' ? 'ohada_syscohada' : 'ifrs';
  const [targetFrameworkId, setTargetFrameworkId] = useState<FrameworkId>(defaultTarget);
  const [viewTab, setViewTab] = useState<'bridge' | 'adjusted'>('bridge');
  const [showNewAdj, setShowNewAdj] = useState(false);
  const [editingAdjId, setEditingAdjId] = useState<string | null>(null);

  const [date, setDate] = useState(`${org.fiscalYear}-03-31`);
  const [differenceCategory, setDifferenceCategory] = useState('Lease Capitalization');
  const [standardRef, setStandardRef] = useState('IFRS 16');
  const [supportingDocRef, setSupportingDocRef] = useState('');
  const [explanation, setExplanation] = useState('');
  const [lines, setLines] = useState<GaapAdjustmentLine[]>([
    { accountCode: '', targetCategory: '', statementClass: 'asset', debit: 0, credit: 0, narrative: '' },
    { accountCode: '', targetCategory: '', statementClass: 'liability', debit: 0, credit: 0, narrative: '' },
  ]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const currency = org.presentationCurrency || org.functionalCurrency;
  const recon = useMemo(
    () => buildMultiGaapReconciliation(statements, adjustments, targetFrameworkId),
    [statements, adjustments, targetFrameworkId]
  );
  const adjustedStatements = useMemo(
    () => buildMultiGaapAdjustedStatements(org, statements, adjustments, targetFrameworkId),
    [org, statements, adjustments, targetFrameworkId]
  );
  const targetAdjustments = adjustments.filter((a) => a.targetFrameworkId === targetFrameworkId);

  const adjTotalDebit = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const adjTotalCredit = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
  const isBalanced = adjTotalDebit > 0 && Math.abs(adjTotalDebit - adjTotalCredit) < 0.01;

  const bridgeChartData = [
    {
      metric: 'Equity',
      [getFrameworkDisplayName(org.primaryFrameworkId)]: Math.round(recon.sourceEquity),
      [getFrameworkDisplayName(targetFrameworkId)]: Math.round(recon.targetEquity),
    },
    {
      metric: 'Net Income',
      [getFrameworkDisplayName(org.primaryFrameworkId)]: Math.round(recon.sourceNetIncome),
      [getFrameworkDisplayName(targetFrameworkId)]: Math.round(recon.targetNetIncome),
    },
  ];

  const resetAdjForm = () => {
    setEditingAdjId(null);
    setDifferenceCategory('Lease Capitalization');
    setStandardRef('IFRS 16');
    setSupportingDocRef('');
    setExplanation('');
    setLines([
      { accountCode: '', targetCategory: '', statementClass: 'asset', debit: 0, credit: 0, narrative: '' },
      { accountCode: '', targetCategory: '', statementClass: 'liability', debit: 0, credit: 0, narrative: '' },
    ]);
    setShowNewAdj(false);
  };

  const handleEditDraftAdj = (adj: GaapAdjustmentEntry) => {
    setEditingAdjId(adj.id);
    setDate(adj.date);
    setDifferenceCategory(adj.differenceCategory || 'Lease Capitalization');
    setStandardRef(adj.standardRef || '');
    setSupportingDocRef(adj.supportingDocRef || '');
    setExplanation(adj.explanation);
    setLines(adj.lines.map((l) => ({ ...l, statementClass: l.statementClass || 'asset' })));
    setShowNewAdj(true);
  };

  const handleDeleteDraftAdj = async (adjId: string) => {
    setSaving(true);
    try {
      await deleteDraftGaapAdjustment(org.id, adjId);
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Draft adjustment deleted.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete draft adjustment.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAdj = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isBalanced || !explanation.trim()) return;
    setSaving(true);
    setFeedback(null);
    const cleanLines = lines.filter((l) => l.debit > 0 || l.credit > 0);
    try {
      if (editingAdjId) {
        await updateDraftGaapAdjustment(org.id, editingAdjId, {
          targetFrameworkId,
          period: date.slice(0, 7),
          date,
          differenceCategory,
          standardRef,
          explanation: explanation.trim(),
          supportingDocRef: supportingDocRef.trim(),
          lines: cleanLines,
          totalDebit: adjTotalDebit,
          totalCredit: adjTotalCredit,
        });
        setFeedback({ type: 'ok', text: 'Draft Multi-GAAP adjustment updated.' });
      } else {
        const seq = String(adjustments.length + 1).padStart(2, '0');
        await saveGaapAdjustmentEntry(org.id, {
          entryNumber: `ADJ-${targetFrameworkId.slice(0, 4).toUpperCase()}-${org.fiscalYear}-${seq}`,
          sourceFrameworkId: org.primaryFrameworkId,
          targetFrameworkId,
          period: date.slice(0, 7),
          date,
          differenceCategory,
          standardRef,
          explanation: explanation.trim(),
          supportingDocRef: supportingDocRef.trim(),
          status: 'draft',
          totalDebit: adjTotalDebit,
          totalCredit: adjTotalCredit,
          lines: cleanLines,
          preparedBy: userName,
        });
        setFeedback({ type: 'ok', text: 'Multi-GAAP adjustment layer posted without modifying primary statutory books.' });
      }
      resetAdjForm();
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save adjustment entry.' });
    } finally {
      setSaving(false);
    }
  };

  const handleAdvanceStatus = async (adj: GaapAdjustmentEntry, next: 'reviewed' | 'approved') => {
    try {
      await updateGaapAdjustmentStatus(org.id, adj.id, next, next === 'approved' ? userName : '');
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update adjustment status.' });
    }
  };

  const handleSnapshotReconciliation = async () => {
    setSaving(true);
    try {
      await saveReconciliationRecord(org.id, {
        sourceFrameworkId: org.primaryFrameworkId,
        targetFrameworkId,
        period: `FY-${org.fiscalYear}`,
        sourceEquity: recon.sourceEquity,
        equityAdjustments: recon.equityAdjustments,
        targetEquity: recon.targetEquity,
        sourceNetIncome: recon.sourceNetIncome,
        incomeAdjustments: recon.incomeAdjustments,
        targetNetIncome: recon.targetNetIncome,
        summaryExplanation: `Formal bridge reconciling ${getFrameworkDisplayName(org.primaryFrameworkId)} primary books to ${getFrameworkDisplayName(targetFrameworkId)} across ${targetAdjustments.length} traceable adjustment entries.`,
        supportingDocRef: `RECON-${org.fiscalYear}-${targetAdjustments.length}ADJ`,
        status: 'approved',
        preparedBy: userName,
        approvedBy: userName,
      });
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Reconciliation snapshot archived to database.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save reconciliation record.' });
    } finally {
      setSaving(false);
    }
  };

  const handleExportRecon = () => {
    exportRowsToCsv(
      `multi-gaap-recon-${org.primaryFrameworkId}-to-${targetFrameworkId}.csv`,
      ['Account', 'Target Category', 'Primary Balance', 'Adjustment Net', 'Adjusted Balance', 'Standard Note'],
      recon.rows.map((r) => [
        `${r.accountCode} ${r.accountName}`,
        r.targetCategory,
        r.sourceBalance.toFixed(2),
        r.adjustmentNet.toFixed(2),
        r.adjustedBalance.toFixed(2),
        r.note,
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500">
            Separate Adjustment Layer · Primary books ({getFrameworkDisplayName(org.primaryFrameworkId)}) are never modified
          </p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-900">Multi-GAAP Reporting &amp; Reconciliation</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70">
            <button
              onClick={() => setViewTab('bridge')}
              className={`px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${viewTab === 'bridge' ? 'bg-white text-slate-900' : 'text-slate-600'}`}
            >
              Bridge &amp; Adjustments
            </button>
            <button
              onClick={() => setViewTab('adjusted')}
              className={`px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${viewTab === 'adjusted' ? 'bg-white text-slate-900' : 'text-slate-600'}`}
            >
              Adjusted Statements
            </button>
          </div>
          <select
            value={targetFrameworkId}
            onChange={(e) => setTargetFrameworkId(e.target.value as FrameworkId)}
            className="px-3 py-2 text-xs font-medium border border-slate-300 bg-white"
          >
            {ACCOUNTING_FRAMEWORKS.filter((f) => f.id !== org.primaryFrameworkId).map((f) => (
              <option key={f.id} value={f.id}>
                Report Target: {f.name}
              </option>
            ))}
          </select>
          <button
            onClick={handleExportRecon}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            onClick={() => {
              resetAdjForm();
              setShowNewAdj(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> New Adjustment
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 border text-xs break-words ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Reconciliation Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-5">
          <div className="text-xs text-slate-500">Primary Equity ({getFrameworkDisplayName(org.primaryFrameworkId)})</div>
          <div className="mt-2 text-xl font-semibold font-mono tabular-nums text-slate-900">
            {formatMoney(recon.sourceEquity, currency)}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">Equity GAAP Adjustments</div>
          <div className="mt-2 text-xl font-semibold font-mono tabular-nums text-amber-800">
            {formatMoney(recon.equityAdjustments, currency)}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">Adjusted Equity ({getFrameworkDisplayName(targetFrameworkId)})</div>
          <div className="mt-2 text-xl font-semibold font-mono tabular-nums text-emerald-900">
            {formatMoney(recon.targetEquity, currency)}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">Net Income Bridge ({getFrameworkDisplayName(targetFrameworkId)})</div>
          <div className="mt-2 text-xl font-semibold font-mono tabular-nums text-slate-900">
            {formatMoney(recon.targetNetIncome, currency)}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            Primary: {formatMoney(recon.sourceNetIncome, currency)}
          </div>
        </div>
      </div>

      {showNewAdj && (
        <form onSubmit={handleSaveAdj} className="bg-white border border-slate-200 p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h3 className="text-base font-semibold text-slate-900">
              {editingAdjId ? 'Edit Draft Adjustment Layer Entry' : `Record Adjustment Layer Entry (${getFrameworkDisplayName(org.primaryFrameworkId)} → ${getFrameworkDisplayName(targetFrameworkId)})`}
            </h3>
            <span className="text-xs font-mono text-slate-500">
              {isBalanced ? 'Balanced' : `Diff: ${formatMoney(adjTotalDebit - adjTotalCredit, currency)}`}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Effective Date</label>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full px-3 py-2 text-sm font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Difference Category</label>
              <select value={differenceCategory} onChange={(e) => setDifferenceCategory(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 bg-white">
                <option>Lease Capitalization</option>
                <option>Expected Credit Loss</option>
                <option>Deferred Taxation</option>
                <option>Component Depreciation</option>
                <option>Revenue Timing</option>
                <option>Development Costs</option>
                <option>Employee Benefits</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Standard Reference</label>
              <input value={standardRef} onChange={(e) => setStandardRef(e.target.value)} placeholder="e.g., IFRS 16 / IAS 12" className="w-full px-3 py-2 text-sm font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Supporting Document Ref</label>
              <input value={supportingDocRef} onChange={(e) => setSupportingDocRef(e.target.value)} placeholder="SCHEDULE-2026-Q1" className="w-full px-3 py-2 text-sm font-mono border border-slate-300" />
            </div>
            <div className="md:col-span-4">
              <label className="block text-xs font-medium text-slate-700 mb-1">Technical Explanation *</label>
              <textarea required rows={2} value={explanation} onChange={(e) => setExplanation(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300" />
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2 px-3 w-28">Account Code</th>
                  <th className="py-2 px-3">Target Reporting Category</th>
                  <th className="py-2 px-3 w-32">Class</th>
                  <th className="py-2 px-3 text-right w-32">Debit</th>
                  <th className="py-2 px-3 text-right w-32">Credit</th>
                  <th className="py-2 px-2 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {lines.map((l, i) => (
                  <tr key={i}>
                    <td className="p-2">
                      <input value={l.accountCode} onChange={(e) => setLines((prev) => prev.map((x, idx) => (idx === i ? { ...x, accountCode: e.target.value } : x)))} placeholder="e.g., 1200" className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300" />
                    </td>
                    <td className="p-2">
                      <input value={l.targetCategory} onChange={(e) => setLines((prev) => prev.map((x, idx) => (idx === i ? { ...x, targetCategory: e.target.value } : x)))} placeholder="e.g., Right-of-Use Asset (IFRS 16)" className="w-full px-2 py-1.5 text-xs border border-slate-300" />
                    </td>
                    <td className="p-2">
                      <select
                        value={l.statementClass || 'asset'}
                        onChange={(e) => setLines((prev) => prev.map((x, idx) => (idx === i ? { ...x, statementClass: e.target.value as AccountClassification } : x)))}
                        className="w-full px-2 py-1.5 text-xs border border-slate-300 bg-white"
                      >
                        <option value="asset">Asset</option>
                        <option value="liability">Liability</option>
                        <option value="equity">Equity</option>
                        <option value="revenue">Revenue</option>
                        <option value="expense">Expense</option>
                      </select>
                    </td>
                    <td className="p-2">
                      <input type="number" step="0.01" min="0" value={l.debit || ''} onChange={(e) => setLines((prev) => prev.map((x, idx) => (idx === i ? { ...x, debit: Number(e.target.value) || 0, credit: 0 } : x)))} className="w-full px-2 py-1.5 text-xs font-mono text-right border border-slate-300" />
                    </td>
                    <td className="p-2">
                      <input type="number" step="0.01" min="0" value={l.credit || ''} onChange={(e) => setLines((prev) => prev.map((x, idx) => (idx === i ? { ...x, credit: Number(e.target.value) || 0, debit: 0 } : x)))} className="w-full px-2 py-1.5 text-xs font-mono text-right border border-slate-300" />
                    </td>
                    <td className="p-2 text-center">
                      {lines.length > 2 && (
                        <button type="button" onClick={() => setLines((prev) => prev.filter((_, idx) => idx !== i))} className="text-slate-400 hover:text-red-700 cursor-pointer">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-between items-center">
            <button
              type="button"
              onClick={() => setLines((prev) => [...prev, { accountCode: '', targetCategory: '', statementClass: 'asset', debit: 0, credit: 0, narrative: '' }])}
              className="text-xs font-medium text-emerald-900 hover:underline cursor-pointer"
            >
              + Add adjustment line
            </button>
            <div className="flex gap-2">
              <button type="button" onClick={resetAdjForm} className="px-4 py-2 text-xs border border-slate-300 cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving || !isBalanced} className="px-4 py-2 text-xs font-semibold text-white bg-emerald-900 disabled:opacity-50 cursor-pointer">
                {editingAdjId ? 'Save Draft Changes' : 'Post Adjustment Layer'}
              </button>
            </div>
          </div>
        </form>
      )}

      {viewTab === 'adjusted' ? (
        <div className="bg-white border border-slate-200 p-6 space-y-6">
          <div className="pb-3 border-b border-slate-200 flex flex-wrap justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Full Side-by-Side Financial Statements ({getFrameworkDisplayName(org.primaryFrameworkId)} vs {getFrameworkDisplayName(targetFrameworkId)})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Generated non-destructively by overlaying {targetAdjustments.length} adjustment entries onto a cloned Trial Balance.
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500">{currency}</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b-2 border-slate-900 text-slate-600">
                  <th className="py-2.5 pr-4">Financial Statement Metric</th>
                  <th className="py-2.5 px-4 text-right">Primary ({getFrameworkDisplayName(org.primaryFrameworkId)})</th>
                  <th className="py-2.5 px-4 text-right">Adjusted ({getFrameworkDisplayName(targetFrameworkId)})</th>
                  <th className="py-2.5 pl-4 text-right">Variance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {[
                  ['Total Assets', statements.totalAssets, adjustedStatements.totalAssets],
                  ['Total Liabilities', statements.totalLiabilities, adjustedStatements.totalLiabilities],
                  ['Total Equity', statements.totalEquity, adjustedStatements.totalEquity],
                  ['Net Income / (Loss)', statements.netIncome, adjustedStatements.netIncome],
                  ['Ending Cash', statements.endingCash, adjustedStatements.endingCash],
                ].map(([label, baseVal, adjVal]) => (
                  <tr key={String(label)} className="hover:bg-slate-50">
                    <td className="py-3 pr-4 font-medium text-slate-900">{label}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatMoney(Number(baseVal), currency)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-emerald-900">{formatMoney(Number(adjVal), currency)}</td>
                    <td className="py-3 pl-4 text-right font-mono tabular-nums text-amber-800">
                      {formatMoney(Number(adjVal) - Number(baseVal), currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 pt-2">
            <div>
              <h4 className="text-xs font-semibold text-slate-700 pb-2 border-b border-slate-200">Adjusted Assets</h4>
              {adjustedStatements.balanceSheetAssets.map((sec) => (
                <div key={sec.title} className="mt-3">
                  <div className="text-xs font-medium text-slate-500">{sec.title}</div>
                  {sec.lines.map((l, idx) => (
                    <div key={idx} className="py-1 flex justify-between text-xs">
                      <span className="text-slate-700">{l.label}</span>
                      <span className="font-mono tabular-nums">{formatMoney(l.amount, currency)}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <div>
              <h4 className="text-xs font-semibold text-slate-700 pb-2 border-b border-slate-200">Adjusted Equity &amp; Liabilities</h4>
              {adjustedStatements.balanceSheetLiabEquity.map((sec) => (
                <div key={sec.title} className="mt-3">
                  <div className="text-xs font-medium text-slate-500">{sec.title}</div>
                  {sec.lines.map((l, idx) => (
                    <div key={idx} className="py-1 flex justify-between text-xs">
                      <span className="text-slate-700">{l.label}</span>
                      <span className="font-mono tabular-nums">{formatMoney(l.amount, currency)}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Comparison Chart + Reconciliation Table */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="bg-white border border-slate-200 p-6">
              <h3 className="text-base font-semibold text-slate-900 pb-3 border-b border-slate-200">
                Side-by-Side Comparison
              </h3>
              <div className="h-60 mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={bridgeChartData}>
                    <CartesianGrid strokeDasharray="2 2" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="metric" tick={{ fontSize: 12, fill: '#475569' }} axisLine={{ stroke: '#CBD5E1' }} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: '#64748B', fontFamily: 'IBM Plex Mono' }} width={64} axisLine={false} tickLine={false} tickFormatter={(v) => (Math.abs(v) >= 1000000 ? `${(v / 1000000).toFixed(0)}M` : Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v))} />
                    <Tooltip formatter={(v: unknown) => formatMoney(Number(v) || 0, currency)} contentStyle={{ border: '1px solid #CBD5E1', borderRadius: 0, fontSize: 12 }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey={getFrameworkDisplayName(org.primaryFrameworkId)} fill="#0F172A" />
                    <Bar dataKey={getFrameworkDisplayName(targetFrameworkId)} fill="#0F5132" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <button
                onClick={handleSnapshotReconciliation}
                disabled={saving}
                className="mt-4 w-full py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 cursor-pointer"
              >
                Save Formal Reconciliation Snapshot
              </button>
            </div>

            <div className="lg:col-span-2 bg-white border border-slate-200 p-6 overflow-x-auto">
              <h3 className="text-base font-semibold text-slate-900 pb-3 border-b border-slate-200">
                Account-Level Reconciliation Bridge
              </h3>
              <table className="w-full text-left border-collapse mt-2 text-xs">
                <thead>
                  <tr className="border-b border-slate-200 font-medium text-slate-500">
                    <th className="py-2 pr-3">Account / Target</th>
                    <th className="py-2 px-3 text-right">Primary Bal.</th>
                    <th className="py-2 px-3 text-right">Adjustment</th>
                    <th className="py-2 px-3 text-right">Adjusted Bal.</th>
                    <th className="py-2 pl-3">Standard</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recon.rows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">
                        No adjustment differences recorded for {getFrameworkDisplayName(targetFrameworkId)}.
                      </td>
                    </tr>
                  ) : (
                    recon.rows.map((r, i) => (
                      <tr key={i}>
                        <td className="py-2.5 pr-3">
                          <div className="font-mono text-slate-900">{r.accountCode} · {r.targetCategory}</div>
                          <div className="text-slate-500">{r.accountName}</div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatMoney(r.sourceBalance, currency)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-800">{formatMoney(r.adjustmentNet, currency)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium">{formatMoney(r.adjustedBalance, currency)}</td>
                        <td className="py-2.5 pl-3 font-mono text-slate-500">{r.note}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Traceable Adjustment Entries Log */}
          <div className="bg-white border border-slate-200 divide-y divide-slate-200">
            <div className="p-5 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Adjustment Layer Register</h3>
              <span className="text-xs font-mono text-slate-500">{targetAdjustments.length} entries</span>
            </div>
            {targetAdjustments.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No adjustment entries posted yet.</div>
            ) : (
              targetAdjustments.map((adj) => (
                <div key={adj.id} className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="text-xs font-mono text-slate-500">
                        {adj.entryNumber} · {adj.date} · {adj.standardRef} · Doc: {adj.supportingDocRef || 'Pending'}
                      </div>
                      <div className="mt-1 text-sm font-semibold text-slate-900">{adj.differenceCategory}</div>
                      <p className="mt-1 text-xs text-slate-600 max-w-2xl leading-relaxed">{adj.explanation}</p>
                    </div>
                    <div className="flex items-center gap-3 text-xs shrink-0">
                      <span className="font-mono tabular-nums font-medium">{formatMoney(adj.totalDebit, currency)}</span>
                      <span className={adj.status === 'approved' ? 'text-emerald-800 font-medium' : 'text-amber-700'}>
                        {adj.status}
                      </span>
                      {adj.status === 'draft' && (
                        <>
                          <button onClick={() => handleEditDraftAdj(adj)} className="underline text-slate-700 cursor-pointer">
                            Edit
                          </button>
                          <button onClick={() => handleDeleteDraftAdj(adj.id)} className="underline text-red-700 cursor-pointer">
                            Delete
                          </button>
                          <button onClick={() => handleAdvanceStatus(adj, 'reviewed')} className="underline text-slate-700 cursor-pointer">
                            Mark Reviewed
                          </button>
                        </>
                      )}
                      {adj.status === 'reviewed' && (
                        <button onClick={() => handleAdvanceStatus(adj, 'approved')} className="underline text-emerald-900 font-medium cursor-pointer">
                          Approve
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="mt-2 text-xs text-slate-500">
                    Prepared by {adj.preparedBy}
                    {adj.approvedBy ? ` · Approved by ${adj.approvedBy}` : ''}
                  </div>
                </div>
              ))
            )}
          </div>

          {reconciliations.length > 0 && (
            <div className="bg-white border border-slate-200 p-5">
              <h3 className="text-sm font-semibold text-slate-900 pb-3 border-b border-slate-200">
                Saved Reconciliation Snapshots
              </h3>
              <div className="divide-y divide-slate-100 text-xs mt-1">
                {reconciliations.map((rec) => (
                  <div key={rec.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-medium text-slate-900">
                        {getFrameworkDisplayName(rec.sourceFrameworkId)} → {getFrameworkDisplayName(rec.targetFrameworkId)} ({rec.period})
                      </span>
                      <span className="text-slate-500 ml-2">Prepared by {rec.preparedBy}</span>
                    </div>
                    <div className="font-mono tabular-nums text-slate-700">
                      Target Equity: {formatMoney(rec.targetEquity, currency)} · Target Net Income: {formatMoney(rec.targetNetIncome, currency)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
