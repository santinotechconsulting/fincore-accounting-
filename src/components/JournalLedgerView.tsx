import { useRef, useState } from 'react';
import { Calculator, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import {
  ChartOfAccount,
  DimensionTag,
  FiscalPeriod,
  JournalEntry,
  JournalLine,
  Organization,
} from '../types/accounting';
import { formatMoney, FRAMEWORK_MAP } from '../data/frameworksCatalog';
import {
  bulkSaveJournalEntries,
  deleteDraftJournalEntry,
  reverseJournalEntry,
  saveJournalEntry,
  updateDraftJournalEntry,
  updateJournalStatus,
} from '../lib/firestoreService';
import {
  calculateDepreciationSchedule,
  calculateIfrs16LeaseSchedule,
  parseCsvLine,
} from '../lib/accountingEngine';

interface Props {
  org: Organization;
  accounts: ChartOfAccount[];
  journals: JournalEntry[];
  fiscalPeriods?: FiscalPeriod[];
  dimensions?: DimensionTag[];
  journalsTruncated?: boolean;
  onLoadMoreJournals?: () => Promise<void>;
  userName: string;
  onRefresh: () => Promise<void>;
}

export function JournalLedgerView({
  org,
  accounts,
  journals,
  fiscalPeriods = [],
  dimensions = [],
  journalsTruncated = false,
  onLoadMoreJournals,
  userName,
  onRefresh,
}: Props) {
  const fw = FRAMEWORK_MAP[org.primaryFrameworkId];
  const currency = org.functionalCurrency;
  const activeAccounts = accounts.filter(
    (a) => a.isActive && a.frameworkId === org.primaryFrameworkId
  );

  const [tab, setTab] = useState<'journals' | 'ledger' | 'calculators'>('journals');
  const [selectedAccountCode, setSelectedAccountCode] = useState(activeAccounts[0]?.code || '');
  const [journalFilter, setJournalFilter] = useState('all');
  const [showNewForm, setShowNewForm] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);

  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [journalCode, setJournalCode] = useState(fw.journalCodes[0]?.code || 'GJ');
  const [description, setDescription] = useState('');
  const [reference, setReference] = useState('');
  const [treatmentTopic, setTreatmentTopic] = useState('Operations');
  const [attachmentName, setAttachmentName] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [submitStatus, setSubmitStatus] = useState<'draft' | 'posted'>('posted');
  const [lines, setLines] = useState<JournalLine[]>([
    { accountCode: activeAccounts[0]?.code || '', accountName: activeAccounts[0]?.name || '', debit: 0, credit: 0, memo: '' },
    { accountCode: activeAccounts[1]?.code || '', accountName: activeAccounts[1]?.name || '', debit: 0, credit: 0, memo: '' },
  ]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // CSV Journal Import state
  const csvRef = useRef<HTMLInputElement>(null);
  const [csvEntries, setCsvEntries] = useState<Omit<JournalEntry, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>[]>([]);
  const [csvErrors, setCsvErrors] = useState<string[]>([]);

  // Depreciation calculator state
  const [depCost, setDepCost] = useState(120000);
  const [depResidual, setDepResidual] = useState(10000);
  const [depLife, setDepLife] = useState(5);
  const [depMonths, setDepMonths] = useState(12);
  const [depMethod, setDepMethod] = useState<'straight_line' | 'declining_balance'>('straight_line');

  // IFRS 16 Lease calculator state
  const [leasePayment, setLeasePayment] = useState(25000);
  const [leaseYears, setLeaseYears] = useState(4);
  const [leaseRate, setLeaseRate] = useState(6);

  const periodKey = date.slice(0, 7);
  const periodRecord = fiscalPeriods.find((p) => p.period === periodKey);
  const isPeriodLocked = periodRecord?.status === 'locked';
  const isPeriodSoftClosed = periodRecord?.status === 'soft_closed';

  const totalDebit = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const totalCredit = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
  const isBalanced = totalDebit > 0 && Math.abs(totalDebit - totalCredit) < 0.01;

  const isFrs105DeferredTaxWarning =
    org.primaryFrameworkId === 'uk_gaap' &&
    org.frameworkVariant === 'FRS_105' &&
    lines.some((l) => l.accountCode === '2400' || /deferred tax/i.test(l.accountName));

  const depSchedule = calculateDepreciationSchedule({
    cost: depCost,
    residualValue: depResidual,
    usefulLifeYears: depLife,
    method: depMethod,
    periodMonths: depMonths,
  });

  const leaseSchedule = calculateIfrs16LeaseSchedule({
    annualPayment: leasePayment,
    termYears: leaseYears,
    annualDiscountRatePct: leaseRate,
  });

  const resetForm = () => {
    setEditingEntryId(null);
    setDescription('');
    setReference('');
    setTreatmentTopic('Operations');
    setAttachmentName('');
    setAttachmentUrl('');
    setSubmitStatus('posted');
    setLines([
      { accountCode: activeAccounts[0]?.code || '', accountName: activeAccounts[0]?.name || '', debit: 0, credit: 0, memo: '' },
      { accountCode: activeAccounts[1]?.code || '', accountName: activeAccounts[1]?.name || '', debit: 0, credit: 0, memo: '' },
    ]);
    setShowNewForm(false);
  };

  const updateLine = (idx: number, patch: Partial<JournalLine>) => {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const next = { ...l, ...patch };
        if (patch.accountCode) {
          const match = activeAccounts.find((a) => a.code === patch.accountCode);
          if (match) next.accountName = match.name;
        }
        return next;
      })
    );
  };

  const handleEditDraft = (entry: JournalEntry) => {
    setEditingEntryId(entry.id);
    setDate(entry.date);
    setJournalCode(entry.journalCode);
    setDescription(entry.description);
    setReference(entry.reference || '');
    setTreatmentTopic(entry.treatmentTopic || 'Operations');
    setAttachmentName(entry.attachmentName || '');
    setAttachmentUrl(entry.attachmentUrl || '');
    setSubmitStatus('draft');
    setLines(entry.lines.map((l) => ({ ...l })));
    setShowNewForm(true);
    setTab('journals');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPeriodLocked) {
      setFeedback({ type: 'err', text: `Fiscal period ${periodKey} is locked. Reopen the period or choose an open posting date.` });
      return;
    }
    if (!isBalanced) {
      setFeedback({ type: 'err', text: 'Journal entry must balance strictly (debits equal credits).' });
      return;
    }
    if (isFrs105DeferredTaxWarning) {
      setFeedback({ type: 'err', text: 'Deferred tax recognition is prohibited under the UK GAAP FRS 105 micro-entities regime.' });
      return;
    }
    if (!description.trim()) {
      setFeedback({ type: 'err', text: 'Please provide a journal narrative description.' });
      return;
    }
    const cleanLines = lines.filter((l) => (Number(l.debit) || 0) > 0 || (Number(l.credit) || 0) > 0);
    if (cleanLines.length < 2) {
      setFeedback({ type: 'err', text: 'A journal entry requires at least two lines with non-zero amounts.' });
      return;
    }
    if (cleanLines.some((l) => !l.accountCode?.trim())) {
      setFeedback({ type: 'err', text: 'Every journal line must select a valid account code.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      if (editingEntryId) {
        await updateDraftJournalEntry(org.id, editingEntryId, {
          date,
          period: periodKey,
          journalCode,
          description: description.trim(),
          reference: reference.trim(),
          treatmentTopic,
          lines: cleanLines,
          totalDebit,
          totalCredit,
          attachmentName: attachmentName.trim(),
          attachmentUrl: attachmentUrl.trim(),
        });
        if (submitStatus === 'posted') {
          await updateJournalStatus(org.id, editingEntryId, 'posted');
        }
        setFeedback({ type: 'ok', text: submitStatus === 'posted' ? 'Draft updated and posted.' : 'Draft journal updated.' });
      } else {
        const seq = String(journals.length + 1).padStart(3, '0');
        await saveJournalEntry(org.id, {
          frameworkId: org.primaryFrameworkId,
          entryNumber: `${journalCode}-${org.fiscalYear}-${seq}`,
          date,
          period: periodKey,
          journalCode,
          description: description.trim(),
          reference: reference.trim(),
          treatmentTopic,
          status: submitStatus,
          totalDebit,
          totalCredit,
          lines: cleanLines,
          preparedBy: userName,
          attachmentName: attachmentName.trim() || undefined,
          attachmentUrl: attachmentUrl.trim() || undefined,
        });
        setFeedback({
          type: 'ok',
          text: submitStatus === 'posted' ? 'Double-entry journal posted to the ledger.' : 'Journal saved as draft.',
        });
      }
      resetForm();
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save journal entry.' });
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async (entry: JournalEntry) => {
    const isSelfApproval = entry.preparedBy === userName;
    setSaving(true);
    try {
      await updateJournalStatus(org.id, entry.id, 'approved', userName);
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: isSelfApproval
          ? `Approved ${entry.entryNumber} (Maker-Checker note: self-approved by preparer — assign a second reviewer for multi-user segregation of duties).`
          : `Approved ${entry.entryNumber}.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to approve journal entry.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDraft = async (entry: JournalEntry) => {
    setSaving(true);
    try {
      await deleteDraftJournalEntry(org.id, entry.id);
      await onRefresh();
      setFeedback({ type: 'ok', text: `Deleted draft ${entry.entryNumber}.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete draft entry.' });
    } finally {
      setSaving(false);
    }
  };

  const handleReverse = async (entry: JournalEntry) => {
    setSaving(true);
    try {
      const rev = await reverseJournalEntry(org.id, entry, userName);
      await onRefresh();
      setFeedback({ type: 'ok', text: `Created reversing entry ${rev.entryNumber} for ${entry.entryNumber}.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to reverse entry.' });
    } finally {
      setSaving(false);
    }
  };

  const stageLinesIntoForm = (topic: string, desc: string, stagedLines: JournalLine[]) => {
    setEditingEntryId(null);
    setTreatmentTopic(topic);
    setDescription(desc);
    setSubmitStatus('draft');
    setLines(stagedLines);
    setShowNewForm(true);
    setTab('journals');
  };

  const handleStageDepreciation = () => {
    const depExp = activeAccounts.find((a) => /deprec|amort|dotation/i.test(a.name) && a.classification === 'expense') || activeAccounts.find((a) => a.classification === 'expense');
    const accDep = activeAccounts.find((a) => /accum|amortiss|property|plant|equipment|matériel/i.test(a.name) && a.classification === 'asset') || activeAccounts.find((a) => a.classification === 'asset');
    stageLinesIntoForm(
      'Depreciation',
      `${depMethod === 'straight_line' ? 'Straight-line' : 'Declining-balance'} depreciation (${depMonths} months)`,
      [
        { accountCode: depExp?.code || '', accountName: depExp?.name || 'Depreciation Expense', debit: depSchedule.periodCharge, credit: 0, memo: 'Period depreciation charge' },
        { accountCode: accDep?.code || '', accountName: accDep?.name || 'Accumulated Depreciation / PPE', debit: 0, credit: depSchedule.periodCharge, memo: 'Accumulated depreciation' },
      ]
    );
  };

  const handleStageLease = () => {
    const rou = activeAccounts.find((a) => /right-of-use|rou|lease asset|property|plant/i.test(a.name) && a.classification === 'asset') || activeAccounts.find((a) => a.classification === 'asset');
    const liab = activeAccounts.find((a) => /lease liab|loan|borrow|emprunt/i.test(a.name) && a.classification === 'liability') || activeAccounts.find((a) => a.classification === 'liability');
    stageLinesIntoForm(
      'Leases',
      `IFRS 16 initial ROU recognition (${leaseYears} yrs @ ${leaseRate}%)`,
      [
        { accountCode: rou?.code || '', accountName: rou?.name || 'Right-of-Use Asset', debit: leaseSchedule.presentValue, credit: 0, memo: 'PV of lease payments' },
        { accountCode: liab?.code || '', accountName: liab?.name || 'Lease Liability', debit: 0, credit: leaseSchedule.presentValue, memo: 'Initial lease obligation' },
      ]
    );
  };

  const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const rows = text.split(/\r?\n/).map((r) => r.trim()).filter(Boolean);
      if (rows.length < 3) {
        setCsvErrors(['CSV must contain a header and at least two line rows.']);
        setCsvEntries([]);
        return;
      }
      const grouped = new Map<string, { date: string; journalCode: string; description: string; lines: JournalLine[] }>();
      const errors: string[] = [];

      rows.slice(1).forEach((line, idx) => {
        const [entryNo, rowDate, jCode, desc, accCode, dr, cr, memo] = parseCsvLine(line);
        if (!entryNo || !accCode) {
          errors.push(`Row ${idx + 2}: missing entryNumber or accountCode.`);
          return;
        }
        const acc = activeAccounts.find((a) => a.code === accCode);
        if (!grouped.has(entryNo)) {
          grouped.set(entryNo, {
            date: rowDate || new Date().toISOString().slice(0, 10),
            journalCode: jCode || fw.journalCodes[0]?.code || 'GJ',
            description: desc || entryNo,
            lines: [],
          });
        }
        grouped.get(entryNo)!.lines.push({
          accountCode: accCode,
          accountName: acc?.name || `Account ${accCode}`,
          debit: Number(dr) || 0,
          credit: Number(cr) || 0,
          memo: memo || '',
        });
      });

      const valid: Omit<JournalEntry, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>[] = [];
      grouped.forEach((g, entryNo) => {
        const td = g.lines.reduce((s, l) => s + l.debit, 0);
        const tc = g.lines.reduce((s, l) => s + l.credit, 0);
        if (g.lines.length < 2 || td <= 0 || Math.abs(td - tc) >= 0.01) {
          errors.push(`Entry ${entryNo}: unbalanced or fewer than 2 lines (Dr ${td} vs Cr ${tc}).`);
          return;
        }
        valid.push({
          frameworkId: org.primaryFrameworkId,
          entryNumber: entryNo,
          date: g.date,
          period: g.date.slice(0, 7),
          journalCode: g.journalCode,
          description: g.description,
          reference: 'CSV-IMP',
          treatmentTopic: 'Operations',
          status: 'draft',
          totalDebit: td,
          totalCredit: tc,
          lines: g.lines,
          preparedBy: userName,
        });
      });

      setCsvEntries(valid);
      setCsvErrors(errors);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleConfirmCsvImport = async () => {
    if (csvEntries.length === 0) return;
    setSaving(true);
    try {
      const n = await bulkSaveJournalEntries(org.id, csvEntries);
      setCsvEntries([]);
      setCsvErrors([]);
      await onRefresh();
      setFeedback({ type: 'ok', text: `Imported ${n} balanced draft journal entries.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to import journal entries.' });
    } finally {
      setSaving(false);
    }
  };

  const filteredJournals = journals.filter(
    (j) => journalFilter === 'all' || j.journalCode === journalFilter
  );

  // Build General Ledger extract for selected account
  const glMovements: { date: string; entryNumber: string; desc: string; debit: number; credit: number; running: number }[] = [];
  let running = 0;
  const ascJournals = [...journals].sort((a, b) => a.date.localeCompare(b.date));
  for (const je of ascJournals) {
    for (const line of je.lines) {
      if (line.accountCode === selectedAccountCode) {
        running += (Number(line.debit) || 0) - (Number(line.credit) || 0);
        glMovements.push({
          date: je.date,
          entryNumber: je.entryNumber,
          desc: line.memo || je.description,
          debit: Number(line.debit) || 0,
          credit: Number(line.credit) || 0,
          running,
        });
      }
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500">
            {fw.shortName} Books · {journals.length} entries loaded · Functional currency {currency}
          </p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-900">Journals &amp; General Ledger</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70">
            {([
              ['journals', 'Journals'],
              ['ledger', 'General Ledger'],
              ['calculators', 'Calculators'],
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
          <input ref={csvRef} type="file" accept=".csv" onChange={handleCsvFile} className="hidden" />
          <button
            onClick={() => csvRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" /> CSV Import
          </button>
          <button
            onClick={() => {
              resetForm();
              setShowNewForm(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> New Entry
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

      {(csvEntries.length > 0 || csvErrors.length > 0) && (
        <div className="bg-white border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-slate-900">
              Journal CSV Import Preview ({csvEntries.length} balanced entries)
            </h4>
            <div className="flex items-center gap-2">
              <button onClick={() => { setCsvEntries([]); setCsvErrors([]); }} className="px-3 py-1 text-xs border border-slate-300 cursor-pointer">
                Dismiss
              </button>
              {csvEntries.length > 0 && (
                <button disabled={saving} onClick={handleConfirmCsvImport} className="px-3 py-1 text-xs font-semibold text-white bg-emerald-900 cursor-pointer">
                  Import Drafts
                </button>
              )}
            </div>
          </div>
          {csvErrors.length > 0 && (
            <div className="p-2 bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-0.5">
              {csvErrors.slice(0, 6).map((err, i) => <div key={i}>{err}</div>)}
            </div>
          )}
          <p className="text-[11px] text-slate-500 font-mono">
            Header format: entryNumber,date,journalCode,description,accountCode,debit,credit,memo
          </p>
        </div>
      )}

      {showNewForm && (
        <form onSubmit={handleSubmit} className="bg-white border border-slate-200 p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h3 className="text-base font-semibold text-slate-900">
              {editingEntryId ? 'Edit Draft Journal Entry' : `Record Double-Entry Journal (${fw.shortName})`}
            </h3>
            <span className="text-xs font-mono text-slate-500">
              {isBalanced ? 'Balanced' : `Difference: ${formatMoney(totalDebit - totalCredit, currency)}`}
            </span>
          </div>

          {isPeriodLocked && (
            <div className="p-3 bg-red-50 border border-red-200 text-xs text-red-800">
              Period Lock: {periodKey} is locked. Posting is blocked until reopened in Organization Settings.
            </div>
          )}
          {!isPeriodLocked && isPeriodSoftClosed && (
            <div className="p-3 bg-amber-50 border border-amber-200 text-xs text-amber-900">
              Advisory: Period {periodKey} is soft-closed. Ensure reviewer approval before finalizing statements.
            </div>
          )}
          {isFrs105DeferredTaxWarning && (
            <div className="p-3 bg-red-50 border border-red-200 text-xs text-red-800">
              Compliance block: Deferred tax account (2400) cannot be posted under FRS 105 Micro-Entities regime.
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Posting Date</label>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full px-3 py-2 text-sm font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Journal Book</label>
              <select value={journalCode} onChange={(e) => setJournalCode(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 bg-white">
                {fw.journalCodes.map((jc) => (
                  <option key={jc.code} value={jc.code}>
                    {jc.code} — {jc.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reference</label>
              <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="INV / DOC ref" className="w-full px-3 py-2 text-sm font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Treatment Topic</label>
              <select value={treatmentTopic} onChange={(e) => setTreatmentTopic(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 bg-white">
                <option>Operations</option>
                <option>Revenue</option>
                <option>Fixed Assets</option>
                <option>Depreciation</option>
                <option>Inventory</option>
                <option>Leases</option>
                <option>Provisions</option>
                <option>Impairment</option>
                <option>Taxation</option>
                <option>Closing</option>
              </select>
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">Description *</label>
              <input
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Transaction description and supporting context"
                className="w-full px-3 py-2 text-sm border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Initial Status</label>
              <select value={submitStatus} onChange={(e) => setSubmitStatus(e.target.value as 'draft' | 'posted')} className="w-full px-3 py-2 text-sm border border-slate-300 bg-white">
                <option value="posted">Posted</option>
                <option value="draft">Draft</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Supporting Attachment Label (Optional)</label>
              <input
                value={attachmentName}
                onChange={(e) => setAttachmentName(e.target.value)}
                placeholder="e.g., Invoice-PDF / Board-Resolution.pdf"
                className="w-full px-3 py-2 text-sm border border-slate-300"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Attachment Document URL (Optional)</label>
              <input
                type="url"
                value={attachmentUrl}
                onChange={(e) => setAttachmentUrl(e.target.value)}
                placeholder="https://drive.google.com/..."
                className="w-full px-3 py-2 text-sm border border-slate-300"
              />
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2 px-3">Account</th>
                  <th className="py-2 px-3">Line Memo</th>
                  {dimensions.length > 0 && <th className="py-2 px-3 w-36">Dimension</th>}
                  <th className="py-2 px-3 text-right w-36">Debit</th>
                  <th className="py-2 px-3 text-right w-36">Credit</th>
                  <th className="py-2 px-2 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {lines.map((line, idx) => (
                  <tr key={idx}>
                    <td className="p-2">
                      <select
                        value={line.accountCode}
                        onChange={(e) => updateLine(idx, { accountCode: e.target.value })}
                        className="w-full px-2 py-1.5 text-xs border border-slate-300 bg-white font-mono"
                      >
                        <option value="">Select account…</option>
                        {activeAccounts.map((a) => (
                          <option key={a.id} value={a.code}>
                            {a.code} — {a.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2">
                      <input
                        value={line.memo || ''}
                        onChange={(e) => updateLine(idx, { memo: e.target.value })}
                        placeholder="Line detail"
                        className="w-full px-2 py-1.5 text-xs border border-slate-300"
                      />
                    </td>
                    {dimensions.length > 0 && (
                      <td className="p-2">
                        <select
                          value={line.dimensionTag || ''}
                          onChange={(e) => updateLine(idx, { dimensionTag: e.target.value || undefined })}
                          className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 bg-white"
                        >
                          <option value="">—</option>
                          {dimensions.map((d) => (
                            <option key={d.id} value={d.code}>{d.code}</option>
                          ))}
                        </select>
                      </td>
                    )}
                    <td className="p-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.debit || ''}
                        onChange={(e) => updateLine(idx, { debit: Number(e.target.value) || 0, credit: 0 })}
                        className="w-full px-2 py-1.5 text-xs font-mono text-right tabular-nums border border-slate-300"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.credit || ''}
                        onChange={(e) => updateLine(idx, { credit: Number(e.target.value) || 0, debit: 0 })}
                        className="w-full px-2 py-1.5 text-xs font-mono text-right tabular-nums border border-slate-300"
                      />
                    </td>
                    <td className="p-2 text-center">
                      {lines.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200 text-xs font-semibold">
                  <td className="py-2 px-3" colSpan={dimensions.length > 0 ? 3 : 2}>
                    <button
                      type="button"
                      onClick={() =>
                        setLines((prev) => [
                          ...prev,
                          { accountCode: activeAccounts[0]?.code || '', accountName: activeAccounts[0]?.name || '', debit: 0, credit: 0, memo: '' },
                        ])
                      }
                      className="text-emerald-900 hover:underline cursor-pointer"
                    >
                      + Add line
                    </button>
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">{formatMoney(totalDebit, currency)}</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">{formatMoney(totalCredit, currency)}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={resetForm} className="px-4 py-2 text-xs font-medium border border-slate-300 cursor-pointer">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !isBalanced || isFrs105DeferredTaxWarning || isPeriodLocked}
              className="px-5 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Saving…' : submitStatus === 'draft' ? 'Save Draft' : 'Post Journal Entry'}
            </button>
          </div>
        </form>
      )}

      {tab === 'journals' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 w-fit">
            <button
              onClick={() => setJournalFilter('all')}
              className={`px-3 py-1 text-xs font-medium cursor-pointer ${
                journalFilter === 'all' ? 'bg-white text-slate-900' : 'text-slate-600'
              }`}
            >
              All Books
            </button>
            {fw.journalCodes.map((jc) => (
              <button
                key={jc.code}
                onClick={() => setJournalFilter(jc.code)}
                className={`px-3 py-1 text-xs font-medium cursor-pointer ${
                  journalFilter === jc.code ? 'bg-white text-slate-900' : 'text-slate-600'
                }`}
              >
                {jc.code}
              </button>
            ))}
          </div>

          <div className="bg-white border border-slate-200 divide-y divide-slate-200">
            {filteredJournals.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No journal entries found for this book. Click “New Entry” to record your first double-entry transaction.
              </div>
            ) : (
              filteredJournals.map((je) => (
                <div key={je.id} className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="text-xs font-mono text-slate-500">
                        {je.entryNumber} · {je.date} · Book {je.journalCode}
                        {je.reference ? ` · Ref ${je.reference}` : ''}
                        {je.isClosingEntry ? ' · Closing Entry' : ''}
                        {je.reversalOfEntryId ? ' · Reversal Entry' : ''}
                        {je.reversedByEntryId ? ' · Reversed' : ''}
                        {je.isSample ? ' · Illustrative opening entry' : ''}
                      </div>
                      <h4 className="mt-1 text-sm font-semibold text-slate-900">{je.description}</h4>
                      {(je.attachmentName || je.attachmentUrl) && (
                        <div className="mt-1 text-[11px] font-mono text-slate-500">
                          Attachment:{' '}
                          {je.attachmentUrl ? (
                            <a href={je.attachmentUrl} target="_blank" rel="noreferrer" className="text-emerald-900 underline">
                              {je.attachmentName || 'View document'}
                            </a>
                          ) : (
                            je.attachmentName
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-xs">
                      <span className="font-mono tabular-nums font-medium text-slate-900">
                        {formatMoney(je.totalDebit, currency)}
                      </span>
                      <span className={je.status === 'approved' ? 'text-emerald-800 font-medium' : 'text-slate-600'}>
                        {je.status === 'approved' ? 'Approved' : je.status === 'posted' ? 'Posted' : 'Draft'}
                      </span>
                      {je.status === 'draft' && (
                        <>
                          <button onClick={() => handleEditDraft(je)} className="text-slate-700 font-medium underline cursor-pointer">
                            Edit
                          </button>
                          <button onClick={() => handleDeleteDraft(je)} className="text-red-700 font-medium underline cursor-pointer">
                            Delete
                          </button>
                        </>
                      )}
                      {je.status !== 'approved' && (
                        <button
                          onClick={() => handleApprove(je)}
                          className="text-emerald-900 font-medium underline cursor-pointer"
                        >
                          Approve
                        </button>
                      )}
                      {je.status !== 'draft' && !je.reversedByEntryId && !je.reversalOfEntryId && (
                        <button
                          disabled={saving}
                          onClick={() => handleReverse(je)}
                          className="inline-flex items-center gap-1 text-amber-800 font-medium underline cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> Reverse
                        </button>
                      )}
                    </div>
                  </div>
                  <table className="w-full text-xs mt-3 border-t border-slate-100">
                    <tbody>
                      {je.lines.map((l, i) => (
                        <tr key={i} className="border-b border-slate-100 last:border-b-0">
                          <td className="py-1.5 font-mono text-slate-600 w-20">{l.accountCode}</td>
                          <td className="py-1.5 text-slate-700">{l.accountName}</td>
                          <td className="py-1.5 text-right font-mono tabular-nums text-slate-800 w-32">
                            {l.debit > 0 ? formatMoney(l.debit, currency) : '—'}
                          </td>
                          <td className="py-1.5 text-right font-mono tabular-nums text-slate-800 w-32">
                            {l.credit > 0 ? formatMoney(l.credit, currency) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))
            )}
          </div>

          {journalsTruncated && onLoadMoreJournals && (
            <div className="flex items-center justify-between p-4 bg-white border border-slate-200 text-xs">
              <span className="text-slate-600">Showing the first {journals.length} journal entries. Load older entries to include them in statements.</span>
              <button
                onClick={onLoadMoreJournals}
                className="px-4 py-1.5 font-semibold text-white bg-emerald-900 cursor-pointer"
              >
                Load Older Entries
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'ledger' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 p-4 flex flex-wrap items-center gap-3">
            <label className="text-xs font-medium text-slate-700">Account Extract:</label>
            <select
              value={selectedAccountCode}
              onChange={(e) => setSelectedAccountCode(e.target.value)}
              className="px-3 py-1.5 text-xs font-mono border border-slate-300 bg-white min-w-72"
            >
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.code}>
                  {a.code} — {a.name}
                </option>
              ))}
            </select>
          </div>
          <div className="bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Entry</th>
                  <th className="py-2.5 px-4">Description</th>
                  <th className="py-2.5 px-4 text-right">Debit</th>
                  <th className="py-2.5 px-4 text-right">Credit</th>
                  <th className="py-2.5 px-4 text-right">Running Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {glMovements.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No movements posted to account {selectedAccountCode} yet.
                    </td>
                  </tr>
                ) : (
                  glMovements.map((m, i) => (
                    <tr key={i} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-slate-600">{m.date}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-800">{m.entryNumber}</td>
                      <td className="py-2.5 px-4 text-slate-700">{m.desc}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{m.debit > 0 ? formatMoney(m.debit, currency) : '—'}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{m.credit > 0 ? formatMoney(m.credit, currency) : '—'}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium">{formatMoney(m.running, currency)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'calculators' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Depreciation Schedule */}
          <div className="bg-white border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Calculator className="w-4 h-4 text-emerald-900" />
                <h3 className="text-sm font-semibold text-slate-900">Fixed Asset Depreciation Schedule</h3>
              </div>
              <button
                onClick={handleStageDepreciation}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 cursor-pointer"
              >
                Stage Draft Entry
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-600 mb-1">Asset Cost ({currency})</label>
                <input type="number" value={depCost} onChange={(e) => setDepCost(Number(e.target.value) || 0)} className="w-full px-3 py-1.5 font-mono border border-slate-300" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Residual Value</label>
                <input type="number" value={depResidual} onChange={(e) => setDepResidual(Number(e.target.value) || 0)} className="w-full px-3 py-1.5 font-mono border border-slate-300" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Useful Life (Years)</label>
                <input type="number" min={1} max={50} value={depLife} onChange={(e) => setDepLife(Number(e.target.value) || 1)} className="w-full px-3 py-1.5 font-mono border border-slate-300" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Period Months</label>
                <input type="number" min={1} max={12} value={depMonths} onChange={(e) => setDepMonths(Number(e.target.value) || 12)} className="w-full px-3 py-1.5 font-mono border border-slate-300" />
              </div>
              <div className="col-span-2">
                <label className="block text-slate-600 mb-1">Method</label>
                <select value={depMethod} onChange={(e) => setDepMethod(e.target.value as 'straight_line' | 'declining_balance')} className="w-full px-3 py-1.5 border border-slate-300 bg-white">
                  <option value="straight_line">Straight-Line</option>
                  <option value="declining_balance">Double Declining Balance</option>
                </select>
              </div>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 flex justify-between text-xs">
              <span>Period Depreciation Charge:</span>
              <span className="font-mono font-semibold tabular-nums">{formatMoney(depSchedule.periodCharge, currency)}</span>
            </div>
            <div className="max-h-48 overflow-y-auto border border-slate-200">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <th className="py-1.5 px-3">Year</th>
                    <th className="py-1.5 px-3 text-right">Annual Charge</th>
                    <th className="py-1.5 px-3 text-right">Closing NBV</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {depSchedule.schedule.map((row) => (
                    <tr key={row.year}>
                      <td className="py-1.5 px-3">Y{row.year}</td>
                      <td className="py-1.5 px-3 text-right">{formatMoney(row.charge, currency)}</td>
                      <td className="py-1.5 px-3 text-right">{formatMoney(row.closingNbv, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* IFRS 16 Lease Calculator */}
          <div className="bg-white border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Calculator className="w-4 h-4 text-emerald-900" />
                <h3 className="text-sm font-semibold text-slate-900">IFRS 16 / FRS 102 Lease Schedule</h3>
              </div>
              <button
                onClick={handleStageLease}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 cursor-pointer"
              >
                Stage Draft Entry
              </button>
            </div>
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-slate-600 mb-1">Annual Payment</label>
                <input type="number" value={leasePayment} onChange={(e) => setLeasePayment(Number(e.target.value) || 0)} className="w-full px-3 py-1.5 font-mono border border-slate-300" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Term (Years)</label>
                <input type="number" min={1} max={30} value={leaseYears} onChange={(e) => setLeaseYears(Number(e.target.value) || 1)} className="w-full px-3 py-1.5 font-mono border border-slate-300" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Discount Rate %</label>
                <input type="number" step="0.1" value={leaseRate} onChange={(e) => setLeaseRate(Number(e.target.value) || 0)} className="w-full px-3 py-1.5 font-mono border border-slate-300" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 border border-slate-200 text-xs">
              <div>
                <div className="text-slate-500">Initial PV (ROU / Liability)</div>
                <div className="font-mono font-semibold tabular-nums mt-0.5">{formatMoney(leaseSchedule.presentValue, currency)}</div>
              </div>
              <div>
                <div className="text-slate-500">Annual ROU Amortization</div>
                <div className="font-mono font-semibold tabular-nums mt-0.5">{formatMoney(leaseSchedule.periodAmortization, currency)}</div>
              </div>
            </div>
            <div className="max-h-48 overflow-y-auto border border-slate-200">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <th className="py-1.5 px-3">Yr</th>
                    <th className="py-1.5 px-3 text-right">Interest</th>
                    <th className="py-1.5 px-3 text-right">Closing Liab</th>
                    <th className="py-1.5 px-3 text-right">ROU NBV</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {leaseSchedule.schedule.map((row) => (
                    <tr key={row.year}>
                      <td className="py-1.5 px-3">Y{row.year}</td>
                      <td className="py-1.5 px-3 text-right">{formatMoney(row.interest, currency)}</td>
                      <td className="py-1.5 px-3 text-right">{formatMoney(row.closingLiab, currency)}</td>
                      <td className="py-1.5 px-3 text-right">{formatMoney(row.rouNbv, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
