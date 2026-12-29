import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Play, Plus, Trash2 } from 'lucide-react';
import {
  BudgetLine,
  ChartOfAccount,
  CommercialDocument,
  DimensionTag,
  JournalEntry,
  Organization,
  RecurringTemplate,
} from '../types/accounting';
import { formatMoney } from '../data/frameworksCatalog';
import {
  compute13WeekCashForecast,
  computeBudgetVsActual,
  computeDimensionalPnl,
} from '../lib/erpEngine';
import {
  deleteBudgetLine,
  deleteDimensionTag,
  deleteRecurringTemplate,
  saveBudgetLine,
  saveDimensionTag,
  saveRecurringTemplate,
  updateRecurringTemplate,
} from '../lib/erpService';
import { saveJournalEntry } from '../lib/firestoreService';

interface Props {
  org: Organization;
  accounts: ChartOfAccount[];
  journals: JournalEntry[];
  documents: CommercialDocument[];
  openingCash: number;
  budgets: BudgetLine[];
  dimensions: DimensionTag[];
  recurringTemplates: RecurringTemplate[];
  userName: string;
  onRefresh: () => Promise<void>;
}

type Tab = 'budgets' | 'forecast' | 'dimensions' | 'recurring';

export function PlanningAnalyticsView({
  org,
  accounts,
  journals,
  documents,
  openingCash,
  budgets,
  dimensions,
  recurringTemplates,
  userName,
  onRefresh,
}: Props) {
  const [tab, setTab] = useState<Tab>('budgets');
  const [dimFilter, setDimFilter] = useState('all');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const currency = org.functionalCurrency;
  const activeAccounts = accounts.filter((a) => a.frameworkId === org.primaryFrameworkId && a.isActive);
  const pnlAccounts = activeAccounts.filter((a) => a.classification === 'revenue' || a.classification === 'expense');

  // Budget form
  const [bAccountCode, setBAccountCode] = useState('');
  const [bPeriod, setBPeriod] = useState(org.fiscalYear);
  const [bAmount, setBAmount] = useState('');
  const [bDim, setBDim] = useState('');

  // Dimension form
  const [dType, setDType] = useState<'department' | 'branch' | 'project' | 'grant'>('department');
  const [dCode, setDCode] = useState('');
  const [dName, setDName] = useState('');

  // Recurring template form
  const [rName, setRName] = useState('');
  const [rFreq, setRFreq] = useState<'monthly' | 'quarterly' | 'annual'>('monthly');
  const [rNextDate, setRNextDate] = useState(`${org.fiscalYear}-04-01`);
  const [rDesc, setRDesc] = useState('');
  const [rDrAcc, setRDrAcc] = useState('');
  const [rCrAcc, setRCrAcc] = useState('');
  const [rAmt, setRAmt] = useState('');

  const effectiveBAcc = bAccountCode || pnlAccounts[0]?.code || '';
  const defaultCrAcc =
    activeAccounts.find((a) => a.classification === 'asset' || a.classification === 'liability')?.code ||
    activeAccounts[0]?.code ||
    '';
  const effectiveDrAcc = rDrAcc || pnlAccounts[0]?.code || activeAccounts[0]?.code || '';
  const effectiveCrAcc = rCrAcc || defaultCrAcc;

  const budgetRows = useMemo(
    () => computeBudgetVsActual(activeAccounts, journals, budgets, org.fiscalYear, dimFilter),
    [activeAccounts, journals, budgets, org.fiscalYear, dimFilter]
  );

  const forecastPoints = useMemo(
    () =>
      compute13WeekCashForecast(
        openingCash,
        documents,
        recurringTemplates,
        new Date().toISOString().slice(0, 10)
      ),
    [openingCash, documents, recurringTemplates]
  );

  const dimPnlRows = useMemo(
    () => computeDimensionalPnl(activeAccounts, journals),
    [activeAccounts, journals]
  );

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    const acc = pnlAccounts.find((a) => a.code === effectiveBAcc);
    const amt = Number(bAmount) || 0;
    if (!acc || amt === 0) return;
    setSaving(true);
    setFeedback(null);
    try {
      await saveBudgetLine(org.id, {
        fiscalYear: org.fiscalYear,
        period: bPeriod || org.fiscalYear,
        accountCode: acc.code,
        accountName: acc.name,
        budgetAmount: amt,
        dimensionTag: bDim || undefined,
      });
      setBAmount('');
      await onRefresh();
      setFeedback({ type: 'ok', text: `Saved budget line for ${acc.code} (${acc.name}).` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save budget line.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDimension = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dCode.trim() || !dName.trim()) return;
    setSaving(true);
    setFeedback(null);
    try {
      await saveDimensionTag(org.id, {
        type: dType,
        code: dCode.trim().toUpperCase(),
        name: dName.trim(),
        isActive: true,
      });
      setDCode('');
      setDName('');
      await onRefresh();
      setFeedback({ type: 'ok', text: `Added dimension tag ${dCode.trim().toUpperCase()}.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save dimension.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(rAmt) || 0;
    const drAcc = activeAccounts.find((a) => a.code === effectiveDrAcc);
    const crAcc = activeAccounts.find((a) => a.code === effectiveCrAcc);
    if (!rName.trim() || !drAcc || !crAcc || amt <= 0) {
      setFeedback({ type: 'err', text: 'Enter template name, debit/credit accounts, and positive amount.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await saveRecurringTemplate(org.id, {
        name: rName.trim(),
        frequency: rFreq,
        nextRunDate: rNextDate,
        journalCode: org.primaryFrameworkId === 'ohada_syscohada' ? 'OD' : 'GJ',
        description: (rDesc || rName).trim(),
        lines: [
          { accountCode: drAcc.code, accountName: drAcc.name, debit: amt, credit: 0, memo: rName.trim() },
          { accountCode: crAcc.code, accountName: crAcc.name, debit: 0, credit: amt, memo: rName.trim() },
        ],
        isActive: true,
      });
      setRName('');
      setRDesc('');
      setRAmt('');
      await onRefresh();
      setFeedback({ type: 'ok', text: `Created recurring journal template "${rName.trim()}".` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save template.' });
    } finally {
      setSaving(false);
    }
  };

  const handleRunRecurring = async (tpl: RecurringTemplate) => {
    setSaving(true);
    setFeedback(null);
    try {
      const totalDebit = tpl.lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
      const totalCredit = tpl.lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
      const entryNumber = `REC-${tpl.nextRunDate.replace(/-/g, '').slice(0, 6)}-${Date.now().toString().slice(-3)}`;
      await saveJournalEntry(org.id, {
        frameworkId: org.primaryFrameworkId,
        entryNumber,
        date: tpl.nextRunDate,
        period: tpl.nextRunDate.slice(0, 7),
        journalCode: tpl.journalCode,
        description: `${tpl.description} (${tpl.name})`,
        reference: entryNumber,
        treatmentTopic: 'Recurring',
        status: 'posted',
        totalDebit,
        totalCredit,
        lines: tpl.lines,
        preparedBy: userName,
      });

      const dt = new Date(`${tpl.nextRunDate}T00:00:00Z`);
      if (tpl.frequency === 'monthly') dt.setUTCMonth(dt.getUTCMonth() + 1);
      else if (tpl.frequency === 'quarterly') dt.setUTCMonth(dt.getUTCMonth() + 3);
      else dt.setUTCFullYear(dt.getUTCFullYear() + 1);

      await updateRecurringTemplate(org.id, tpl.id, {
        lastRunDate: tpl.nextRunDate,
        nextRunDate: dt.toISOString().slice(0, 10),
      });
      await onRefresh();
      setFeedback({ type: 'ok', text: `Posted recurring journal ${entryNumber} and advanced next run date.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to run recurring template.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500">FP&amp;A, Cost Centers, Projects &amp; Automated Recurring Journals</p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-900">Planning, Budgets &amp; Analytics</h2>
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70">
          {([
            ['budgets', 'Budget vs. Actual'],
            ['forecast', '13-Week Cash Forecast'],
            ['dimensions', 'Dimensions & P&L'],
            ['recurring', 'Recurring Journals'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                tab === key ? 'bg-white text-slate-900' : 'text-slate-600'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div className={`p-3 border text-xs break-words ${feedback.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-red-50 border-red-200 text-red-800'}`}>
          {feedback.text}
        </div>
      )}

      {tab === 'budgets' && (
        <div className="space-y-6">
          <form onSubmit={handleSaveBudget} className="bg-white border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">P&amp;L Account</label>
              <select value={effectiveBAcc} onChange={(e) => setBAccountCode(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 bg-white">
                {pnlAccounts.map((a) => (
                  <option key={a.id} value={a.code}>{a.code} — {a.name} ({a.classification})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Period</label>
              <input value={bPeriod} onChange={(e) => setBPeriod(e.target.value)} placeholder="2026 or 2026-Q1" className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Dimension</label>
              <select value={bDim} onChange={(e) => setBDim(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 bg-white">
                <option value="">All / Company</option>
                {dimensions.map((d) => <option key={d.id} value={d.code}>{d.code} · {d.name}</option>)}
              </select>
            </div>
            <div className="flex gap-2">
              <input type="number" step="0.01" required placeholder="Budget" value={bAmount} onChange={(e) => setBAmount(e.target.value)} className="flex-1 min-w-0 px-2.5 py-2 text-xs font-mono border border-slate-300" />
              <button type="submit" disabled={saving} className="px-3 py-2 text-xs font-semibold text-white bg-emerald-900 cursor-pointer whitespace-nowrap">
                <Plus className="w-3.5 h-3.5 inline" /> Add
              </button>
            </div>
          </form>

          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">FY {org.fiscalYear} Variance Analysis</h3>
            <select value={dimFilter} onChange={(e) => setDimFilter(e.target.value)} className="px-3 py-1.5 text-xs border border-slate-300 bg-white">
              <option value="all">All Dimensions</option>
              {dimensions.map((d) => <option key={d.id} value={d.code}>{d.code} · {d.name}</option>)}
            </select>
          </div>

          {budgetRows.length > 0 && (
            <div className="bg-white border border-slate-200 p-4 h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={budgetRows.slice(0, 10)}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="accountCode" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(val: unknown) => formatMoney(Number(val) || 0, currency)} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="budget" name="Budget" fill="#94a3b8" />
                  <Bar dataKey="actual" name="Actual" fill="#064e3b" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 px-4">Account</th>
                  <th className="py-2.5 px-4">Class</th>
                  <th className="py-2.5 px-4 text-right">Budget</th>
                  <th className="py-2.5 px-4 text-right">Actual</th>
                  <th className="py-2.5 px-4 text-right">Favorable / (Adv.)</th>
                  <th className="py-2.5 px-4 text-right">Var %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {budgetRows.length === 0 ? (
                  <tr><td colSpan={6} className="py-8 text-center text-slate-500">Add a budget line above or post P&amp;L entries to compare variance.</td></tr>
                ) : budgetRows.map((r) => (
                  <tr key={r.accountCode}>
                    <td className="py-2.5 px-4 font-mono text-slate-900">{r.accountCode} · {r.accountName}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-500">{r.classification}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(r.budget, currency)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(r.actual, currency)}</td>
                    <td className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold ${r.variance >= 0 ? 'text-emerald-800' : 'text-red-700'}`}>
                      {formatMoney(r.variance, currency)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {r.variancePct === null ? '—' : `${r.variancePct.toFixed(1)}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {budgets.length > 0 && (
            <div className="bg-white border border-slate-200 overflow-x-auto">
              <div className="px-4 py-2.5 border-b border-slate-200 text-xs font-semibold text-slate-900">Saved Budget Lines</div>
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-slate-100">
                  {budgets.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2 px-4 font-mono">{b.period}</td>
                      <td className="py-2 px-4 font-mono">{b.accountCode} · {b.accountName}</td>
                      <td className="py-2 px-4 font-mono text-slate-500">{b.dimensionTag || 'Company'}</td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums">{formatMoney(b.budgetAmount, currency)}</td>
                      <td className="py-2 px-4 text-right">
                        <button
                          onClick={async () => {
                            try {
                              await deleteBudgetLine(org.id, b.id);
                              await onRefresh();
                            } catch (err) {
                              setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete budget line.' });
                            }
                          }}
                          className="text-slate-400 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'forecast' && (
        <div className="space-y-6">
          <div className="grid grid-cols-3 border border-slate-200 bg-white divide-x divide-slate-200">
            <div className="p-4">
              <div className="text-xs text-slate-500">Opening Cash Position</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">{formatMoney(openingCash, currency)}</div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">Projected W13 Closing Cash</div>
              <div className={`mt-1 text-xl font-semibold font-mono tabular-nums ${(forecastPoints[12]?.closingCash ?? openingCash) >= 0 ? 'text-emerald-900' : 'text-red-700'}`}>
                {formatMoney(forecastPoints[12]?.closingCash ?? openingCash, currency)}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">Total Projected Outflows</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-amber-800">
                {formatMoney(forecastPoints.reduce((s, p) => s + p.outflows, 0), currency)}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 p-4 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={forecastPoints}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="weekLabel" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(val: unknown) => formatMoney(Number(val) || 0, currency)} />
                <Area type="monotone" dataKey="closingCash" name="Projected Cash" stroke="#064e3b" fill="#d1fae5" />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 px-4">Week</th>
                  <th className="py-2 px-4">Start Date</th>
                  <th className="py-2 px-4 text-right">AR Inflows</th>
                  <th className="py-2 px-4 text-right">AP / Recurring Outflows</th>
                  <th className="py-2 px-4 text-right">Net Flow</th>
                  <th className="py-2 px-4 text-right">Closing Cash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {forecastPoints.map((p) => (
                  <tr key={p.weekLabel}>
                    <td className="py-2 px-4 font-mono font-medium">{p.weekLabel}</td>
                    <td className="py-2 px-4 font-mono text-slate-600">{p.weekStart}</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums text-emerald-800">{formatMoney(p.inflows, currency)}</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums text-amber-800">{formatMoney(p.outflows, currency)}</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums">{formatMoney(p.netFlow, currency)}</td>
                    <td className={`py-2 px-4 text-right font-mono tabular-nums font-semibold ${p.closingCash >= 0 ? 'text-slate-900' : 'text-red-700'}`}>
                      {formatMoney(p.closingCash, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'dimensions' && (
        <div className="space-y-6">
          <form onSubmit={handleSaveDimension} className="bg-white border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
              <select value={dType} onChange={(e) => setDType(e.target.value as 'department' | 'branch' | 'project' | 'grant')} className="w-full px-3 py-2 text-xs border border-slate-300 bg-white">
                <option value="department">Department</option>
                <option value="branch">Branch / Site</option>
                <option value="project">Project</option>
                <option value="grant">Grant / Donor</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Code *</label>
              <input required value={dCode} onChange={(e) => setDCode(e.target.value)} placeholder="DLA-OPS" className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Name *</label>
              <input required value={dName} onChange={(e) => setDName(e.target.value)} placeholder="Douala Operations" className="w-full px-3 py-2 text-xs border border-slate-300" />
            </div>
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold text-white bg-emerald-900 cursor-pointer">
              Add Dimension
            </button>
          </form>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 overflow-x-auto">
              <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-900">Active Tracking Dimensions</div>
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-slate-100">
                  {dimensions.length === 0 ? (
                    <tr><td className="py-6 px-4 text-slate-500">No dimension tags created yet.</td></tr>
                  ) : dimensions.map((d) => (
                    <tr key={d.id}>
                      <td className="py-2 px-4 font-mono font-semibold text-slate-900">{d.code}</td>
                      <td className="py-2 px-4">{d.name}</td>
                      <td className="py-2 px-4 font-mono text-slate-500">{d.type}</td>
                      <td className="py-2 px-4 text-right">
                        <button
                          onClick={async () => {
                            try {
                              await deleteDimensionTag(org.id, d.id);
                              await onRefresh();
                            } catch (err) {
                              setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete dimension.' });
                            }
                          }}
                          className="text-slate-400 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-white border border-slate-200 overflow-x-auto">
              <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-900">Dimensional Profit &amp; Loss</div>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 px-4">Tag</th>
                    <th className="py-2 px-4 text-right">Revenue</th>
                    <th className="py-2 px-4 text-right">Expense</th>
                    <th className="py-2 px-4 text-right">Net Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dimPnlRows.length === 0 ? (
                    <tr><td colSpan={4} className="py-6 px-4 text-slate-500">Post P&amp;L lines tagged with dimensions to analyze segment margins.</td></tr>
                  ) : dimPnlRows.map((r) => (
                    <tr key={r.dimensionTag}>
                      <td className="py-2 px-4 font-mono font-medium">{r.dimensionTag}</td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums">{formatMoney(r.revenue, currency)}</td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums">{formatMoney(r.expense, currency)}</td>
                      <td className={`py-2 px-4 text-right font-mono tabular-nums font-semibold ${r.netResult >= 0 ? 'text-emerald-900' : 'text-red-700'}`}>
                        {formatMoney(r.netResult, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'recurring' && (
        <div className="space-y-6">
          <form onSubmit={handleSaveRecurring} className="bg-white border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Template Name *</label>
              <input required value={rName} onChange={(e) => setRName(e.target.value)} placeholder="Monthly Office Rent" className="w-full px-3 py-2 text-xs border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Frequency</label>
              <select value={rFreq} onChange={(e) => setRFreq(e.target.value as 'monthly' | 'quarterly' | 'annual')} className="w-full px-3 py-2 text-xs border border-slate-300 bg-white">
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="annual">Annual</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Next Run Date</label>
              <input type="date" required value={rNextDate} onChange={(e) => setRNextDate(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Amount *</label>
              <input type="number" step="0.01" min="0.01" required value={rAmt} onChange={(e) => setRAmt(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <button type="submit" disabled={saving} className="px-3 py-2 text-xs font-semibold text-white bg-emerald-900 cursor-pointer">
              Save Template
            </button>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Debit Account</label>
              <select value={effectiveDrAcc} onChange={(e) => setRDrAcc(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 bg-white">
                {activeAccounts.map((a) => <option key={a.id} value={a.code}>{a.code} — {a.name}</option>)}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Credit Account</label>
              <select value={effectiveCrAcc} onChange={(e) => setRCrAcc(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 bg-white">
                {activeAccounts.map((a) => <option key={a.id} value={a.code}>{a.code} — {a.name}</option>)}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Narrative</label>
              <input value={rDesc} onChange={(e) => setRDesc(e.target.value)} placeholder="Recurring accrual or payment" className="w-full px-3 py-2 text-xs border border-slate-300" />
            </div>
          </form>

          <div className="bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 px-4">Template</th>
                  <th className="py-2.5 px-4">Frequency</th>
                  <th className="py-2.5 px-4">Next Run</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recurringTemplates.length === 0 ? (
                  <tr><td colSpan={5} className="py-8 text-center text-slate-500">No recurring journal templates configured yet.</td></tr>
                ) : recurringTemplates.map((t) => {
                  const amt = t.lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
                  return (
                    <tr key={t.id}>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{t.name}</div>
                        <div className="text-[11px] text-slate-500">{t.description}</div>
                      </td>
                      <td className="py-2.5 px-4 font-mono">{t.frequency}</td>
                      <td className="py-2.5 px-4 font-mono">{t.nextRunDate}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(amt, currency)}</td>
                      <td className="py-2.5 px-4 text-right space-x-3 whitespace-nowrap">
                        <button
                          onClick={() => handleRunRecurring(t)}
                          disabled={saving}
                          className="text-emerald-900 font-semibold hover:underline cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 inline mr-0.5" /> Run Due Entry
                        </button>
                        <button
                          onClick={async () => {
                            try {
                              await deleteRecurringTemplate(org.id, t.id);
                              await onRefresh();
                            } catch (err) {
                              setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete template.' });
                            }
                          }}
                          className="text-slate-400 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
