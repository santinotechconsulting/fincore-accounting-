import { useRef, useState } from 'react';
import { Download, Plus, Search, Sparkles, Trash2, Upload } from 'lucide-react';
import {
  AccountClassification,
  AccountMapping,
  CashFlowCategory,
  ChartOfAccount,
  FrameworkId,
  MappingQuality,
  NormalBalance,
  Organization,
} from '../types/accounting';
import { ACCOUNTING_FRAMEWORKS, getFrameworkDisplayName } from '../data/frameworksCatalog';
import {
  bulkSaveChartOfAccounts,
  deleteAccountMapping,
  saveAccountMapping,
  saveChartOfAccount,
  toggleAccountActive,
  updateChartOfAccount,
} from '../lib/firestoreService';
import { exportRowsToCsv, MappingSuggestion, parseCsvLine, suggestAccountMappings } from '../lib/accountingEngine';
import { inferCashFlowCategory } from '../data/frameworkTemplates';

interface Props {
  org: Organization;
  accounts: ChartOfAccount[];
  mappings: AccountMapping[];
  onRefresh: () => Promise<void>;
}

const VALID_CLASSES: AccountClassification[] = ['asset', 'liability', 'equity', 'revenue', 'expense', 'off_balance', 'analytical'];
const VALID_CF: CashFlowCategory[] = ['operating', 'investing', 'financing', 'cash', 'none'];

