import { useMemo, useState } from 'react';
import { Calculator, Plus, Trash2 } from 'lucide-react';
import {
  ChartOfAccount,
  FixedAssetRecord,
  Organization,
} from '../types/accounting';
import { formatMoney } from '../data/frameworksCatalog';
import { calculateIfrs16LeaseSchedule } from '../lib/accountingEngine';
import { buildMonthlyDepreciationBatch } from '../lib/erpEngine';
import {
  deleteFixedAsset,
  saveFixedAsset,
  updateFixedAsset,
} from '../lib/erpService';
import { saveJournalEntry } from '../lib/firestoreService';

interface Props {
  org: Organization;
  accounts: ChartOfAccount[];
  assets: FixedAssetRecord[];
  userName: string;
  onRefresh: () => Promise<void>;
}

export function AssetsLeasesView({ org, accounts, assets, userName, onRefresh }: Props) {
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [batchPeriod, setBatchPeriod] = useState(`${org.fiscalYear}-03`);
  const [selectedLeaseId, setSelectedLeaseId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const currency = org.functionalCurrency;
  const activeAccounts = accounts.filter((a) => a.frameworkId === org.primaryFrameworkId && a.isActive);
  const defaultAssetAcc =
    activeAccounts.find((a) => /24|21|0020|1100|plant|equipment|property/i.test(`${a.code} ${a.name}`) && a.classification === 'asset')?.code ||
    activeAccounts.find((a) => a.classification === 'asset')?.code ||
    '244';
  const defaultAccumAcc =
    activeAccounts.find((a) => /28|accum|amort/i.test(`${a.code} ${a.name}`) && a.classification === 'asset')?.code ||
    defaultAssetAcc;
  const defaultDepExpAcc =
    activeAccounts.find((a) => /681|8000|5300|deprec|dotation/i.test(`${a.code} ${a.name}`) && a.classification === 'expense')?.code ||
    activeAccounts.find((a) => a.classification === 'expense')?.code ||
    '681';

  // Form state
  const [assetKind, setAssetKind] = useState<'ppe' | 'intangible' | 'lease_rou'>('ppe');
  const [tag, setTag] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Equipment & Machinery');
  const [acqDate, setAcqDate] = useState(`${org.fiscalYear}-01-15`);
  const [cost, setCost] = useState('');
  const [residual, setResidual] = useState('0');
  const [lifeYears, setLifeYears] = useState('5');
  const [method, setMethod] = useState<'straight_line' | 'declining_balance'>('straight_line');
  const [accumInit, setAccumInit] = useState('0');
  const [annualPayment, setAnnualPayment] = useState('');
  const [discountRate, setDiscountRate] = useState('6.5');
  const [location, setLocation] = useState('');
  const [assetAcc, setAssetAcc] = useState('');
  const [accumAcc, setAccumAcc] = useState('');
  const [depExpAcc, setDepExpAcc] = useState('');

  const totals = useMemo(() => {
    const active = assets.filter((a) => a.status === 'active');
    const gross = active.reduce((s, a) => s + a.cost, 0);
    const accum = active.reduce((s, a) => s + a.accumulatedDepreciation, 0);
    const leaseCount = active.filter((a) => a.assetKind === 'lease_rou').length;
    return { gross, accum, nbv: Math.max(0, gross - accum), leaseCount, activeCount: active.length };
  }, [assets]);

  const batchPreview = useMemo(
    () => buildMonthlyDepreciationBatch(assets, batchPeriod),
    [assets, batchPeriod]
  );

  const selectedLease = assets.find((a) => a.id === selectedLeaseId) || null;
  const leaseSchedule = useMemo(() => {
    if (!selectedLease || selectedLease.assetKind !== 'lease_rou') return null;
    const pmt = selectedLease.annualLeasePayment || selectedLease.cost / Math.max(1, selectedLease.usefulLifeYears);
    return calculateIfrs16LeaseSchedule({
      annualPayment: pmt,
      termYears: selectedLease.usefulLifeYears,
      annualDiscountRatePct: selectedLease.discountRatePct ?? 6,
    });
  }, [selectedLease]);

  const handleSaveAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericCost = Number(cost) || 0;
    const numericLife = Number(lifeYears) || 1;
    if (!tag.trim() || !name.trim() || numericCost < 0 || numericLife <= 0 || numericLife > 100) {
      setFeedback({ type: 'err', text: 'Enter a valid tag, name, cost, and useful life (1–100 years).' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await saveFixedAsset(org.id, {
        assetKind,
        tag: tag.trim(),
        name: name.trim(),
        category: category.trim() || 'General',
        acquisitionDate: acqDate,
        cost: numericCost,
        residualValue: Math.max(0, Number(residual) || 0),
        usefulLifeYears: numericLife,
        method,
        accumulatedDepreciation: Math.max(0, Number(accumInit) || 0),
        status: 'active',
        assetAccountCode: assetAcc || defaultAssetAcc,
        accumDepAccountCode: accumAcc || defaultAccumAcc,
        depExpenseAccountCode: depExpAcc || defaultDepExpAcc,
        ...(assetKind === 'lease_rou'
          ? {
              annualLeasePayment: Number(annualPayment) || undefined,
              discountRatePct: Number(discountRate) || 6,
            }
          : {}),
        location: location.trim() || undefined,
      });
      setTag('');
      setName('');
      setCost('');
      setAccumInit('0');
      setAnnualPayment('');
      setLocation('');
      setShowForm(false);
      await onRefresh();
      setFeedback({ type: 'ok', text: `Registered ${tag.trim()} in the Fixed Asset & Lease Register.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save asset.' });
    } finally {
      setSaving(false);
    }
  };

  const handlePostDepreciationBatch = async () => {
    if (batchPreview.lines.length === 0 || batchPreview.totalCharge <= 0) {
      setFeedback({ type: 'err', text: 'No active depreciable assets with remaining depreciable amount.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      // Firestore journal_entries rule caps lines at 40 (20 assets per batch journal)
      const chunkSize = 20;
      for (let i = 0; i < batchPreview.updates.length; i += chunkSize) {
        const chunkUpdates = batchPreview.updates.slice(i, i + chunkSize);
        const chunkLines = batchPreview.lines.slice(i * 2, (i + chunkSize) * 2);
        const chunkTotal = Math.round(chunkUpdates.reduce((s, u) => s + u.addAmount, 0) * 100) / 100;
        const suffix = batchPreview.updates.length > chunkSize ? `-${Math.floor(i / chunkSize) + 1}` : '';
        const entryNumber = `DEP-${batchPeriod}${suffix}`;
        await saveJournalEntry(org.id, {
          frameworkId: org.primaryFrameworkId,
          entryNumber,
          date: `${batchPeriod}-28`,
          period: batchPeriod,
          journalCode: org.primaryFrameworkId === 'ohada_syscohada' ? 'OD' : 'GJ',
          description: `Monthly depreciation & ROU amortization batch — ${batchPeriod}${suffix}`,
          reference: entryNumber,
          treatmentTopic: 'Depreciation',
          status: 'posted',
          totalDebit: chunkTotal,
          totalCredit: chunkTotal,
          lines: chunkLines,
          preparedBy: userName,
        });
      }

      for (const u of batchPreview.updates) {
        const current = assets.find((a) => a.id === u.assetId);
        if (!current) continue;
        await updateFixedAsset(org.id, u.assetId, {
          accumulatedDepreciation: Math.round((current.accumulatedDepreciation + u.addAmount) * 100) / 100,
        });
      }

      const entryNumber = `DEP-${batchPeriod}`;
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: `Posted balanced depreciation batch ${entryNumber} (${formatMoney(batchPreview.totalCharge, currency)}) and updated ${batchPreview.updates.length} asset(s).`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to post depreciation batch.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDispose = async (asset: FixedAssetRecord) => {
    setSaving(true);
    setFeedback(null);
    try {
      await updateFixedAsset(org.id, asset.id, { status: 'disposed' });
      await onRefresh();
      setFeedback({ type: 'ok', text: `Marked ${asset.tag} (${asset.name}) as disposed.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to dispose asset.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500">IAS 16 PPE, IAS 38 Intangibles &amp; IFRS 16 Right-of-Use Leases</p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-900">Fixed Assets &amp; Leases</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={batchPeriod}
            onChange={(e) => setBatchPeriod(e.target.value)}
            className="px-2.5 py-2 text-xs font-mono border border-slate-300 bg-white"
            aria-label="Depreciation period"
          />
          <button
            onClick={handlePostDepreciationBatch}
            disabled={saving || batchPreview.lines.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Calculator className="w-3.5 h-3.5" /> Generate Monthly Depreciation Batch ({formatMoney(batchPreview.totalCharge, currency)})
          </button>
          <button
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" /> Add Asset / Lease
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Gross Carrying Cost</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">{formatMoney(totals.gross, currency)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Accumulated Depreciation</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-amber-800">{formatMoney(totals.accum, currency)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Net Book Value (NBV)</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-emerald-900">{formatMoney(totals.nbv, currency)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Active Items / ROU Leases</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">
            {totals.activeCount} / {totals.leaseCount}
          </div>
        </div>
      </div>

      {feedback && (
        <div className={`p-3 border text-xs break-words ${feedback.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-red-50 border-red-200 text-red-800'}`}>
          {feedback.text}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSaveAsset} className="bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h3 className="text-sm font-semibold text-slate-900">Register Fixed Asset or IFRS 16 Lease</h3>
            <button type="button" onClick={() => setShowForm(false)} className="text-xs text-slate-500 cursor-pointer">Close</button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Asset Class</label>
              <select value={assetKind} onChange={(e) => setAssetKind(e.target.value as 'ppe' | 'intangible' | 'lease_rou')} className="w-full px-3 py-2 text-xs border border-slate-300 bg-white">
                <option value="ppe">PP&amp;E (IAS 16)</option>
                <option value="intangible">Intangible (IAS 38)</option>
                <option value="lease_rou">ROU Lease (IFRS 16)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Asset Tag *</label>
              <input required value={tag} onChange={(e) => setTag(e.target.value)} placeholder="FA-001" className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Description *</label>
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Delivery truck / Office lease" className="w-full px-3 py-2 text-xs border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
              <input value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Acquisition Date</label>
              <input type="date" required value={acqDate} onChange={(e) => setAcqDate(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Gross Cost ({currency}) *</label>
              <input type="number" step="0.01" min="0" required value={cost} onChange={(e) => setCost(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Residual Value</label>
              <input type="number" step="0.01" min="0" value={residual} onChange={(e) => setResidual(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Useful Life / Term (yrs)</label>
              <input type="number" min="1" max="100" step="0.5" value={lifeYears} onChange={(e) => setLifeYears(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Depreciation Method</label>
              <select value={method} onChange={(e) => setMethod(e.target.value as 'straight_line' | 'declining_balance')} className="w-full px-3 py-2 text-xs border border-slate-300 bg-white">
                <option value="straight_line">Straight-Line</option>
                <option value="declining_balance">Declining Balance (2×)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Opening Accum. Depr.</label>
              <input type="number" step="0.01" min="0" value={accumInit} onChange={(e) => setAccumInit(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Location</label>
              <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Douala HQ / London" className="w-full px-3 py-2 text-xs border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Asset Account Code</label>
              <input value={assetAcc} onChange={(e) => setAssetAcc(e.target.value)} placeholder={defaultAssetAcc} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Accum. Depr. Code</label>
              <input value={accumAcc} onChange={(e) => setAccumAcc(e.target.value)} placeholder={defaultAccumAcc} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Depr. Expense Code</label>
              <input value={depExpAcc} onChange={(e) => setDepExpAcc(e.target.value)} placeholder={defaultDepExpAcc} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            {assetKind === 'lease_rou' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Annual Lease Payment</label>
                  <input type="number" step="0.01" min="0" value={annualPayment} onChange={(e) => setAnnualPayment(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Discount Rate (IBR %)</label>
                  <input type="number" step="0.1" min="0" value={discountRate} onChange={(e) => setDiscountRate(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
                </div>
              </>
            )}
          </div>
          <div className="flex justify-end">
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold text-white bg-emerald-900 cursor-pointer">
              Save Asset Record
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th className="py-2.5 px-4">Tag / Name</th>
              <th className="py-2.5 px-4">Kind</th>
              <th className="py-2.5 px-4">Method / Life</th>
              <th className="py-2.5 px-4 text-right">Cost</th>
              <th className="py-2.5 px-4 text-right">Accum. Depr.</th>
              <th className="py-2.5 px-4 text-right">NBV</th>
              <th className="py-2.5 px-4">Status</th>
              <th className="py-2.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {assets.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-slate-500">
                  No fixed assets or IFRS 16 leases registered yet.
                </td>
              </tr>
            ) : (
              assets.map((a) => {
                const nbv = Math.max(0, a.cost - a.accumulatedDepreciation);
                return (
                  <tr key={a.id} className={a.status === 'disposed' ? 'opacity-60' : ''}>
                    <td className="py-2.5 px-4">
                      <div className="font-mono font-medium text-slate-900">{a.tag}</div>
                      <div className="text-slate-600">{a.name}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono">{a.assetKind === 'lease_rou' ? 'IFRS 16 ROU' : a.assetKind.toUpperCase()}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600">
                      {a.method === 'straight_line' ? 'SL' : 'DDB'} · {a.usefulLifeYears}y
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(a.cost, currency)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-800">{formatMoney(a.accumulatedDepreciation, currency)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-900">{formatMoney(nbv, currency)}</td>
                    <td className="py-2.5 px-4 font-mono">{a.status}</td>
                    <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                      {a.assetKind === 'lease_rou' && (
                        <button
                          onClick={() => setSelectedLeaseId(selectedLeaseId === a.id ? null : a.id)}
                          className="text-emerald-900 font-semibold hover:underline cursor-pointer"
                        >
                          Schedule
                        </button>
                      )}
                      {a.status === 'active' && (
                        <button
                          onClick={() => handleDispose(a)}
                          className="text-amber-800 hover:underline cursor-pointer"
                        >
                          Dispose
                        </button>
                      )}
                      <button
                        onClick={async () => {
                          try {
                            await deleteFixedAsset(org.id, a.id);
                            await onRefresh();
                          } catch (err) {
                            setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete asset.' });
                          }
                        }}
                        className="text-slate-400 hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {selectedLease && leaseSchedule && (
        <div className="bg-white border border-slate-200 overflow-x-auto">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900">
              IFRS 16 Amortization Schedule — {selectedLease.tag} ({selectedLease.name}) · PV {formatMoney(leaseSchedule.presentValue, currency)}
            </span>
            <button onClick={() => setSelectedLeaseId(null)} className="text-xs text-slate-500 cursor-pointer">Close</button>
          </div>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 px-4">Year</th>
                <th className="py-2 px-4 text-right">Opening Liability</th>
                <th className="py-2 px-4 text-right">Interest</th>
                <th className="py-2 px-4 text-right">Lease Payment</th>
                <th className="py-2 px-4 text-right">Closing Liability</th>
                <th className="py-2 px-4 text-right">ROU Asset NBV</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {leaseSchedule.schedule.map((row) => (
                <tr key={row.year}>
                  <td className="py-2 px-4 font-mono">Year {row.year}</td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums">{formatMoney(row.openingLiab, currency)}</td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums">{formatMoney(row.interest, currency)}</td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums">{formatMoney(row.payment, currency)}</td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums">{formatMoney(row.closingLiab, currency)}</td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums font-semibold">{formatMoney(row.rouNbv, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
