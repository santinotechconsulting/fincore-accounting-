import { useState } from 'react';
import { Lock, Plus, Save, Trash2 } from 'lucide-react';
import {
  AuditLogEntry,
  FiscalPeriod,
  FxRate,
  MemberRole,
  OrgMember,
  Organization,
  PeriodStatus,
} from '../types/accounting';
import { formatMoney, getFrameworkDisplayName } from '../data/frameworksCatalog';
import { FinancialStatementsResult } from '../lib/accountingEngine';
import {
  deleteFxRate,
  removeOrgMember,
  saveFxRate,
  saveOrgMember,
  updateOrganizationSettings,
  upsertFiscalPeriod,
} from '../lib/firestoreService';

interface Props {
  org: Organization;
  organizations: Organization[];
  statements: FinancialStatementsResult;
  fiscalPeriods?: FiscalPeriod[];
  fxRates?: FxRate[];
  members?: OrgMember[];
  auditLogs?: AuditLogEntry[];
  userName: string;
  onSwitchOrg: (orgId: string) => void;
  onCreateNewOrg: () => void;
  onRefreshAll: () => Promise<void>;
}

type SettingsTab = 'entity' | 'periods' | 'fx' | 'team' | 'audit';

export function OrganizationSettingsView({
  org,
  organizations,
  statements,
  fiscalPeriods = [],
  fxRates = [],
  members = [],
  auditLogs = [],
  userName,
  onSwitchOrg,
  onCreateNewOrg,
  onRefreshAll,
}: Props) {
  const [tab, setTab] = useState<SettingsTab>('entity');
  const [name, setName] = useState(org.name);
  const [country, setCountry] = useState(org.country);
  const [regulatoryJurisdiction, setRegulatoryJurisdiction] = useState(org.regulatoryJurisdiction);
  const [functionalCurrency, setFunctionalCurrency] = useState(org.functionalCurrency);
  const [presentationCurrency, setPresentationCurrency] = useState(org.presentationCurrency);
  const [fiscalYear, setFiscalYear] = useState(org.fiscalYear);
  const [reportingPeriod, setReportingPeriod] = useState(org.reportingPeriod || 'Annual (12 Months)');
  const [taxRegime, setTaxRegime] = useState(org.taxRegime || '');
  const [earlyAdoptIfrs18, setEarlyAdoptIfrs18] = useState(Boolean(org.earlyAdoptIfrs18));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Fiscal Period form
  const [newPeriod, setNewPeriod] = useState(`${org.fiscalYear}-12`);
  const [newPeriodStatus, setNewPeriodStatus] = useState<PeriodStatus>('soft_closed');
  const [newPeriodNotes, setNewPeriodNotes] = useState('');

  // FX Rate form
  const [fxPeriod, setFxPeriod] = useState(`${org.fiscalYear}-12`);
  const [fxToCurrency, setFxToCurrency] = useState(
    org.functionalCurrency === 'USD' ? 'EUR' : 'USD'
  );
  const [fxClosing, setFxClosing] = useState('1');
  const [fxAverage, setFxAverage] = useState('1');
  const [fxEquity, setFxEquity] = useState('1');
  const [fxSource, setFxSource] = useState('Central Bank / ECB');

  // Member form
  const [mbrEmail, setMbrEmail] = useState('');
  const [mbrName, setMbrName] = useState('');
  const [mbrUid, setMbrUid] = useState('');
  const [mbrRole, setMbrRole] = useState<MemberRole>('preparer');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await updateOrganizationSettings(org.id, {
        name: name.trim(),
        country: country.trim(),
        regulatoryJurisdiction: regulatoryJurisdiction.trim(),
        functionalCurrency,
        presentationCurrency,
        fiscalYear,
        reportingPeriod,
        taxRegime,
        earlyAdoptIfrs18,
      });
      await onRefreshAll();
      setFeedback({ type: 'ok', text: 'Organization settings saved.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save settings.' });
    } finally {
      setSaving(false);
    }
  };

  const handleUpsertPeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPeriod.trim()) return;
    setSaving(true);
    try {
      await upsertFiscalPeriod(org.id, {
        period: newPeriod.trim(),
        fiscalYear: org.fiscalYear,
        status: newPeriodStatus,
        totalAssets: statements.totalAssets,
        totalLiabilities: statements.totalLiabilities,
        totalEquity: statements.totalEquity,
        netIncome: statements.netIncome,
        closedBy: newPeriodStatus === 'open' ? '' : userName,
        notes: newPeriodNotes.trim(),
      });
      setNewPeriodNotes('');
      await onRefreshAll();
      setFeedback({ type: 'ok', text: `Period ${newPeriod.trim()} set to ${newPeriodStatus}.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update fiscal period.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveFxRate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveFxRate(org.id, {
        period: fxPeriod.trim(),
        fromCurrency: org.functionalCurrency,
        toCurrency: fxToCurrency.trim().toUpperCase(),
        closingRate: Number(fxClosing) || 1,
        averageRate: Number(fxAverage) || 1,
        equityRate: Number(fxEquity) || 1,
        source: fxSource.trim(),
      });
      await onRefreshAll();
      setFeedback({ type: 'ok', text: `Saved IAS 21 translation rates (${org.functionalCurrency} → ${fxToCurrency.toUpperCase()}).` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save FX rate.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mbrEmail.trim() || !mbrName.trim()) return;
    setSaving(true);
    try {
      await saveOrgMember(org.id, {
        email: mbrEmail.trim(),
        displayName: mbrName.trim(),
        memberUid: mbrUid.trim() || undefined,
        role: mbrRole,
        status: mbrUid.trim() ? 'active' : 'invited',
      });
      setMbrEmail('');
      setMbrName('');
      setMbrUid('');
      await onRefreshAll();
      setFeedback({ type: 'ok', text: `Saved ${mbrRole} access record for ${mbrEmail.trim()}.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save team member.' });
    } finally {
      setSaving(false);
    }
  };

  const fmtAuditTime = (ts: unknown) => {
    const secs = (ts as { seconds?: number } | undefined)?.seconds;
    if (!secs) return 'Just now';
    return new Date(secs * 1000).toISOString().replace('T', ' ').slice(0, 16);
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-slate-200 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">Entity Governance, Controls &amp; Multi-Organization Isolation</p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-900">Organization &amp; Controls</h2>
        </div>
        <button
          onClick={onCreateNewOrg}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" /> Register Another Organization
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 w-fit">
        {([
          ['entity', 'Entity Settings'],
          ['periods', 'Fiscal Periods'],
          ['fx', 'FX Rates (IAS 21)'],
          ['team', 'Team & Roles'],
          ['audit', 'Audit Log'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
              tab === key ? 'bg-white text-slate-900' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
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

      {tab === 'entity' && (
        <>
          <form onSubmit={handleSave} className="bg-white border border-slate-200 p-6 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Organization Name</label>
                <input required value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Country of Operation</label>
                <input value={country} onChange={(e) => setCountry(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Regulatory Jurisdiction</label>
                <input value={regulatoryJurisdiction} onChange={(e) => setRegulatoryJurisdiction(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Functional Currency</label>
                <select value={functionalCurrency} onChange={(e) => setFunctionalCurrency(e.target.value)} className="w-full px-3 py-2 text-sm font-mono border border-slate-300 bg-white">
                  <option value="XAF">XAF</option>
                  <option value="XOF">XOF</option>
                  <option value="GBP">GBP</option>
                  <option value="EUR">EUR</option>
                  <option value="USD">USD</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Presentation Currency</label>
                <select value={presentationCurrency} onChange={(e) => setPresentationCurrency(e.target.value)} className="w-full px-3 py-2 text-sm font-mono border border-slate-300 bg-white">
                  <option value="XAF">XAF</option>
                  <option value="XOF">XOF</option>
                  <option value="GBP">GBP</option>
                  <option value="EUR">EUR</option>
                  <option value="USD">USD</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Fiscal Year</label>
                <input value={fiscalYear} onChange={(e) => setFiscalYear(e.target.value)} className="w-full px-3 py-2 text-sm font-mono border border-slate-300" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Reporting Period</label>
                <input value={reportingPeriod} onChange={(e) => setReportingPeriod(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300" />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Tax Regime</label>
                <input value={taxRegime} onChange={(e) => setTaxRegime(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300" />
              </div>
            </div>

            {(org.primaryFrameworkId === 'ifrs' ||
              org.primaryFrameworkId === 'ias_component' ||
              org.primaryFrameworkId === 'uk_adopted_ifrs') && (
              <label className="flex items-start gap-2.5 text-xs text-slate-700 pt-3 border-t border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={earlyAdoptIfrs18}
                  onChange={(e) => setEarlyAdoptIfrs18(e.target.checked)}
                  className="mt-0.5 accent-emerald-900"
                />
                <span>
                  <strong>Early-adopt IFRS 18 presentation categories</strong> (Operating, Investing, and Financing P&amp;L subtotals prior to 1 Jan 2027 mandatory date).
                </span>
              </label>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> {saving ? 'Saving…' : 'Save Settings'}
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 p-6">
            <h3 className="text-base font-semibold text-slate-900 pb-3 border-b border-slate-200">
              Your Independent Organizations ({organizations.length})
            </h3>
            <div className="divide-y divide-slate-200">
              {organizations.map((item) => {
                const isActive = item.id === org.id;
                return (
                  <div key={item.id} className="py-3 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{item.name}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {getFrameworkDisplayName(item.primaryFrameworkId, item.frameworkVariant)} · {item.country} · {item.presentationCurrency} · FY {item.fiscalYear}
                      </div>
                    </div>
                    {isActive ? (
                      <span className="text-xs font-medium text-emerald-800">Active workspace</span>
                    ) : (
                      <button
                        onClick={() => onSwitchOrg(item.id)}
                        className="px-3 py-1.5 text-xs font-medium border border-slate-300 hover:bg-slate-50 cursor-pointer"
                      >
                        Switch Workspace
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {tab === 'periods' && (
        <div className="space-y-4">
          <form onSubmit={handleUpsertPeriod} className="bg-white border border-slate-200 p-5 grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Period (YYYY-MM)</label>
              <input required value={newPeriod} onChange={(e) => setNewPeriod(e.target.value)} placeholder="2026-12" className="w-full px-3 py-2 text-sm font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Control Status</label>
              <select value={newPeriodStatus} onChange={(e) => setNewPeriodStatus(e.target.value as PeriodStatus)} className="w-full px-3 py-2 text-sm border border-slate-300 bg-white">
                <option value="open">Open</option>
                <option value="soft_closed">Soft Closed (Warning)</option>
                <option value="locked">Locked (Blocks Posting)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Close Note</label>
              <input value={newPeriodNotes} onChange={(e) => setNewPeriodNotes(e.target.value)} placeholder="Optional review note" className="w-full px-3 py-2 text-sm border border-slate-300" />
            </div>
            <button type="submit" disabled={saving} className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-900 cursor-pointer">
              <Lock className="w-3.5 h-3.5" /> Save Period Lock
            </button>
          </form>

          <div className="bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 px-4">Period</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Snapshot Assets</th>
                  <th className="py-2.5 px-4 text-right">Snapshot Equity</th>
                  <th className="py-2.5 px-4">Closed By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fiscalPeriods.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">No fiscal periods locked yet. All dates are currently open.</td>
                  </tr>
                ) : (
                  fiscalPeriods.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 px-4 font-mono text-slate-900">{p.period}</td>
                      <td className={`py-2.5 px-4 font-medium ${p.status === 'locked' ? 'text-red-700' : p.status === 'soft_closed' ? 'text-amber-700' : 'text-emerald-800'}`}>
                        {p.status.replace('_', ' ')}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(p.totalAssets || 0, org.functionalCurrency)}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(p.totalEquity || 0, org.functionalCurrency)}</td>
                      <td className="py-2.5 px-4 text-slate-600">{p.closedBy || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'fx' && (
        <div className="space-y-4">
          <form onSubmit={handleSaveFxRate} className="bg-white border border-slate-200 p-5 grid grid-cols-2 md:grid-cols-6 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Period</label>
              <input required value={fxPeriod} onChange={(e) => setFxPeriod(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Target Ccy</label>
              <input required value={fxToCurrency} onChange={(e) => setFxToCurrency(e.target.value.toUpperCase())} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Closing Rate</label>
              <input required type="number" step="0.000001" min="0.000001" value={fxClosing} onChange={(e) => setFxClosing(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Average Rate</label>
              <input required type="number" step="0.000001" min="0.000001" value={fxAverage} onChange={(e) => setFxAverage(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Equity Hist.</label>
              <input required type="number" step="0.000001" min="0.000001" value={fxEquity} onChange={(e) => setFxEquity(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold text-white bg-emerald-900 cursor-pointer">
              Save Rate
            </button>
          </form>

          <div className="bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 px-4">Period</th>
                  <th className="py-2.5 px-4">Pair</th>
                  <th className="py-2.5 px-4 text-right">Closing</th>
                  <th className="py-2.5 px-4 text-right">Average</th>
                  <th className="py-2.5 px-4 text-right">Equity Hist.</th>
                  <th className="py-2.5 px-4 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fxRates.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Add IAS 21 exchange rates to enable instant multi-currency reporting translation.
                    </td>
                  </tr>
                ) : (
                  fxRates.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-4 font-mono">{r.period}</td>
                      <td className="py-2.5 px-4 font-mono font-medium">{r.fromCurrency} → {r.toCurrency}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.closingRate}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.averageRate}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.equityRate}</td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          onClick={async () => {
                            try {
                              await deleteFxRate(org.id, r.id);
                              await onRefreshAll();
                            } catch (err) {
                              setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete FX rate.' });
                            }
                          }}
                          className="text-slate-400 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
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

      {tab === 'team' && (
        <div className="space-y-4">
          <form onSubmit={handleSaveMember} className="bg-white border border-slate-200 p-5 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
              <input required value={mbrName} onChange={(e) => setMbrName(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email *</label>
              <input required type="email" value={mbrEmail} onChange={(e) => setMbrEmail(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
              <select value={mbrRole} onChange={(e) => setMbrRole(e.target.value as MemberRole)} className="w-full px-3 py-2 text-xs border border-slate-300 bg-white">
                <option value="preparer">Preparer (Draft &amp; Post)</option>
                <option value="reviewer">Reviewer (Approve)</option>
                <option value="auditor">Auditor (Read-Only)</option>
                <option value="admin">Administrator</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Auth UID (Optional)</label>
              <input value={mbrUid} onChange={(e) => setMbrUid(e.target.value)} placeholder="Activates immediately" className="w-full px-3 py-2 text-xs font-mono border border-slate-300" />
            </div>
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold text-white bg-emerald-900 cursor-pointer">
              Add / Update
            </button>
          </form>

          <div className="bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 px-4">Name</th>
                  <th className="py-2.5 px-4">Email</th>
                  <th className="py-2.5 px-4">Role</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{userName} (Owner)</td>
                  <td className="py-2.5 px-4 text-slate-600">Primary Account</td>
                  <td className="py-2.5 px-4 font-mono">admin</td>
                  <td className="py-2.5 px-4 text-emerald-800">active</td>
                  <td className="py-2.5 px-4 text-right text-slate-400">—</td>
                </tr>
                {members.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{m.displayName}</td>
                    <td className="py-2.5 px-4 text-slate-600">{m.email}</td>
                    <td className="py-2.5 px-4 font-mono">{m.role}</td>
                    <td className="py-2.5 px-4">{m.status}</td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        onClick={async () => {
                          try {
                            await removeOrgMember(org.id, m.id);
                            await onRefreshAll();
                          } catch (err) {
                            setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to remove team member.' });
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

      {tab === 'audit' && (
        <div className="bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 px-4">Timestamp</th>
                <th className="py-2.5 px-4">Actor</th>
                <th className="py-2.5 px-4">Action</th>
                <th className="py-2.5 px-4">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-500">No immutable audit events recorded yet.</td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 font-mono text-slate-500 whitespace-nowrap">{fmtAuditTime(log.createdAt)}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">{log.actorName}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">{log.action}</td>
                    <td className="py-2.5 px-4 text-slate-700">{log.summary}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
