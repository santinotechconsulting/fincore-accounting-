import { useEffect, useMemo, useState } from 'react';
import { Download, Layers } from 'lucide-react';
import {
  ChartOfAccount,
  FxRate,
  JournalEntry,
  Organization,
} from '../types/accounting';
import { formatMoney } from '../data/frameworksCatalog';
import { buildDemoBundle } from '../lib/demoAccess';
import {
  computeGroupConsolidation,
  ConsolidationEntityInput,
} from '../lib/erpEngine';
import { loadOrganizationBundle } from '../lib/firestoreService';

interface Props {
  activeOrg: Organization;
  organizations: Organization[];
  activeAccounts: ChartOfAccount[];
  activeJournals: JournalEntry[];
  fxRates: FxRate[];
  demoMode: boolean;
}

interface EntityData {
  accounts: ChartOfAccount[];
  journals: JournalEntry[];
}

export function ConsolidationView({
  activeOrg,
  organizations,
  activeAccounts,
  activeJournals,
  fxRates,
  demoMode,
}: Props) {
  const [groupCurrency, setGroupCurrency] = useState(activeOrg.presentationCurrency || activeOrg.functionalCurrency);
  const [selectedIds, setSelectedIds] = useState<string[]>(() => organizations.map((o) => o.id));
  const [ownershipMap, setOwnershipMap] = useState<Record<string, string>>(() => {
    const m: Record<string, string> = {};
    for (const o of organizations) m[o.id] = String(o.ownershipPct ?? 100);
    return m;
  });
  const [fxOverrideMap, setFxOverrideMap] = useState<Record<string, string>>({});
  const [entityDataMap, setEntityDataMap] = useState<Record<string, EntityData>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Intercompany eliminations
  const [icAssets, setIcAssets] = useState('0');
  const [icLiab, setIcLiab] = useState('0');
  const [icRev, setIcRev] = useState('0');
  const [icExp, setIcExp] = useState('0');

  useEffect(() => {
    let cancelled = false;
    async function loadOthers() {
      setLoading(true);
      setError(null);
      try {
        const next: Record<string, EntityData> = {
          [activeOrg.id]: { accounts: activeAccounts, journals: activeJournals },
        };
        for (const o of organizations) {
          if (o.id === activeOrg.id) continue;
          if (demoMode) {
            const demoB = buildDemoBundle(o);
            next[o.id] = { accounts: demoB.accounts, journals: demoB.journals };
          } else {
            const b = await loadOrganizationBundle(o.id);
            next[o.id] = { accounts: b.accounts, journals: b.journals };
          }
        }
        if (!cancelled) setEntityDataMap(next);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load subsidiary ledgers.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadOthers();
    return () => {
      cancelled = true;
    };
  }, [activeOrg.id, activeAccounts, activeJournals, organizations, demoMode]);

  const toggleEntity = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const consolidation = useMemo(() => {
    const inputs: ConsolidationEntityInput[] = organizations
      .filter((o) => selectedIds.includes(o.id) && entityDataMap[o.id])
      .map((o) => {
        const data = entityDataMap[o.id];
        const manualFx = Number(fxOverrideMap[o.id]);
        const catalogFx = fxRates.find(
          (r) => r.fromCurrency === o.functionalCurrency && r.toCurrency === groupCurrency
        );
        const fxToGroup: FxRate | undefined =
          o.functionalCurrency === groupCurrency
            ? undefined
            : manualFx > 0
            ? {
                id: `fx_${o.id}`,
                ownerId: o.ownerId,
                period: activeOrg.fiscalYear,
                fromCurrency: o.functionalCurrency,
                toCurrency: groupCurrency,
                closingRate: manualFx,
                averageRate: manualFx,
                equityRate: manualFx,
              }
            : catalogFx || {
                id: `fx_default_${o.id}`,
                ownerId: o.ownerId,
                period: activeOrg.fiscalYear,
                fromCurrency: o.functionalCurrency,
                toCurrency: groupCurrency,
                closingRate: 1,
                averageRate: 1,
                equityRate: 1,
              };

        return {
          org: o,
          accounts: data.accounts,
          journals: data.journals,
          ownershipPct: Number(ownershipMap[o.id] ?? o.ownershipPct ?? 100),
          fxToGroup,
        };
      });

    return computeGroupConsolidation(inputs, groupCurrency, {
      icAssetsEliminated: Math.max(0, Number(icAssets) || 0),
      icLiabEliminated: Math.max(0, Number(icLiab) || 0),
      icRevenueEliminated: Math.max(0, Number(icRev) || 0),
      icExpenseEliminated: Math.max(0, Number(icExp) || 0),
    });
  }, [
    organizations,
    selectedIds,
    entityDataMap,
    fxOverrideMap,
    fxRates,
    ownershipMap,
    groupCurrency,
    icAssets,
    icLiab,
    icRev,
    icExp,
    activeOrg.fiscalYear,
  ]);

  const exportCsv = () => {
    const rows = [
      ['Entity', 'Framework', 'Ownership %', 'FX Rate', 'Assets', 'Liabilities', 'Equity', 'Net Income', 'NCI Equity', 'NCI Income'],
      ...consolidation.entities.map((e) => [
        e.name,
        e.framework,
        e.ownershipPct.toFixed(1),
        e.fxRate.toFixed(6),
        e.totalAssets.toFixed(2),
        e.totalLiabilities.toFixed(2),
        e.totalEquity.toFixed(2),
        e.netIncome.toFixed(2),
        e.nciShareEquity.toFixed(2),
        e.nciShareIncome.toFixed(2),
      ]),
      [
        'INTERCOMPANY ELIMINATIONS',
        '',
        '',
        '',
        (-consolidation.eliminations.icAssetsEliminated).toFixed(2),
        (-consolidation.eliminations.icLiabEliminated).toFixed(2),
        (-(consolidation.eliminations.icAssetsEliminated - consolidation.eliminations.icLiabEliminated)).toFixed(2),
        (-consolidation.eliminations.icRevenueEliminated + consolidation.eliminations.icExpenseEliminated).toFixed(2),
        '',
        '',
      ],
      [
        'CONSOLIDATED GROUP TOTAL',
        groupCurrency,
        '',
        '',
        consolidation.consolidatedAssets.toFixed(2),
        consolidation.consolidatedLiabilities.toFixed(2),
        consolidation.consolidatedEquity.toFixed(2),
        consolidation.consolidatedNetIncome.toFixed(2),
        consolidation.totalNciEquity.toFixed(2),
        consolidation.totalNciIncome.toFixed(2),
      ],
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Consolidated-Group-${activeOrg.fiscalYear}-${groupCurrency}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500">IFRS 10 / IAS 21 Multi-Entity Roll-Up, NCI &amp; Intercompany Eliminations</p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-900">Group Consolidation</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={groupCurrency}
            onChange={(e) => setGroupCurrency(e.target.value)}
            className="px-3 py-2 text-xs font-mono border border-slate-300 bg-white"
            aria-label="Group reporting currency"
          >
            {['USD', 'EUR', 'GBP', 'XAF'].map((c) => (
              <option key={c} value={c}>Group Currency: {c}</option>
            ))}
          </select>
          <button
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" /> Export Consolidated CSV
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 border border-red-200 bg-red-50 text-xs text-red-800 break-words">{error}</div>
      )}

      {/* Group KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Consolidated Assets</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">
            {formatMoney(consolidation.consolidatedAssets, groupCurrency)}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Consolidated Liabilities</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">
            {formatMoney(consolidation.consolidatedLiabilities, groupCurrency)}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Consolidated Equity (incl. NCI)</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-emerald-900">
            {formatMoney(consolidation.consolidatedEquity, groupCurrency)}
          </div>
          <div className="mt-0.5 text-[11px] font-mono text-slate-500">
            NCI share: {formatMoney(consolidation.totalNciEquity, groupCurrency)}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Consolidated Net Income</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-emerald-900">
            {formatMoney(consolidation.consolidatedNetIncome, groupCurrency)}
          </div>
          <div className="mt-0.5 text-[11px] font-mono text-slate-500">
            NCI share: {formatMoney(consolidation.totalNciIncome, groupCurrency)}
          </div>
        </div>
      </div>

      {/* Entity Scope & FX / Ownership Controls */}
      <div className="bg-white border border-slate-200 overflow-x-auto">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5" /> Entity Scope, Ownership % &amp; IAS 21 FX Translation
          </span>
          {loading && <span className="text-[11px] font-mono text-slate-500">Loading ledgers…</span>}
        </div>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th className="py-2.5 px-4 w-10">Inc.</th>
              <th className="py-2.5 px-4">Entity</th>
              <th className="py-2.5 px-4">Func. CCY</th>
              <th className="py-2.5 px-4">FX to {groupCurrency}</th>
              <th className="py-2.5 px-4">Ownership %</th>
              <th className="py-2.5 px-4 text-right">Assets</th>
              <th className="py-2.5 px-4 text-right">Equity</th>
              <th className="py-2.5 px-4 text-right">Net Income</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {organizations.map((o) => {
              const row = consolidation.entities.find((e) => e.orgId === o.id);
              const needsFx = o.functionalCurrency !== groupCurrency;
              const catalogFx = fxRates.find(
                (r) => r.fromCurrency === o.functionalCurrency && r.toCurrency === groupCurrency
              );
              return (
                <tr key={o.id}>
                  <td className="py-2.5 px-4">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(o.id)}
                      onChange={() => toggleEntity(o.id)}
                    />
                  </td>
                  <td className="py-2.5 px-4">
                    <div className="font-medium text-slate-900">{o.name}</div>
                    <div className="text-[11px] font-mono text-slate-500">{o.primaryFrameworkId}</div>
                  </td>
                  <td className="py-2.5 px-4 font-mono">{o.functionalCurrency}</td>
                  <td className="py-2.5 px-4">
                    {needsFx ? (
                      <input
                        type="number"
                        step="0.0001"
                        min="0"
                        placeholder={catalogFx ? String(catalogFx.closingRate) : '1.0'}
                        value={fxOverrideMap[o.id] ?? ''}
                        onChange={(e) => setFxOverrideMap((p) => ({ ...p, [o.id]: e.target.value }))}
                        className="w-24 px-2 py-1 text-xs font-mono border border-slate-300"
                      />
                    ) : (
                      <span className="font-mono text-slate-400">1.0000</span>
                    )}
                  </td>
                  <td className="py-2.5 px-4">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="1"
                      value={ownershipMap[o.id] ?? '100'}
                      onChange={(e) => setOwnershipMap((p) => ({ ...p, [o.id]: e.target.value }))}
                      className="w-16 px-2 py-1 text-xs font-mono border border-slate-300"
                    />
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                    {row ? formatMoney(row.totalAssets, groupCurrency) : '—'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                    {row ? formatMoney(row.totalEquity, groupCurrency) : '—'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                    {row ? formatMoney(row.netIncome, groupCurrency) : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Intercompany Eliminations */}
      <div className="bg-white border border-slate-200 p-5">
        <h3 className="text-sm font-semibold text-slate-900 mb-1">Intercompany Eliminations ({groupCurrency})</h3>
        <p className="text-xs text-slate-500 mb-4">
          Enter intercompany balances &amp; transactions to eliminate receivables/payables and intra-group sales/COGS from the consolidated roll-up.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">IC Assets / Receivables</label>
            <input type="number" min="0" step="0.01" value={icAssets} onChange={(e) => setIcAssets(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">IC Liabilities / Payables</label>
            <input type="number" min="0" step="0.01" value={icLiab} onChange={(e) => setIcLiab(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">IC Revenue Eliminated</label>
            <input type="number" min="0" step="0.01" value={icRev} onChange={(e) => setIcRev(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">IC Expense Eliminated</label>
            <input type="number" min="0" step="0.01" value={icExp} onChange={(e) => setIcExp(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
          </div>
        </div>
      </div>

      {/* Consolidated Summary Table */}
      <div className="bg-white border border-slate-200 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th className="py-2.5 px-4">Consolidated Line</th>
              <th className="py-2.5 px-4 text-right">Sum of Entities</th>
              <th className="py-2.5 px-4 text-right">Eliminations</th>
              <th className="py-2.5 px-4 text-right">Consolidated Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="py-2.5 px-4 font-medium">Total Assets</td>
              <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                {formatMoney(consolidation.entities.reduce((s, e) => s + e.totalAssets, 0), groupCurrency)}
              </td>
              <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-800">
                -{formatMoney(consolidation.eliminations.icAssetsEliminated, groupCurrency)}
              </td>
              <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                {formatMoney(consolidation.consolidatedAssets, groupCurrency)}
              </td>
            </tr>
            <tr>
              <td className="py-2.5 px-4 font-medium">Total Liabilities</td>
              <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                {formatMoney(consolidation.entities.reduce((s, e) => s + e.totalLiabilities, 0), groupCurrency)}
              </td>
              <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-800">
                -{formatMoney(consolidation.eliminations.icLiabEliminated, groupCurrency)}
              </td>
              <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                {formatMoney(consolidation.consolidatedLiabilities, groupCurrency)}
              </td>
            </tr>
            <tr>
              <td className="py-2.5 px-4 font-medium">Total Equity (Group + NCI)</td>
              <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                {formatMoney(consolidation.entities.reduce((s, e) => s + e.totalEquity, 0), groupCurrency)}
              </td>
              <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-800">
                -{formatMoney(consolidation.eliminations.icAssetsEliminated - consolidation.eliminations.icLiabEliminated, groupCurrency)}
              </td>
              <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-900">
                {formatMoney(consolidation.consolidatedEquity, groupCurrency)}
              </td>
            </tr>
            <tr className="bg-slate-50 font-semibold">
              <td className="py-3 px-4">Consolidated Net Profit / (Loss)</td>
              <td className="py-3 px-4 text-right font-mono tabular-nums">
                {formatMoney(consolidation.entities.reduce((s, e) => s + e.netIncome, 0), groupCurrency)}
              </td>
              <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-800">
                {formatMoney(consolidation.eliminations.icExpenseEliminated - consolidation.eliminations.icRevenueEliminated, groupCurrency)}
              </td>
              <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-900">
                {formatMoney(consolidation.consolidatedNetIncome, groupCurrency)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
