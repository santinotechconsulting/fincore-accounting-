import { useMemo, useState } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import {
  ChartOfAccount,
  CommercialDocLine,
  CommercialDocument,
  Contact,
  DimensionTag,
  Organization,
} from '../types/accounting';
import { formatMoney } from '../data/frameworksCatalog';
import { buildEInvoiceUblJson, computeAgingSummary } from '../lib/erpEngine';
import {
  deleteContact,
  deleteDraftCommercialDocument,
  saveCommercialDocument,
  saveContact,
  updateCommercialDocument,
} from '../lib/erpService';
import { saveJournalEntry } from '../lib/firestoreService';

interface Props {
  org: Organization;
  accounts: ChartOfAccount[];
  contacts: Contact[];
  documents: CommercialDocument[];
  dimensions: DimensionTag[];
  userName: string;
  onRefresh: () => Promise<void>;
}

type Tab = 'invoices' | 'bills' | 'contacts' | 'aging';

function downloadJson(filename: string, content: string) {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function SubLedgerView({
  org,
  accounts,
  contacts,
  documents,
  dimensions,
  userName,
  onRefresh,
}: Props) {
  const [tab, setTab] = useState<Tab>('invoices');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const currency = org.functionalCurrency;
  const activeAccounts = accounts.filter((a) => a.frameworkId === org.primaryFrameworkId && a.isActive);
  const cashAcc = activeAccounts.find((a) => /cash|bank|banque|caisse/i.test(a.name) && a.classification === 'asset') || activeAccounts.find((a) => a.classification === 'asset');
  const arAcc = activeAccounts.find((a) => /receiv|client|411/i.test(`${a.code} ${a.name}`) && a.classification === 'asset') || activeAccounts.find((a) => a.classification === 'asset');
  const apAcc = activeAccounts.find((a) => /payab|fournisseur|401/i.test(`${a.code} ${a.name}`) && a.classification === 'liability') || activeAccounts.find((a) => a.classification === 'liability');
  const taxOutAcc = activeAccounts.find((a) => /443|output vat|vat payable|tva fact/i.test(`${a.code} ${a.name}`)) || apAcc;
  const taxInAcc = activeAccounts.find((a) => /445|input vat|vat rec|tva récup/i.test(`${a.code} ${a.name}`)) || arAcc;
  const revAcc = activeAccounts.find((a) => a.classification === 'revenue');
  const expAcc = activeAccounts.find((a) => a.classification === 'expense');

  // Contact form
  const [showContactForm, setShowContactForm] = useState(false);
  const [cType, setCType] = useState<'customer' | 'vendor' | 'both'>('customer');
  const [cName, setCName] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cTaxId, setCTaxId] = useState('');
  const [cTerms, setCTerms] = useState('30');

  // Document form
  const [showDocForm, setShowDocForm] = useState(false);
  const [docType, setDocType] = useState<'invoice' | 'bill'>('invoice');
  const [docContactId, setDocContactId] = useState('');
  const [docIssueDate, setDocIssueDate] = useState(`${org.fiscalYear}-03-31`);
  const [docDueDate, setDocDueDate] = useState(`${org.fiscalYear}-04-30`);
  const [docLineDesc, setDocLineDesc] = useState('');
  const [docLineAcc, setDocLineAcc] = useState('');
  const [docLineQty, setDocLineQty] = useState('1');
  const [docLinePrice, setDocLinePrice] = useState('');
  const [docTaxRate, setDocTaxRate] = useState(org.primaryFrameworkId === 'ohada_syscohada' ? '19.25' : org.primaryFrameworkId === 'uk_gaap' ? '20' : '0');
  const [docDim, setDocDim] = useState('');
  const [docAttachName, setDocAttachName] = useState('');
  const [docAttachUrl, setDocAttachUrl] = useState('');

  // Payment modal inline
  const [payingDoc, setPayingDoc] = useState<CommercialDocument | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(`${org.fiscalYear}-04-01`);

  const todayStr = new Date().toISOString().slice(0, 10);
  const arAging = useMemo(() => computeAgingSummary(documents, 'invoice', todayStr), [documents, todayStr]);
  const apAging = useMemo(() => computeAgingSummary(documents, 'bill', todayStr), [documents, todayStr]);

  const filteredDocs = documents.filter((d) => d.docType === (tab === 'bills' ? 'bill' : 'invoice'));

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cName.trim()) return;
    setSaving(true);
    setFeedback(null);
    try {
      await saveContact(org.id, {
        type: cType,
        name: cName,
        email: cEmail,
        taxId: cTaxId,
        country: org.country,
        paymentTermsDays: Number(cTerms) || 30,
        currency,
        isActive: true,
      });
      setCName('');
      setCEmail('');
      setCTaxId('');
      setShowContactForm(false);
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Contact saved.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save contact.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    const contact = contacts.find((c) => c.id === docContactId);
    const qty = Number(docLineQty) || 1;
    const price = Number(docLinePrice) || 0;
    const rate = Number(docTaxRate) || 0;
    if (!contact || !docLineDesc.trim() || price <= 0) {
      setFeedback({ type: 'err', text: 'Select a contact and enter a line description and positive price.' });
      return;
    }
    const subtotal = Math.round(qty * price * 100) / 100;
    const taxTotal = Math.round(subtotal * (rate / 100) * 100) / 100;
    const total = Math.round((subtotal + taxTotal) * 100) / 100;
    const accCode = docLineAcc || (docType === 'invoice' ? revAcc?.code : expAcc?.code) || activeAccounts[0]?.code || '';
    const lines: CommercialDocLine[] = [
      {
        description: docLineDesc.trim(),
        accountCode: accCode,
        quantity: qty,
        unitPrice: price,
        taxRatePct: rate,
        lineTotal: subtotal,
        ...(docDim ? { dimensionTag: docDim } : {}),
      },
    ];
    const seq = String(documents.filter((d) => d.docType === docType).length + 1).padStart(3, '0');
    const docNumber = `${docType === 'invoice' ? 'INV' : 'BILL'}-${org.fiscalYear}-${seq}`;

    setSaving(true);
    setFeedback(null);
    try {
      const jeLines =
        docType === 'invoice'
          ? [
              { accountCode: arAcc?.code || '411', accountName: arAcc?.name || 'Trade Receivables', debit: total, credit: 0, memo: `${docNumber} ${contact.name}` },
              { accountCode: accCode, accountName: activeAccounts.find((a) => a.code === accCode)?.name || 'Revenue', debit: 0, credit: subtotal, memo: docLineDesc.trim(), ...(docDim ? { dimensionTag: docDim } : {}) },
              ...(taxTotal > 0 ? [{ accountCode: taxOutAcc?.code || '4431', accountName: taxOutAcc?.name || 'Output Tax / VAT', debit: 0, credit: taxTotal, memo: `Tax ${rate}%` }] : []),
            ]
          : [
              { accountCode: accCode, accountName: activeAccounts.find((a) => a.code === accCode)?.name || 'Expense', debit: subtotal, credit: 0, memo: docLineDesc.trim(), ...(docDim ? { dimensionTag: docDim } : {}) },
              ...(taxTotal > 0 ? [{ accountCode: taxInAcc?.code || '4451', accountName: taxInAcc?.name || 'Input Tax / VAT', debit: taxTotal, credit: 0, memo: `Tax ${rate}%` }] : []),
              { accountCode: apAcc?.code || '401', accountName: apAcc?.name || 'Trade Payables', debit: 0, credit: total, memo: `${docNumber} ${contact.name}` },
            ];

      const je = await saveJournalEntry(org.id, {
        frameworkId: org.primaryFrameworkId,
        entryNumber: docNumber,
        date: docIssueDate,
        period: docIssueDate.slice(0, 7),
        journalCode: org.primaryFrameworkId === 'ohada_syscohada' ? (docType === 'invoice' ? 'VT' : 'AC') : 'GJ',
        description: `${docType === 'invoice' ? 'Sales Invoice' : 'Supplier Bill'} ${docNumber} — ${contact.name}`,
        reference: docNumber,
        treatmentTopic: docType === 'invoice' ? 'Revenue' : 'Operations',
        status: 'posted',
        totalDebit: total,
        totalCredit: total,
        lines: jeLines,
        preparedBy: userName,
        attachmentName: docAttachName.trim() || undefined,
        attachmentUrl: docAttachUrl.trim() || undefined,
      });

      await saveCommercialDocument(org.id, {
        docType,
        docNumber,
        contactId: contact.id,
        contactName: contact.name,
        issueDate: docIssueDate,
        dueDate: docDueDate,
        currency,
        subtotal,
        taxTotal,
        total,
        paidAmount: 0,
        status: 'issued',
        lines,
        linkedJournalId: je.id,
        attachmentName: docAttachName.trim() || undefined,
        attachmentUrl: docAttachUrl.trim() || undefined,
      });

      setDocLineDesc('');
      setDocLinePrice('');
      setDocAttachName('');
      setDocAttachUrl('');
      setShowDocForm(false);
      await onRefresh();
      setFeedback({ type: 'ok', text: `${docNumber} issued and auto-posted to the General Ledger.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save document.' });
    } finally {
      setSaving(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingDoc) return;
    const amt = Number(payAmount) || 0;
    const open = Math.max(0, payingDoc.total - payingDoc.paidAmount);
    if (amt <= 0 || amt > open + 0.01) {
      setFeedback({ type: 'err', text: `Payment amount must be between 0 and ${open.toFixed(2)}.` });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const jeLines =
        payingDoc.docType === 'invoice'
          ? [
              { accountCode: cashAcc?.code || '521', accountName: cashAcc?.name || 'Cash & Bank', debit: amt, credit: 0, memo: `Receipt ${payingDoc.docNumber}` },
              { accountCode: arAcc?.code || '411', accountName: arAcc?.name || 'Trade Receivables', debit: 0, credit: amt, memo: payingDoc.contactName },
            ]
          : [
              { accountCode: apAcc?.code || '401', accountName: apAcc?.name || 'Trade Payables', debit: amt, credit: 0, memo: payingDoc.contactName },
              { accountCode: cashAcc?.code || '521', accountName: cashAcc?.name || 'Cash & Bank', debit: 0, credit: amt, memo: `Payment ${payingDoc.docNumber}` },
            ];

      await saveJournalEntry(org.id, {
        frameworkId: org.primaryFrameworkId,
        entryNumber: `PAY-${payingDoc.docNumber}-${Date.now().toString().slice(-3)}`.slice(0, 40),
        date: payDate,
        period: payDate.slice(0, 7),
        journalCode: org.primaryFrameworkId === 'ohada_syscohada' ? 'BQ' : 'CB',
        description: `${payingDoc.docType === 'invoice' ? 'Customer receipt' : 'Supplier payment'} for ${payingDoc.docNumber}`,
        reference: payingDoc.docNumber,
        treatmentTopic: 'Treasury',
        status: 'posted',
        totalDebit: amt,
        totalCredit: amt,
        lines: jeLines,
        preparedBy: userName,
      });

      const nextPaid = Math.min(payingDoc.total, payingDoc.paidAmount + amt);
      await updateCommercialDocument(org.id, payingDoc.id, {
        paidAmount: nextPaid,
        status: nextPaid >= payingDoc.total - 0.01 ? 'paid' : 'partially_paid',
      });
      setPayingDoc(null);
      setPayAmount('');
      await onRefresh();
      setFeedback({ type: 'ok', text: `Payment recorded and posted to ledger for ${payingDoc.docNumber}.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to record payment.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500">Operational Sub-Ledgers · Auto-Posts Balanced Journals</p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-900">AR / AP &amp; Invoicing</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70">
            {([
              ['invoices', 'Invoices (AR)'],
              ['bills', 'Bills (AP)'],
              ['contacts', 'Contacts'],
              ['aging', 'Aging Report'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${tab === key ? 'bg-white text-slate-900' : 'text-slate-600'}`}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === 'contacts' ? (
            <button onClick={() => setShowContactForm((v) => !v)} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-900 cursor-pointer whitespace-nowrap">
              <Plus className="w-3.5 h-3.5" /> New Contact
            </button>
          ) : (
            <button
              onClick={() => {
                setDocType(tab === 'bills' ? 'bill' : 'invoice');
                setShowDocForm(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-900 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" /> New {tab === 'bills' ? 'Bill' : 'Invoice'}
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Open Receivables (AR)</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">{formatMoney(arAging.totalOpen, currency)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Open Payables (AP)</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">{formatMoney(apAging.totalOpen, currency)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Overdue AR (90+ Days)</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-amber-800">{formatMoney(arAging.over90, currency)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Active Contacts</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">{contacts.length}</div>
        </div>
      </div>

      {feedback && (
        <div className={`p-3 border text-xs break-words ${feedback.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-red-50 border-red-200 text-red-800'}`}>
          {feedback.text}
        </div>
      )}

      {showContactForm && (
        <form onSubmit={handleSaveContact} className="bg-white border border-slate-200 p-5 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
            <select value={cType} onChange={(e) => setCType(e.target.value as 'customer' | 'vendor' | 'both')} className="w-full px-3 py-2 text-xs border border-slate-300 bg-white">
              <option value="customer">Customer</option>
              <option value="vendor">Supplier / Vendor</option>
              <option value="both">Both</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Name *</label>
            <input required value={cName} onChange={(e) => setCName(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
            <input type="email" value={cEmail} onChange={(e) => setCEmail(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Tax ID / NIU / VAT</label>
            <input value={cTaxId} onChange={(e) => setCTaxId(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
          </div>
          <div className="flex gap-2">
            <input type="number" min="0" max="365" value={cTerms} onChange={(e) => setCTerms(e.target.value)} className="w-16 px-2 py-2 text-xs font-mono border border-slate-300" title="Payment terms (days)" />
            <button type="submit" disabled={saving} className="flex-1 px-3 py-2 text-xs font-semibold text-white bg-emerald-900 cursor-pointer">Save</button>
          </div>
        </form>
      )}

      {showDocForm && (
        <form onSubmit={handleSaveDoc} className="bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h3 className="text-sm font-semibold text-slate-900">Issue {docType === 'invoice' ? 'Customer Sales Invoice' : 'Supplier Bill'}</h3>
            <button type="button" onClick={() => setShowDocForm(false)} className="text-xs text-slate-500 cursor-pointer">Close</button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Contact *</label>
              <select required value={docContactId} onChange={(e) => setDocContactId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 bg-white">
                <option value="">{contacts.length === 0 ? 'Add a contact first…' : 'Select…'}</option>
                {contacts.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.type})</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Issue Date</label>
              <input type="date" required value={docIssueDate} onChange={(e) => setDocIssueDate(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Due Date</label>
              <input type="date" required value={docDueDate} onChange={(e) => setDocDueDate(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tax / VAT Rate %</label>
              <input type="number" step="0.01" min="0" value={docTaxRate} onChange={(e) => setDocTaxRate(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Line Description *</label>
              <input required value={docLineDesc} onChange={(e) => setDocLineDesc(e.target.value)} placeholder="Goods or professional services" className="w-full px-3 py-2 text-xs border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">GL Account</label>
              <select value={docLineAcc} onChange={(e) => setDocLineAcc(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 bg-white">
                <option value="">Default ({docType === 'invoice' ? revAcc?.code : expAcc?.code})</option>
                {activeAccounts.filter((a) => a.classification === (docType === 'invoice' ? 'revenue' : 'expense') || a.classification === 'asset').map((a) => (
                  <option key={a.id} value={a.code}>{a.code} · {a.name}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Qty</label>
                <input type="number" min="0.01" step="0.01" value={docLineQty} onChange={(e) => setDocLineQty(e.target.value)} className="w-full px-2 py-2 text-xs font-mono border border-slate-300" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Unit Price *</label>
                <input type="number" min="0.01" step="0.01" required value={docLinePrice} onChange={(e) => setDocLinePrice(e.target.value)} className="w-full px-2 py-2 text-xs font-mono border border-slate-300" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Dimension / Project</label>
              <select value={docDim} onChange={(e) => setDocDim(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 bg-white">
                <option value="">None</option>
                {dimensions.map((d) => <option key={d.id} value={d.code}>{d.code} · {d.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Attachment Label</label>
              <input value={docAttachName} onChange={(e) => setDocAttachName(e.target.value)} placeholder="e.g., PO-2026-14.pdf" className="w-full px-3 py-2 text-xs border border-slate-300" />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Attachment URL (Optional)</label>
              <input type="url" value={docAttachUrl} onChange={(e) => setDocAttachUrl(e.target.value)} placeholder="https://..." className="w-full px-3 py-2 text-xs border border-slate-300" />
            </div>
          </div>
          <div className="flex justify-end">
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold text-white bg-emerald-900 cursor-pointer">
              Issue &amp; Post to GL
            </button>
          </div>
        </form>
      )}

      {payingDoc && (
        <form onSubmit={handleRecordPayment} className="bg-amber-50 border border-amber-200 p-4 flex flex-wrap items-end gap-3">
          <div className="text-xs text-amber-950 font-medium mr-auto">
            Record payment for <strong>{payingDoc.docNumber}</strong> (Open: {formatMoney(payingDoc.total - payingDoc.paidAmount, currency)})
          </div>
          <input type="date" required value={payDate} onChange={(e) => setPayDate(e.target.value)} className="px-3 py-1.5 text-xs font-mono border border-amber-300 bg-white" />
          <input type="number" step="0.01" min="0.01" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="px-3 py-1.5 text-xs font-mono border border-amber-300 bg-white w-32" />
          <button type="submit" disabled={saving} className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-900 cursor-pointer">Post Payment</button>
          <button type="button" onClick={() => setPayingDoc(null)} className="px-3 py-1.5 text-xs border border-amber-300 bg-white cursor-pointer">Cancel</button>
        </form>
      )}

      {(tab === 'invoices' || tab === 'bills') && (
        <div className="bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 px-4">Number</th>
                <th className="py-2.5 px-4">Contact</th>
                <th className="py-2.5 px-4">Issued / Due</th>
                <th className="py-2.5 px-4 text-right">Total</th>
                <th className="py-2.5 px-4 text-right">Open Balance</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredDocs.length === 0 ? (
                <tr><td colSpan={7} className="py-8 text-center text-slate-500">No {tab} recorded yet.</td></tr>
              ) : filteredDocs.map((d) => {
                const open = Math.max(0, d.total - d.paidAmount);
                return (
                  <tr key={d.id}>
                    <td className="py-2.5 px-4 font-mono font-medium text-slate-900">{d.docNumber}</td>
                    <td className="py-2.5 px-4">{d.contactName}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600">{d.issueDate} / {d.dueDate}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(d.total, currency)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(open, currency)}</td>
                    <td className="py-2.5 px-4 font-mono">{d.status}</td>
                    <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                      {open > 0.01 && d.status !== 'void' && (
                        <button
                          onClick={() => { setPayingDoc(d); setPayAmount(open.toFixed(2)); }}
                          className="text-emerald-900 font-semibold hover:underline cursor-pointer"
                        >
                          Pay
                        </button>
                      )}
                      <button
                        onClick={() => downloadJson(`${d.docNumber}-ubl.json`, buildEInvoiceUblJson(org, d))}
                        className="text-slate-600 hover:text-slate-900 cursor-pointer"
                        title="Download Peppol/UBL E-Invoice JSON"
                      >
                        <Download className="w-3.5 h-3.5 inline" />
                      </button>
                      {d.status === 'draft' && (
                        <button
                          onClick={async () => {
                            try {
                              await deleteDraftCommercialDocument(org.id, d.id);
                              await onRefresh();
                            } catch (err) {
                              setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete draft.' });
                            }
                          }}
                          className="text-slate-400 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'contacts' && (
        <div className="bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 px-4">Name</th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4">Tax ID / NIU</th>
                <th className="py-2.5 px-4">Terms</th>
                <th className="py-2.5 px-4 text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {contacts.length === 0 ? (
                <tr><td colSpan={5} className="py-8 text-center text-slate-500">No customers or vendors added yet.</td></tr>
              ) : contacts.map((c) => (
                <tr key={c.id}>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{c.name}</td>
                  <td className="py-2.5 px-4 font-mono">{c.type}</td>
                  <td className="py-2.5 px-4 font-mono">{c.taxId || '—'}</td>
                  <td className="py-2.5 px-4 font-mono">{c.paymentTermsDays} days</td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      onClick={async () => {
                        try {
                          await deleteContact(org.id, c.id);
                          await onRefresh();
                        } catch (err) {
                          setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete contact.' });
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

      {tab === 'aging' && (
        <div className="space-y-6">
          {[
            { label: 'Accounts Receivable (AR) Aging', data: arAging },
            { label: 'Accounts Payable (AP) Aging', data: apAging },
          ].map(({ label, data }) => (
            <div key={label} className="bg-white border border-slate-200 overflow-x-auto">
              <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-900">{label}</div>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 px-4">Counterparty</th>
                    <th className="py-2 px-4 text-right">Current</th>
                    <th className="py-2 px-4 text-right">1–30 d</th>
                    <th className="py-2 px-4 text-right">31–60 d</th>
                    <th className="py-2 px-4 text-right">61–90 d</th>
                    <th className="py-2 px-4 text-right">90+ d</th>
                    <th className="py-2 px-4 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.byContact.length === 0 ? (
                    <tr><td colSpan={7} className="py-6 text-center text-slate-500">No open balances.</td></tr>
                  ) : data.byContact.map((r) => (
                    <tr key={r.contactId}>
                      <td className="py-2 px-4 font-medium">{r.contactName}</td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums">{formatMoney(r.current, currency)}</td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums">{formatMoney(r.days1to30, currency)}</td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums">{formatMoney(r.days31to60, currency)}</td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums">{formatMoney(r.days61to90, currency)}</td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums text-amber-800">{formatMoney(r.over90, currency)}</td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums font-semibold">{formatMoney(r.total, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