export function ChartOfAccountsView({ org, accounts, mappings, onRefresh }: Props) {
  const [tab, setTab] = useState<'coa' | 'mapping'>('coa');
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [showHistorical, setShowHistorical] = useState(false);

  // Add / edit account state
  const [showAddAccount, setShowAddAccount] = useState(false);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [classification, setClassification] = useState<AccountClassification>('asset');
  const [statementCategory, setStatementCategory] = useState('');
  const [cashFlowCategory, setCashFlowCategory] = useState<CashFlowCategory>('operating');
  const [parentCode, setParentCode] = useState('');
  const [normalBalance, setNormalBalance] = useState<NormalBalance>('debit');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [priorPeriodBalance, setPriorPeriodBalance] = useState('0');
  const [saving, setSaving] = useState(false);

  // CSV Import preview state
  const fileRef = useRef<HTMLInputElement>(null);
  const [csvPreview, setCsvPreview] = useState<Omit<ChartOfAccount, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>[]>([]);
  const [csvErrors, setCsvErrors] = useState<string[]>([]);

  // Mapping state
  const [showAddMap, setShowAddMap] = useState(false);
  const [mapSourceCode, setMapSourceCode] = useState('');
  const [mapTargetFw, setMapTargetFw] = useState<FrameworkId>(
    org.primaryFrameworkId === 'ifrs' ? 'ohada_syscohada' : 'ifrs'
  );
  const [mapTargetCode, setMapTargetCode] = useState('');
  const [mapTargetCategory, setMapTargetCategory] = useState('');
  const [mapQuality, setMapQuality] = useState<MappingQuality>('exact');
  const [mapNote, setMapNote] = useState('');
  const [mapStdRef, setMapStdRef] = useState('');
  const [suggestions, setSuggestions] = useState<MappingSuggestion[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const scopedAccounts = accounts.filter((a) =>
    showHistorical ? true : a.frameworkId === org.primaryFrameworkId
  );

  const filteredAccounts = scopedAccounts.filter((a) => {
    const matchesSearch =
      !search.trim() ||
      a.code.toLowerCase().includes(search.toLowerCase()) ||
      a.name.toLowerCase().includes(search.toLowerCase()) ||
      (a.statementCategory || '').toLowerCase().includes(search.toLowerCase());
    const matchesClass = classFilter === 'all' || a.classification === classFilter;
    return matchesSearch && matchesClass;
  });

  const resetAccountForm = () => {
    setEditingAccountId(null);
    setCode('');
    setName('');
    setClassification('asset');
    setStatementCategory('');
    setCashFlowCategory('operating');
    setParentCode('');
    setNormalBalance('debit');
    setOpeningBalance('0');
    setPriorPeriodBalance('0');
    setShowAddAccount(false);
  };

  const handleEditAccount = (acc: ChartOfAccount) => {
    setEditingAccountId(acc.id);
    setCode(acc.code);
    setName(acc.name);
    setClassification(acc.classification);
    setStatementCategory(acc.statementCategory || '');
    setCashFlowCategory(acc.cashFlowCategory || inferCashFlowCategory(acc));
    setParentCode(acc.parentCode || '');
    setNormalBalance(acc.normalBalance);
    setOpeningBalance(String(acc.openingBalance ?? 0));
    setPriorPeriodBalance(String(acc.priorPeriodBalance ?? 0));
    setShowAddAccount(true);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim()) return;
    setSaving(true);
    setFeedback(null);
    try {
      if (editingAccountId) {
        await updateChartOfAccount(org.id, editingAccountId, {
          name: name.trim(),
          classification,
          classLabel: classification.charAt(0).toUpperCase() + classification.slice(1),
          statementCategory: statementCategory.trim() || classification,
          cashFlowCategory,
          normalBalance,
          openingBalance: Number(openingBalance) || 0,
          priorPeriodBalance: Number(priorPeriodBalance) || 0,
        });
        setFeedback({ type: 'ok', text: `Updated account ${code.trim()}.` });
      } else {
        await saveChartOfAccount(org.id, {
          frameworkId: org.primaryFrameworkId,
          code: code.trim(),
          name: name.trim(),
          classification,
          classLabel: classification.charAt(0).toUpperCase() + classification.slice(1),
          statementCategory: statementCategory.trim() || classification,
          cashFlowCategory,
          parentCode: parentCode.trim() || undefined,
          normalBalance,
          isActive: true,
          isRequired: false,
          openingBalance: Number(openingBalance) || 0,
          priorPeriodBalance: Number(priorPeriodBalance) || 0,
          currency: org.functionalCurrency,
        });
        setFeedback({ type: 'ok', text: 'Account added to framework Chart of Accounts.' });
      }
      resetAccountForm();
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save account.' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (acc: ChartOfAccount) => {
    setSaving(true);
    try {
      await toggleAccountActive(org.id, acc.id, !acc.isActive);
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update account status.' });
    } finally {
      setSaving(false);
    }
  };

  const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const rows = text
        .split(/\r?\n/)
        .map((r) => r.trim())
        .filter(Boolean);
      if (rows.length < 2) {
        setCsvErrors(['CSV must contain a header row and at least one account row.']);
        setCsvPreview([]);
        return;
      }
      const existingCodes = new Set(
        accounts.filter((a) => a.frameworkId === org.primaryFrameworkId).map((a) => a.code)
      );
      const parsed: Omit<ChartOfAccount, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>[] = [];
      const errors: string[] = [];

      rows.slice(1).forEach((line, i) => {
        const cols = parseCsvLine(line);
        const [cCode, cName, cClass, cCat, cNorm, cOpen, cPrior, cCf] = cols;
        if (!cCode || !cName) {
          errors.push(`Row ${i + 2}: missing code or name.`);
          return;
        }
        if (existingCodes.has(cCode)) {
          errors.push(`Row ${i + 2}: account code "${cCode}" already exists (skipped).`);
          return;
        }
        const cls = (cClass || 'asset').toLowerCase() as AccountClassification;
        if (!VALID_CLASSES.includes(cls)) {
          errors.push(`Row ${i + 2}: invalid classification "${cClass}".`);
          return;
        }
        const norm: NormalBalance =
          cNorm?.toLowerCase() === 'credit'
            ? 'credit'
            : cNorm?.toLowerCase() === 'debit'
            ? 'debit'
            : cls === 'asset' || cls === 'expense'
            ? 'debit'
            : 'credit';
        const cfRaw = (cCf || '').toLowerCase() as CashFlowCategory;
        const cf = VALID_CF.includes(cfRaw)
          ? cfRaw
          : inferCashFlowCategory({ code: cCode, name: cName, classification: cls, statementCategory: cCat });
        parsed.push({
          frameworkId: org.primaryFrameworkId,
          code: cCode,
          name: cName,
          classification: cls,
          classLabel: cls.charAt(0).toUpperCase() + cls.slice(1),
          statementCategory: cCat || cls,
          cashFlowCategory: cf,
          normalBalance: norm,
          isActive: true,
          isRequired: false,
          openingBalance: Number(cOpen) || 0,
          priorPeriodBalance: Number(cPrior) || 0,
          currency: org.functionalCurrency,
        });
      });

      setCsvPreview(parsed);
      setCsvErrors(errors);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleConfirmCsvImport = async () => {
    if (csvPreview.length === 0) return;
    setSaving(true);
    try {
      const count = await bulkSaveChartOfAccounts(org.id, csvPreview);
      setCsvPreview([]);
      setCsvErrors([]);
      await onRefresh();
      setFeedback({ type: 'ok', text: `Imported ${count} accounts into ${getFrameworkDisplayName(org.primaryFrameworkId)}.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'CSV import failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMapping = async (e: React.FormEvent) => {
    e.preventDefault();
    const src = accounts.find(
      (a) => a.frameworkId === org.primaryFrameworkId && a.code === mapSourceCode
    );
    if (!src || !mapTargetCategory.trim()) return;
    setSaving(true);
    try {
      await saveAccountMapping(org.id, {
        sourceFrameworkId: org.primaryFrameworkId,
        sourceAccountCode: src.code,
        sourceAccountName: src.name,
        targetFrameworkId: mapTargetFw,
        targetAccountCode: mapTargetCode.trim(),
        targetCategory: mapTargetCategory.trim(),
        mappingQuality: mapQuality,
        treatmentNote: mapNote.trim(),
        standardRef: mapStdRef.trim(),
      });
      setShowAddMap(false);
      setMapSourceCode('');
      setMapTargetCode('');
      setMapTargetCategory('');
      setMapNote('');
      setMapStdRef('');
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Account mapping saved.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save mapping.' });
    } finally {
      setSaving(false);
    }
  };

  const handleRunAutoSuggest = () => {
    const found = suggestAccountMappings(
      accounts,
      mappings,
      org.primaryFrameworkId,
      mapTargetFw
    );
    setSuggestions(found);
    if (found.length === 0) {
      setFeedback({ type: 'ok', text: 'All active accounts already have mappings for the selected target framework.' });
    } else {
      setFeedback({ type: 'ok', text: `Generated ${found.length} cross-framework mapping suggestions. Review before applying.` });
    }
  };

  const handleAcceptSuggestion = async (s: MappingSuggestion) => {
    setSaving(true);
    try {
      await saveAccountMapping(org.id, {
        sourceFrameworkId: org.primaryFrameworkId,
        sourceAccountCode: s.sourceAccountCode,
        sourceAccountName: s.sourceAccountName,
        targetFrameworkId: mapTargetFw,
        targetAccountCode: s.targetAccountCode,
        targetCategory: s.targetCategory,
        mappingQuality: s.mappingQuality,
        treatmentNote: s.treatmentNote,
        standardRef: s.standardRef,
      });
      setSuggestions((prev) => prev.filter((item) => item.sourceAccountCode !== s.sourceAccountCode));
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to apply mapping suggestion.' });
    } finally {
      setSaving(false);
    }
  };

  const handleAcceptAllSuggestions = async () => {
    if (suggestions.length === 0) return;
    setSaving(true);
    try {
      for (const s of suggestions) {
        await saveAccountMapping(org.id, {
          sourceFrameworkId: org.primaryFrameworkId,
          sourceAccountCode: s.sourceAccountCode,
          sourceAccountName: s.sourceAccountName,
          targetFrameworkId: mapTargetFw,
          targetAccountCode: s.targetAccountCode,
          targetCategory: s.targetCategory,
          mappingQuality: s.mappingQuality,
          treatmentNote: s.treatmentNote,
          standardRef: s.standardRef,
        });
      }
      const n = suggestions.length;
      setSuggestions([]);
      await onRefresh();
      setFeedback({ type: 'ok', text: `Applied ${n} cross-framework mappings.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to apply all mapping suggestions.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMapping = async (mappingId: string) => {
    try {
      await deleteAccountMapping(org.id, mappingId);
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete mapping.' });
    }
  };

  const handleExportCoa = () => {
    exportRowsToCsv(
      `fincore-coa-${org.primaryFrameworkId}.csv`,
      ['Code', 'Name', 'Classification', 'Category', 'Normal Balance', 'Opening', 'Prior Period', 'Cash Flow', 'Required', 'Active'],
      filteredAccounts.map((a) => [
        a.code,
        a.name,
        a.classification,
        a.statementCategory || '',
        a.normalBalance,
        a.openingBalance ?? 0,
        a.priorPeriodBalance ?? 0,
        a.cashFlowCategory || inferCashFlowCategory(a),
        a.isRequired ? 'Yes' : 'No',
        a.isActive ? 'Active' : 'Inactive',
      ])
    );
  };

  const mappedCodes = new Set(
    mappings
      .filter((m) => m.sourceFrameworkId === org.primaryFrameworkId)
      .map((m) => m.sourceAccountCode)
  );
  const activeCurrentAccounts = accounts.filter(
    (a) => a.frameworkId === org.primaryFrameworkId && a.isActive
  );
  const unmappedAccounts = activeCurrentAccounts.filter((a) => !mappedCodes.has(a.code));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500">
            {getFrameworkDisplayName(org.primaryFrameworkId, org.frameworkVariant)} · {activeCurrentAccounts.length} active accounts · {unmappedAccounts.length} unmapped
          </p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-900">Chart of Accounts &amp; Mapping</h2>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70">
          <button
            onClick={() => setTab('coa')}
            className={`px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
              tab === 'coa' ? 'bg-white text-slate-900' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Chart of Accounts
          </button>
          <button
            onClick={() => setTab('mapping')}
            className={`px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
              tab === 'mapping' ? 'bg-white text-slate-900' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Cross-Framework Mapping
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

      {tab === 'coa' ? (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search code or title…"
                  className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 bg-white w-56 focus:outline-none focus:border-emerald-900"
                />
              </div>
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 bg-white focus:outline-none focus:border-emerald-900"
              >
                <option value="all">All Classifications</option>
                <option value="asset">Assets</option>
                <option value="liability">Liabilities</option>
                <option value="equity">Equity</option>
                <option value="revenue">Revenue</option>
                <option value="expense">Expenses</option>
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 ml-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showHistorical}
                  onChange={(e) => setShowHistorical(e.target.checked)}
                  className="accent-emerald-900"
                />
                Include other/historical frameworks
              </label>
            </div>
            <div className="flex items-center gap-2">
              <input ref={fileRef} type="file" accept=".csv" onChange={handleCsvFile} className="hidden" />
              <button
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" /> Import CSV
              </button>
              <button
                onClick={handleExportCoa}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
              <button
                onClick={() => {
                  resetAccountForm();
                  setShowAddAccount(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" /> Add Account
              </button>
            </div>
          </div>

          {(csvPreview.length > 0 || csvErrors.length > 0) && (
            <div className="bg-white border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-slate-900">
                  CSV Import Preview ({csvPreview.length} valid accounts)
                </h4>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setCsvPreview([]);
                      setCsvErrors([]);
                    }}
                    className="px-3 py-1 text-xs border border-slate-300 cursor-pointer"
                  >
                    Dismiss
                  </button>
                  {csvPreview.length > 0 && (
                    <button
                      disabled={saving}
                      onClick={handleConfirmCsvImport}
                      className="px-3 py-1 text-xs font-semibold text-white bg-emerald-900 cursor-pointer"
                    >
                      Import {csvPreview.length} Accounts
                    </button>
                  )}
                </div>
              </div>
              {csvErrors.length > 0 && (
                <div className="p-2 bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-0.5">
                  {csvErrors.slice(0, 6).map((err, i) => (
                    <div key={i}>{err}</div>
                  ))}
                </div>
              )}
              {csvPreview.length > 0 && (
                <div className="max-h-40 overflow-y-auto border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                        <th className="py-1.5 px-3">Code</th>
                        <th className="py-1.5 px-3">Name</th>
                        <th className="py-1.5 px-3">Class</th>
                        <th className="py-1.5 px-3">Cash Flow</th>
                        <th className="py-1.5 px-3 text-right">Opening</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {csvPreview.map((row, idx) => (
                        <tr key={idx}>
                          <td className="py-1.5 px-3 font-mono">{row.code}</td>
                          <td className="py-1.5 px-3">{row.name}</td>
                          <td className="py-1.5 px-3 capitalize">{row.classification}</td>
                          <td className="py-1.5 px-3 capitalize">{row.cashFlowCategory}</td>
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums">{row.openingBalance ?? 0}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {showAddAccount && (
            <form onSubmit={handleSaveAccount} className="bg-white border border-slate-200 p-5 grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Account Code *</label>
                <input
                  required
                  disabled={Boolean(editingAccountId)}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="e.g., 605 or 4250"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 disabled:bg-slate-50 focus:outline-none focus:border-emerald-900"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Account Name *</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Consulting Revenue — Export"
                  className="w-full px-3 py-2 text-sm border border-slate-300 focus:outline-none focus:border-emerald-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Cash Flow Section</label>
                <select
                  value={cashFlowCategory}
                  onChange={(e) => setCashFlowCategory(e.target.value as CashFlowCategory)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 bg-white"
                >
                  <option value="operating">Operating</option>
                  <option value="investing">Investing</option>
                  <option value="financing">Financing</option>
                  <option value="cash">Cash &amp; Equivalents</option>
                  <option value="none">None / Non-Cash</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Classification</label>
                <select
                  value={classification}
                  onChange={(e) => {
                    const cls = e.target.value as AccountClassification;
                    setClassification(cls);
                    setNormalBalance(cls === 'asset' || cls === 'expense' ? 'debit' : 'credit');
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 bg-white"
                >
                  <option value="asset">Asset</option>
                  <option value="liability">Liability</option>
                  <option value="equity">Equity</option>
                  <option value="revenue">Revenue</option>
                  <option value="expense">Expense</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Normal Balance</label>
                <select
                  value={normalBalance}
                  onChange={(e) => setNormalBalance(e.target.value as NormalBalance)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 bg-white"
                >
                  <option value="debit">Debit</option>
                  <option value="credit">Credit</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Statement Category</label>
                <input
                  value={statementCategory}
                  onChange={(e) => setStatementCategory(e.target.value)}
                  placeholder="e.g., Operating Category"
                  className="w-full px-3 py-2 text-sm border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Parent Code</label>
                <input
                  disabled={Boolean(editingAccountId)}
                  value={parentCode}
                  onChange={(e) => setParentCode(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Opening Balance</label>
                <input
                  type="number"
                  step="0.01"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Prior Year Comparative</label>
                <input
                  type="number"
                  step="0.01"
                  value={priorPeriodBalance}
                  onChange={(e) => setPriorPeriodBalance(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300"
                />
              </div>
              <div className="md:col-span-2 flex items-end justify-end gap-2">
                <button type="button" onClick={resetAccountForm} className="px-3 py-2 text-xs font-medium border border-slate-300 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold text-white bg-emerald-900 cursor-pointer">
                  {editingAccountId ? 'Save Changes' : 'Save Account'}
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Account Name</th>
                  <th className="py-2.5 px-4">Statement Line</th>
                  <th className="py-2.5 px-4">Cash Flow</th>
                  <th className="py-2.5 px-4 text-right">Opening / Prior</th>
                  <th className="py-2.5 px-4">Mapping</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredAccounts.map((acc) => (
                  <tr key={acc.id} className={`hover:bg-slate-50 ${!acc.isActive ? 'opacity-60' : ''}`}>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-800 whitespace-nowrap">
                      {acc.parentCode ? <span className="text-slate-400 mr-1">↳</span> : null}
                      {acc.code}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {acc.name}
                      {acc.isRequired && <span className="ml-2 text-xs text-slate-400">req</span>}
                      {showHistorical && acc.frameworkId !== org.primaryFrameworkId && (
                        <span className="ml-2 text-xs font-mono text-slate-500">({acc.frameworkId})</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">{acc.statementCategory}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 capitalize whitespace-nowrap">
                      {acc.cashFlowCategory || inferCashFlowCategory(acc)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                      {acc.openingBalance ?? 0} / {acc.priorPeriodBalance ?? 0}
                    </td>
                    <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                      {mappedCodes.has(acc.code) ? (
                        <span className="text-emerald-800">Mapped</span>
                      ) : (
                        <span className="text-amber-700">Unmapped</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-3">
                      <button
                        disabled={saving}
                        onClick={() => handleEditAccount(acc)}
                        className="text-xs font-medium text-emerald-900 hover:underline cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        disabled={saving}
                        onClick={() => handleToggleActive(acc)}
                        className="text-xs font-medium text-slate-600 hover:text-slate-900 underline cursor-pointer"
                      >
                        {acc.isActive ? 'Deactivate' : 'Reactivate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-500">
            CSV import columns: <span className="font-mono">code,name,classification,statementCategory,normalBalance,openingBalance,priorPeriodBalance,cashFlowCategory</span>
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs text-slate-600">Target Framework:</label>
              <select
                value={mapTargetFw}
                onChange={(e) => {
                  setMapTargetFw(e.target.value as FrameworkId);
                  setSuggestions([]);
                }}
                className="px-3 py-1.5 text-xs border border-slate-300 bg-white"
              >
                {ACCOUNTING_FRAMEWORKS.filter((f) => f.id !== org.primaryFrameworkId).map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleRunAutoSuggest}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 border border-emerald-900 bg-white hover:bg-emerald-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" /> Auto-Suggest Unmapped
              </button>
              <button
                onClick={() => setShowAddMap((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" /> New Mapping
              </button>
            </div>
          </div>

          {suggestions.length > 0 && (
            <div className="bg-white border border-emerald-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-emerald-900">
                  Proposed Cross-Framework Mappings ({suggestions.length})
                </h4>
                <div className="flex items-center gap-2">
                  <button onClick={() => setSuggestions([])} className="px-3 py-1 text-xs border border-slate-300 cursor-pointer">
                    Dismiss
                  </button>
                  <button
                    disabled={saving}
                    onClick={handleAcceptAllSuggestions}
                    className="px-3 py-1 text-xs font-semibold text-white bg-emerald-900 cursor-pointer"
                  >
                    Accept All
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <th className="py-2 px-3">Source Account</th>
                      <th className="py-2 px-3">Suggested Target</th>
                      <th className="py-2 px-3">Quality</th>
                      <th className="py-2 px-3">Standard Note</th>
                      <th className="py-2 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {suggestions.map((s) => (
                      <tr key={s.sourceAccountCode}>
                        <td className="py-2 px-3">
                          <span className="font-mono">{s.sourceAccountCode}</span> · {s.sourceAccountName}
                        </td>
                        <td className="py-2 px-3">
                          {s.targetCategory} <span className="font-mono text-slate-400">({s.targetAccountCode})</span>
                        </td>
                        <td className="py-2 px-3 capitalize">{s.mappingQuality.replace(/_/g, ' ')}</td>
                        <td className="py-2 px-3 text-slate-600">{s.treatmentNote}</td>
                        <td className="py-2 px-3 text-right">
                          <button
                            disabled={saving}
                            onClick={() => handleAcceptSuggestion(s)}
                            className="text-emerald-900 font-semibold underline cursor-pointer"
                          >
                            Accept
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {showAddMap && (
            <form onSubmit={handleSaveMapping} className="bg-white border border-slate-200 p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Source Account *</label>
                <select
                  required
                  value={mapSourceCode}
                  onChange={(e) => setMapSourceCode(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 bg-white"
                >
                  <option value="">Select account…</option>
                  {activeCurrentAccounts.map((a) => (
                    <option key={a.id} value={a.code}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Target Framework</label>
                <select
                  value={mapTargetFw}
                  onChange={(e) => setMapTargetFw(e.target.value as FrameworkId)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 bg-white"
                >
                  {ACCOUNTING_FRAMEWORKS.filter((f) => f.id !== org.primaryFrameworkId).map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Target Account Code</label>
                <input
                  value={mapTargetCode}
                  onChange={(e) => setMapTargetCode(e.target.value)}
                  placeholder="e.g., 1600"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Target Reporting Category *</label>
                <input
                  required
                  value={mapTargetCategory}
                  onChange={(e) => setMapTargetCategory(e.target.value)}
                  placeholder="e.g., Trade Receivables (IFRS 9)"
                  className="w-full px-3 py-2 text-sm border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Equivalence Quality</label>
                <select
                  value={mapQuality}
                  onChange={(e) => setMapQuality(e.target.value as MappingQuality)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 bg-white"
                >
                  <option value="exact">Exact equivalent</option>
                  <option value="partial">Partial equivalent</option>
                  <option value="reclassification">Reclassification required</option>
                  <option value="recognition_difference">Recognition / measurement difference</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Standard Ref</label>
                <input
                  value={mapStdRef}
                  onChange={(e) => setMapStdRef(e.target.value)}
                  placeholder="e.g., IFRS 16"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Accounting Treatment Difference Note</label>
                <input
                  value={mapNote}
                  onChange={(e) => setMapNote(e.target.value)}
                  placeholder="Explain any recognition, measurement, or disclosure adjustments required."
                  className="w-full px-3 py-2 text-sm border border-slate-300"
                />
              </div>
              <div className="md:col-span-3 flex justify-end gap-2">
                <button type="button" onClick={() => setShowAddMap(false)} className="px-3 py-1.5 text-xs font-medium border border-slate-300 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-1.5 text-xs font-semibold text-white bg-emerald-900 cursor-pointer">
                  Save Mapping
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Source Account</th>
                  <th className="py-2.5 px-4">Target Framework</th>
                  <th className="py-2.5 px-4">Target Category</th>
                  <th className="py-2.5 px-4">Quality</th>
                  <th className="py-2.5 px-4">Treatment Note</th>
                  <th className="py-2.5 px-4 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {mappings.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                      No account mappings configured yet. Click “Auto-Suggest Unmapped” or “New Mapping” to begin.
                    </td>
                  </tr>
                ) : (
                  mappings.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-mono text-xs text-slate-900">{m.sourceAccountCode}</div>
                        <div className="text-xs text-slate-500">{m.sourceAccountName}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {getFrameworkDisplayName(m.targetFrameworkId)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-xs font-medium text-slate-900">{m.targetCategory}</div>
                        {m.targetAccountCode && (
                          <div className="font-mono text-xs text-slate-500">Code {m.targetAccountCode}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <span
                          className={
                            m.mappingQuality === 'exact'
                              ? 'text-emerald-800'
                              : m.mappingQuality === 'recognition_difference'
                              ? 'text-red-700'
                              : 'text-amber-700'
                          }
                        >
                          {m.mappingQuality.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-sm">
                        {m.treatmentNote}
                        {m.standardRef && <span className="ml-1 font-mono text-slate-400">({m.standardRef})</span>}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() => handleDeleteMapping(m.id)}
                          aria-label="Delete mapping"
                          className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
