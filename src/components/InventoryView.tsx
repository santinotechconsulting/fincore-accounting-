import { useMemo, useRef, useState } from 'react';
import { PackagePlus, Plus, Trash2, Upload } from 'lucide-react';
import {
  ChartOfAccount,
  InventoryItem,
  Organization,
} from '../types/accounting';
import { formatMoney } from '../data/frameworksCatalog';
import { parseCsvLine } from '../lib/accountingEngine';
import { computeWeightedAveragePurchase } from '../lib/erpEngine';
import {
  deleteInventoryItem,
  saveInventoryItem,
  updateInventoryItem,
} from '../lib/erpService';
import { saveJournalEntry } from '../lib/firestoreService';

interface Props {
  org: Organization;
  accounts: ChartOfAccount[];
  items: InventoryItem[];
  userName: string;
  onRefresh: () => Promise<void>;
}

export function InventoryView({ org, accounts, items, userName, onRefresh }: Props) {
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const currency = org.functionalCurrency;
  const activeAccounts = accounts.filter((a) => a.frameworkId === org.primaryFrameworkId && a.isActive);
  const defaultInvAcc =
    activeAccounts.find((a) => /31|1001|1500|stock|invent|marchand/i.test(`${a.code} ${a.name}`) && a.classification === 'asset')?.code ||
    activeAccounts.find((a) => a.classification === 'asset')?.code ||
    '311';
  const defaultCogsAcc =
    activeAccounts.find((a) => /601|603|5000|cost of sales|achats|cogs/i.test(`${a.code} ${a.name}`) && a.classification === 'expense')?.code ||
    activeAccounts.find((a) => a.classification === 'expense')?.code ||
    '601';
  const cashAcc =
    activeAccounts.find((a) => /521|1200|1800|cash|bank|banque/i.test(`${a.code} ${a.name}`) && a.classification === 'asset') ||
    activeAccounts.find((a) => a.classification === 'asset');

  // New SKU form
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('pcs');
  const [qty, setQty] = useState('0');
  const [cost, setCost] = useState('0');
  const [reorder, setReorder] = useState('10');
  const [invAcc, setInvAcc] = useState('');
  const [cogsAcc, setCogsAcc] = useState('');

  // Movement inline drawer
  const [movingItem, setMovingItem] = useState<{ item: InventoryItem; mode: 'receive' | 'issue' } | null>(null);
  const [mvQty, setMvQty] = useState('');
  const [mvUnitCost, setMvUnitCost] = useState('');
  const [mvDate, setMvDate] = useState(`${org.fiscalYear}-03-31`);

  // Payroll CSV batch import
  const payrollInputRef = useRef<HTMLInputElement>(null);

  const summary = useMemo(() => {
    const totalValue = items.reduce((s, i) => s + i.quantityOnHand * i.averageUnitCost, 0);
    const lowStock = items.filter((i) => i.quantityOnHand <= i.reorderLevel).length;
    return { totalValue, lowStock, skuCount: items.length };
  }, [items]);

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sku.trim() || !name.trim()) return;
    setSaving(true);
    setFeedback(null);
    try {
      await saveInventoryItem(org.id, {
        sku: sku.trim().toUpperCase(),
        name: name.trim(),
        unit: unit.trim() || 'pcs',
        quantityOnHand: Math.max(0, Number(qty) || 0),
        averageUnitCost: Math.max(0, Number(cost) || 0),
        inventoryAccountCode: invAcc || defaultInvAcc,
        cogsAccountCode: cogsAcc || defaultCogsAcc,
        reorderLevel: Math.max(0, Number(reorder) || 0),
        isActive: true,
      });
      setSku('');
      setName('');
      setQty('0');
      setCost('0');
      setShowForm(false);
      await onRefresh();
      setFeedback({ type: 'ok', text: `SKU ${sku.trim().toUpperCase()} added to inventory register.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save inventory SKU.' });
    } finally {
      setSaving(false);
    }
  };

  const handleStockMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movingItem) return;
    const { item, mode } = movingItem;
    const q = Number(mvQty) || 0;
    if (q <= 0) {
      setFeedback({ type: 'err', text: 'Quantity must be positive.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      if (mode === 'receive') {
        const unitCost = Number(mvUnitCost) || item.averageUnitCost;
        const calc = computeWeightedAveragePurchase(item, q, unitCost);
        await saveJournalEntry(org.id, {
          frameworkId: org.primaryFrameworkId,
          entryNumber: `STK-IN-${item.sku}-${Date.now().toString().slice(-4)}`,
          date: mvDate,
          period: mvDate.slice(0, 7),
          journalCode: org.primaryFrameworkId === 'ohada_syscohada' ? 'AC' : 'GJ',
          description: `Stock receipt: ${q} ${item.unit} × ${item.sku} (${item.name})`,
          reference: item.sku,
          treatmentTopic: 'Inventory',
          status: 'posted',
          totalDebit: calc.totalPurchaseCost,
          totalCredit: calc.totalPurchaseCost,
          lines: [
            {
              accountCode: item.inventoryAccountCode,
              accountName: activeAccounts.find((a) => a.code === item.inventoryAccountCode)?.name || 'Inventory',
              debit: calc.totalPurchaseCost,
              credit: 0,
              memo: `${q} ${item.unit} @ ${unitCost}`,
            },
            {
              accountCode: cashAcc?.code || '521',
              accountName: cashAcc?.name || 'Cash & Bank',
              debit: 0,
              credit: calc.totalPurchaseCost,
              memo: `Inventory receipt ${item.sku}`,
            },
          ],
          preparedBy: userName,
        });
        await updateInventoryItem(org.id, item.id, {
          quantityOnHand: calc.newQty,
          averageUnitCost: calc.newAvgCost,
        });
        setFeedback({
          type: 'ok',
          text: `Received ${q} ${item.unit} of ${item.sku}. New WAC: ${formatMoney(calc.newAvgCost, currency)}.`,
        });
      } else {
        if (q > item.quantityOnHand) {
          setFeedback({ type: 'err', text: `Only ${item.quantityOnHand} ${item.unit} available on hand.` });
          setSaving(false);
          return;
        }
        const totalCogs = Math.round(q * item.averageUnitCost * 100) / 100;
        await saveJournalEntry(org.id, {
          frameworkId: org.primaryFrameworkId,
          entryNumber: `STK-OUT-${item.sku}-${Date.now().toString().slice(-4)}`,
          date: mvDate,
          period: mvDate.slice(0, 7),
          journalCode: org.primaryFrameworkId === 'ohada_syscohada' ? 'OD' : 'GJ',
          description: `COGS issue: ${q} ${item.unit} × ${item.sku} (${item.name})`,
          reference: item.sku,
          treatmentTopic: 'Inventory',
          status: 'posted',
          totalDebit: totalCogs,
          totalCredit: totalCogs,
          lines: [
            {
              accountCode: item.cogsAccountCode,
              accountName: activeAccounts.find((a) => a.code === item.cogsAccountCode)?.name || 'Cost of Goods Sold',
              debit: totalCogs,
              credit: 0,
              memo: `${q} ${item.unit} @ WAC ${item.averageUnitCost}`,
            },
            {
              accountCode: item.inventoryAccountCode,
              accountName: activeAccounts.find((a) => a.code === item.inventoryAccountCode)?.name || 'Inventory',
              debit: 0,
              credit: totalCogs,
              memo: `Inventory issue ${item.sku}`,
            },
          ],
          preparedBy: userName,
        });
        await updateInventoryItem(org.id, item.id, {
          quantityOnHand: Math.max(0, item.quantityOnHand - q),
        });
        setFeedback({
          type: 'ok',
          text: `Issued ${q} ${item.unit} of ${item.sku} to COGS (${formatMoney(totalCogs, currency)}).`,
        });
      }
      setMovingItem(null);
      setMvQty('');
      setMvUnitCost('');
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to post stock movement.' });
    } finally {
      setSaving(false);
    }
  };

  const handlePayrollCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSaving(true);
    setFeedback(null);
    try {
      const text = await file.text();
      const rows = text.trim().split(/\r?\n/).filter((r) => r.trim().length > 0);
      if (rows.length < 2) throw new Error('Payroll CSV must include a header row and at least one line.');
      const header = parseCsvLine(rows[0]).map((h) => h.toLowerCase());
      const codeIdx = Math.max(0, header.findIndex((h) => h.includes('account') || h.includes('code')));
      const nameIdx = header.findIndex((h) => h.includes('name') || h.includes('label') || h.includes('desc'));
      const drIdx = header.findIndex((h) => h.includes('debit'));
      const crIdx = header.findIndex((h) => h.includes('credit'));

      const lines = rows.slice(1).map((r) => {
        const cols = parseCsvLine(r);
        const accCode = (cols[codeIdx] || '').trim();
        const debit = drIdx >= 0 ? Math.max(0, Number((cols[drIdx] || '0').replace(/[^0-9.-]/g, '')) || 0) : 0;
        const credit = crIdx >= 0 ? Math.max(0, Number((cols[crIdx] || '0').replace(/[^0-9.-]/g, '')) || 0) : 0;
        const matched = activeAccounts.find((a) => a.code === accCode);
        return {
          accountCode: accCode,
          accountName: (nameIdx >= 0 ? cols[nameIdx] : matched?.name) || `Account ${accCode}`,
          debit,
          credit,
          memo: 'Payroll CSV import',
        };
      }).filter((l) => l.accountCode && (l.debit > 0 || l.credit > 0));

      const totalDebit = lines.reduce((s, l) => s + l.debit, 0);
      const totalCredit = lines.reduce((s, l) => s + l.credit, 0);
      if (lines.length < 2 || Math.abs(totalDebit - totalCredit) >= 0.01) {
        throw new Error(`Payroll CSV does not balance (Debits ${totalDebit.toFixed(2)} vs Credits ${totalCredit.toFixed(2)}). Expect columns: account_code,name,debit,credit.`);
      }

      const entryNumber = `PAY-${org.fiscalYear}-${Date.now().toString().slice(-4)}`;
      await saveJournalEntry(org.id, {
        frameworkId: org.primaryFrameworkId,
        entryNumber,
        date: new Date().toISOString().slice(0, 10),
        period: new Date().toISOString().slice(0, 7),
        journalCode: org.primaryFrameworkId === 'ohada_syscohada' ? 'OD' : 'GJ',
        description: `Payroll summary batch import (${file.name})`,
        reference: entryNumber,
        treatmentTopic: 'Payroll & CNPS/PAYE',
        status: 'draft',
        totalDebit,
        totalCredit,
        lines,
        preparedBy: userName,
      });
      await onRefresh();
      setFeedback({ type: 'ok', text: `Imported balanced payroll draft journal ${entryNumber} (${formatMoney(totalDebit, currency)}). Review & approve in Journals & Ledger.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to import payroll CSV.' });
    } finally {
      setSaving(false);
      if (payrollInputRef.current) payrollInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500">IAS 2 / OHADA Class 3 Weighted-Average Costing &amp; Payroll Batch Importer</p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-900">Inventory &amp; Payroll Import</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={payrollInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handlePayrollCsvImport}
            className="hidden"
          />
          <button
            onClick={() => payrollInputRef.current?.click()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" /> Import Payroll CSV
          </button>
          <button
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" /> New SKU
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-3 border border-slate-200 bg-white divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Total Inventory Valuation</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-emerald-900">{formatMoney(summary.totalValue, currency)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Active SKUs</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">{summary.skuCount}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">At / Below Reorder Level</div>
          <div className={`mt-1 text-xl font-semibold font-mono tabular-nums ${summary.lowStock > 0 ? 'text-amber-800' : 'text-slate-900'}`}>{summary.lowStock}</div>
        </div>
      </div>

      {feedback && (
        <div className={`p-3 border text-xs break-words ${feedback.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-red-50 border-red-200 text-red-800'}`}>
          {feedback.text}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSaveItem} className="bg-white border border-slate-200 p-5 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">SKU *</label>
            <input required value={sku} onChange={(e) => setSku(e.target.value)} placeholder="SKU-101" className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Item Name *</label>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Cocoa beans grade A" className="w-full px-3 py-2 text-xs border border-slate-300" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Unit</label>
            <input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="kg / pcs" className="w-full px-3 py-2 text-xs border border-slate-300" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Opening Qty</label>
            <input type="number" min="0" step="0.01" value={qty} onChange={(e) => setQty(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Opening Unit Cost</label>
            <input type="number" min="0" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Reorder Level</label>
            <input type="number" min="0" step="1" value={reorder} onChange={(e) => setReorder(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Inventory / COGS Codes</label>
            <div className="grid grid-cols-2 gap-1.5">
              <input value={invAcc} onChange={(e) => setInvAcc(e.target.value)} placeholder={defaultInvAcc} className="px-2 py-2 text-xs font-mono border border-slate-300" />
              <input value={cogsAcc} onChange={(e) => setCogsAcc(e.target.value)} placeholder={defaultCogsAcc} className="px-2 py-2 text-xs font-mono border border-slate-300" />
            </div>
          </div>
          <div className="md:col-span-4 flex justify-end">
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold text-white bg-emerald-900 cursor-pointer">
              Save SKU
            </button>
          </div>
        </form>
      )}

      {movingItem && (
        <form onSubmit={handleStockMovement} className="bg-amber-50 border border-amber-200 p-4 flex flex-wrap items-end gap-3">
          <div className="text-xs text-amber-950 font-medium mr-auto">
            {movingItem.mode === 'receive' ? 'Receive stock for' : 'Issue stock to COGS for'} <strong>{movingItem.item.sku}</strong> ({movingItem.item.quantityOnHand} {movingItem.item.unit} on hand)
          </div>
          <input type="date" required value={mvDate} onChange={(e) => setMvDate(e.target.value)} className="px-2.5 py-1.5 text-xs font-mono border border-amber-300 bg-white" />
          <input type="number" step="0.01" min="0.01" required placeholder="Qty" value={mvQty} onChange={(e) => setMvQty(e.target.value)} className="px-2.5 py-1.5 text-xs font-mono border border-amber-300 bg-white w-24" />
          {movingItem.mode === 'receive' && (
            <input type="number" step="0.01" min="0.01" required placeholder="Unit cost" value={mvUnitCost} onChange={(e) => setMvUnitCost(e.target.value)} className="px-2.5 py-1.5 text-xs font-mono border border-amber-300 bg-white w-28" />
          )}
          <button type="submit" disabled={saving} className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-900 cursor-pointer">
            Post to GL
          </button>
          <button type="button" onClick={() => setMovingItem(null)} className="px-3 py-1.5 text-xs border border-amber-300 bg-white cursor-pointer">
            Cancel
          </button>
        </form>
      )}

      <div className="bg-white border border-slate-200 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th className="py-2.5 px-4">SKU</th>
              <th className="py-2.5 px-4">Description</th>
              <th className="py-2.5 px-4 text-right">Qty on Hand</th>
              <th className="py-2.5 px-4 text-right">Weighted Avg Cost</th>
              <th className="py-2.5 px-4 text-right">Total Value</th>
              <th className="py-2.5 px-4">Accounts</th>
              <th className="py-2.5 px-4 text-right">Movements</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-500">
                  No inventory SKUs added yet. Track Class 3 / IAS 2 stock valuations here.
                </td>
              </tr>
            ) : (
              items.map((item) => {
                const value = item.quantityOnHand * item.averageUnitCost;
                const low = item.quantityOnHand <= item.reorderLevel;
                return (
                  <tr key={item.id}>
                    <td className="py-2.5 px-4 font-mono font-medium text-slate-900">{item.sku}</td>
                    <td className="py-2.5 px-4">
                      {item.name}
                      {low && <span className="ml-2 text-[11px] font-mono text-amber-800">LOW</span>}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{item.quantityOnHand} {item.unit}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(item.averageUnitCost, currency)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">{formatMoney(value, currency)}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-500">{item.inventoryAccountCode} / {item.cogsAccountCode}</td>
                    <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        onClick={() => {
                          setMovingItem({ item, mode: 'receive' });
                          setMvUnitCost(String(item.averageUnitCost || ''));
                        }}
                        className="text-emerald-900 font-semibold hover:underline cursor-pointer"
                      >
                        <PackagePlus className="w-3.5 h-3.5 inline mr-0.5" /> Receive
                      </button>
                      <button
                        onClick={() => setMovingItem({ item, mode: 'issue' })}
                        className="text-slate-700 hover:underline cursor-pointer"
                      >
                        Issue COGS
                      </button>
                      <button
                        onClick={async () => {
                          try {
                            await deleteInventoryItem(org.id, item.id);
                            await onRefresh();
                          } catch (err) {
                            setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete SKU.' });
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

      <div className="bg-slate-50 border border-slate-200 p-4 text-xs text-slate-600">
        <strong>Payroll CSV Format:</strong> Expected header columns <code className="font-mono text-slate-900">account_code,name,debit,credit</code>. Balanced batches (e.g., gross salaries 661x, CNPS/PAYE liabilities 431x/447x, net payable 422x) are imported as draft journals for review &amp; approval.
      </div>
    </div>
  );
}
