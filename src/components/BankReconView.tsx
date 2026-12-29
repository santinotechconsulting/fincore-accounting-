import { useRef, useState } from 'react';
import { Check, Plus, Trash2, Upload } from 'lucide-react';
import {
  BankMatchRule,
  BankStatementLine,
  ChartOfAccount,
  JournalEntry,
  Organization,
} from '../types/accounting';
import { formatMoney } from '../data/frameworksCatalog';
import {
  matchBankLineToJournal,
  matchBankLineToRule,
  parseBankStatementFile,
} from '../lib/erpEngine';
import {
  bulkSaveBankLines,
  deleteBankRule,
  saveBankRule,
  updateBankLine,
} from '../lib/erpService';
import { saveJournalEntry } from '../lib/firestoreService';

interface Props {
  org: Organization;
  accounts: ChartOfAccount[];
  journals: JournalEntry[];
  bankLines: BankStatementLine[];
  bankRules: BankMatchRule[];
  userName: string;
  onRefresh: () => Promise<void>;
}

export function BankReconView({
  org,
  accounts,
  journals,
  bankLines,
  bankRules,
  userName,
  onRefresh,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const activeAccounts = accounts.filter((a) => a.frameworkId === org.primaryFrameworkId && a.isActive);
  const cashAccounts = activeAccounts.filter((a) => /cash|bank|banque|caisse/i.test(a.name) && a.classification === 'asset');
  const [selectedBankCode, setSelectedBankCode] = useState(cashAccounts[0]?.code || activeAccounts[0]?.code || '');
  const [tab, setTab] = useState<'feed' | 'rules'>('feed');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Rule form
  const [ruleName, setRuleName] = useState('');
  const [ruleKeyword, setRuleKeyword] = useState('');
  const [ruleDir, setRuleDir] = useState<'any' | 'inflow' | 'outflow'>('any');
  const [ruleAcc, setRuleAcc] = useState('');

  const currency = org.functionalCurrency;
  const scopedLines = bankLines.filter((l) => !selectedBankCode || l.bankAccountCode === selectedBankCode);
  const matchedCount = scopedLines.filter((l) => l.status === 'matched').length;
  const unmatchedLines = scopedLines.filter((l) => l.status === 'unmatched');
  const statementTotal = scopedLines.filter((l) => l.status !== 'excluded').reduce((s, l) => s + l.amount, 0);

  const ledgerCashDelta = journals
    .filter((j) => j.status !== 'draft')
    .reduce((sum, j) => {
      const bankSum = j.lines
        .filter((ln) => ln.accountCode === selectedBankCode)
        .reduce((ls, l) => ls + (Number(l.debit) || 0) - (Number(l.credit) || 0), 0);
      return sum + bankSum;
    }, 0);
  const variance = statementTotal - ledgerCashDelta;

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      setSaving(true);
      setFeedback(null);
      try {
        const parsed = parseBankStatementFile(String(reader.result || ''));
        if (parsed.length === 0) {
          setFeedback({ type: 'err', text: 'No valid bank statement lines found (supports CSV, OFX, MT940).' });
          return;
        }
        const enriched = parsed.map((row) => {
          const rule = matchBankLineToRule(row, bankRules);
          return {
            bankAccountCode: selectedBankCode,
            date: row.date,
            description: row.description,
            reference: row.reference,
            amount: row.amount,
            status: 'unmatched' as const,
            suggestedAccountCode: rule?.targetAccountCode,
            ruleId: rule?.id,
          };
        });
        const count = await bulkSaveBankLines(org.id, enriched);
        await onRefresh();
        setFeedback({ type: 'ok', text: `Imported ${count} bank statement lines.` });
      } catch (err) {
        setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to import bank statement.' });
      } finally {
        setSaving(false);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleAutoMatch = async (line: BankStatementLine) => {
    const hit = matchBankLineToJournal(line, journals, selectedBankCode);
    setSaving(true);
    setFeedback(null);
    try {
      if (hit) {
        await updateBankLine(org.id, line.id, { status: 'matched', matchedJournalId: hit.id });
        await onRefresh();
        setFeedback({ type: 'ok', text: `Matched statement line to journal ${hit.entryNumber}.` });
        return;
      }
      const rule = matchBankLineToRule(line, bankRules);
      const targetCode = rule?.targetAccountCode || line.suggestedAccountCode;
      if (!targetCode) {
        setFeedback({ type: 'err', text: 'No matching journal or rule found. Add a keyword rule first.' });
        return;
      }
      const targetAcc = activeAccounts.find((a) => a.code === targetCode);
      const absAmt = Math.abs(line.amount);
      const je = await saveJournalEntry(org.id, {
        frameworkId: org.primaryFrameworkId,
        entryNumber: `BNK-${line.date.replace(/-/g, '').slice(2)}-${Math.floor(Math.random() * 90 + 10)}`,
        date: line.date,
        period: line.date.slice(0, 7),
        journalCode: org.primaryFrameworkId === 'ohada_syscohada' ? 'BQ' : 'CB',
        description: line.description,
        reference: line.reference || 'BANK-RULE',
        treatmentTopic: 'Banking',
        status: 'posted',
        totalDebit: absAmt,
        totalCredit: absAmt,
        lines:
          line.amount >= 0
            ? [
                { accountCode: selectedBankCode, accountName: cashAccounts.find((a) => a.code === selectedBankCode)?.name || 'Bank', debit: absAmt, credit: 0 },
                { accountCode: targetCode, accountName: targetAcc?.name || targetCode, debit: 0, credit: absAmt },
              ]
            : [
                { accountCode: targetCode, accountName: targetAcc?.name || targetCode, debit: absAmt, credit: 0 },
                { accountCode: selectedBankCode, accountName: cashAccounts.find((a) => a.code === selectedBankCode)?.name || 'Bank', debit: 0, credit: absAmt },
              ],
        preparedBy: userName,
      });
      await updateBankLine(org.id, line.id, { status: 'matched', matchedJournalId: je.id });
      await onRefresh();
      setFeedback({ type: 'ok', text: `Created and matched journal ${je.entryNumber} using bank rule.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to reconcile line.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim() || !ruleKeyword.trim() || !ruleAcc) return;
    setSaving(true);
    try {
      await saveBankRule(org.id, {
        name: ruleName,
        keyword: ruleKeyword,
        direction: ruleDir,
        targetAccountCode: ruleAcc,
        targetAccountName: activeAccounts.find((a) => a.code === ruleAcc)?.name,
        isActive: true,
      });
      setRuleName('');
      setRuleKeyword('');
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Bank auto-match rule saved.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save rule.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500">Supports CSV, OFX &amp; MT940 Statements · Automated Rule Matching</p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-900">Bank Reconciliation</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={selectedBankCode} onChange={(e) => setSelectedBankCode(e.target.value)} className="px-3 py-2 text-xs border border-slate-300 bg-white">
            {(cashAccounts.length > 0 ? cashAccounts : activeAccounts).map((a) => (
              <option key={a.id} value={a.code}>{a.code} · {a.name}</option>
            ))}
          </select>
          <div className="flex items-center gap-1 p-1 bg-slate-200/70">
            <button onClick={() => setTab('feed')} className={`px-3 py-1.5 text-xs font-medium cursor-pointer ${tab === 'feed' ? 'bg-white text-slate-900' : 'text-slate-600'}`}>Statement Feed</button>
            <button onClick={() => setTab('rules')} className={`px-3 py-1.5 text-xs font-medium cursor-pointer ${tab === 'rules' ? 'bg-white text-slate-900' : 'text-slate-600'}`}>Match Rules ({bankRules.length})</button>
          </div>
          <input ref={fileRef} type="file" accept=".csv,.ofx,.mt940,.sta,.txt" onChange={handleImportFile} className="hidden" />
          <button onClick={() => fileRef.current?.click()} disabled={saving} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-900 cursor-pointer whitespace-nowrap">
            <Upload className="w-3.5 h-3.5" /> Import Statement
          </button>
        </div>
      </div>

      {/* Recon Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Statement Net Movement</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums">{formatMoney(statementTotal, currency)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">GL Bank Movement</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums">{formatMoney(ledgerCashDelta, currency)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Reconciliation Variance</div>
          <div className={`mt-1 text-xl font-semibold font-mono tabular-nums ${Math.abs(variance) < 0.01 ? 'text-emerald-900' : 'text-amber-800'}`}>
            {formatMoney(variance, currency)}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Matched / Unmatched</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums">{matchedCount} / {unmatchedLines.length}</div>
        </div>
      </div>

      {feedback && (
        <div className={`p-3 border text-xs break-words ${feedback.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-red-50 border-red-200 text-red-800'}`}>
          {feedback.text}
        </div>
      )}

      {tab === 'feed' ? (
        <div className="bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-4">Description</th>
                <th className="py-2.5 px-4 text-right">Amount</th>
                <th className="py-2.5 px-4">Status / Match</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {scopedLines.length === 0 ? (
                <tr><td colSpan={5} className="py-8 text-center text-slate-500">Import a CSV, OFX, or MT940 bank statement to begin reconciling.</td></tr>
              ) : scopedLines.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 px-4 font-mono">{l.date}</td>
                  <td className="py-2.5 px-4">{l.description}</td>
                  <td className={`py-2.5 px-4 text-right font-mono tabular-nums ${l.amount >= 0 ? 'text-emerald-900' : 'text-slate-900'}`}>
                    {formatMoney(l.amount, currency)}
                  </td>
                  <td className="py-2.5 px-4 font-mono">
                    {l.status === 'matched' ? (
                      <span className="text-emerald-900"><Check className="w-3 h-3 inline mr-1" />matched</span>
                    ) : l.status === 'excluded' ? (
                      <span className="text-slate-400">excluded</span>
                    ) : (
                      <span className="text-amber-800">unmatched{l.suggestedAccountCode ? ` → ${l.suggestedAccountCode}` : ''}</span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                    {l.status === 'unmatched' && (
                      <>
                        <button onClick={() => handleAutoMatch(l)} disabled={saving} className="text-emerald-900 font-semibold hover:underline cursor-pointer">
                          Match / Post
                        </button>
                        <button
                          onClick={async () => {
                            try {
                              await updateBankLine(org.id, l.id, { status: 'excluded' });
                              await onRefresh();
                            } catch (err) {
                              setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to exclude line.' });
                            }
                          }}
                          className="text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          Exclude
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-4">
          <form onSubmit={handleSaveRule} className="bg-white border border-slate-200 p-5 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Rule Name *</label>
              <input required value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder="Bank Fees" className="w-full px-3 py-2 text-xs border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Description Contains *</label>
              <input required value={ruleKeyword} onChange={(e) => setRuleKeyword(e.target.value)} placeholder="BEAC / fee / charge" className="w-full px-3 py-2 text-xs border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Direction</label>
              <select value={ruleDir} onChange={(e) => setRuleDir(e.target.value as 'any' | 'inflow' | 'outflow')} className="w-full px-3 py-2 text-xs border border-slate-300 bg-white">
                <option value="any">Any</option>
                <option value="outflow">Outflow only</option>
                <option value="inflow">Inflow only</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Target GL Account *</label>
              <select required value={ruleAcc} onChange={(e) => setRuleAcc(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 bg-white">
                <option value="">Select…</option>
                {activeAccounts.map((a) => <option key={a.id} value={a.code}>{a.code} · {a.name}</option>)}
              </select>
            </div>
            <button type="submit" disabled={saving} className="inline-flex items-center justify-center gap-1 px-4 py-2 text-xs font-semibold text-white bg-emerald-900 cursor-pointer">
              <Plus className="w-3.5 h-3.5" /> Add Rule
            </button>
          </form>

          <div className="bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 px-4">Rule</th>
                  <th className="py-2.5 px-4">Keyword</th>
                  <th className="py-2.5 px-4">Direction</th>
                  <th className="py-2.5 px-4">Target Account</th>
                  <th className="py-2.5 px-4 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bankRules.length === 0 ? (
                  <tr><td colSpan={5} className="py-6 text-center text-slate-500">No bank match rules configured.</td></tr>
                ) : bankRules.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-4 font-medium">{r.name}</td>
                    <td className="py-2.5 px-4 font-mono">{r.keyword}</td>
                    <td className="py-2.5 px-4 font-mono">{r.direction}</td>
                    <td className="py-2.5 px-4 font-mono">{r.targetAccountCode} · {r.targetAccountName}</td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        onClick={async () => {
                          try {
                            await deleteBankRule(org.id, r.id);
                            await onRefresh();
                          } catch (err) {
                            setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to remove rule.' });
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
        </div>
      )}
    </div>
  );
}
