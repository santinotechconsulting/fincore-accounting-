import { useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import {
  AccountMapping,
  ChartOfAccount,
  FrameworkChangeHistory,
  FrameworkId,
  GaapAdjustmentEntry,
  JournalEntry,
  Organization,
  OrganizationFramework,
} from '../types/accounting';
import {
  ACCOUNTING_FRAMEWORKS,
  FRAMEWORK_MAP,
  getFrameworkDisplayName,
} from '../data/frameworksCatalog';
import {
  approveAndActivateFrameworkSwitch,
  initiateFrameworkSwitch,
} from '../lib/firestoreService';

interface Props {
  org: Organization;
  orgFrameworks: OrganizationFramework[];
  accounts: ChartOfAccount[];
  mappings: AccountMapping[];
  journals: JournalEntry[];
  adjustments: GaapAdjustmentEntry[];
  changeHistory: FrameworkChangeHistory[];
  userName: string;
  onRefreshAll: () => Promise<void>;
}

function detectIncompatibleTreatments(
  fromFw: FrameworkId,
  toFw: FrameworkId,
  toVariant: string
): string[] {
  const notes: string[] = [];
  if (fromFw === 'ohada_syscohada' && (toFw === 'ifrs' || toFw === 'uk_adopted_ifrs')) {
    notes.push('Lease accounting: Operating rents (622) require IFRS 16 ROU capitalization.');
    notes.push('Impairment: Trade receivables (411) require IFRS 9 forward-looking Expected Credit Loss.');
    notes.push('Income taxes: Deferred taxes (IAS 12) must be introduced for temporary differences.');
    notes.push('Employee benefits: End-of-service indemnities require IAS 19 actuarial measurement.');
  } else if (fromFw === 'uk_gaap' && toFw === 'ifrs') {
    notes.push('Deferred tax basis moves from timing-difference-plus (FRS 102 Sec 29) to IAS 12 temporary differences.');
    notes.push('Receivables impairment shifts to IFRS 9 expected credit loss model.');
  } else if (toFw === 'uk_gaap' && toVariant === 'FRS_105') {
    notes.push('Deferred tax assets/liabilities are prohibited under FRS 105 and must be derecognized.');
    notes.push('Upward PPE revaluations and fair value accounting are prohibited under FRS 105.');
    notes.push('Cash Flow Statement and SOCE become exempt under the micro-entity regime.');
  } else if (fromFw === toFw) {
    notes.push('Regime tier transition within the same parent framework — verify disclosure and presentation requirements.');
  } else {
    notes.push('Verify opening balance mapping completeness and accounting policy continuity under IAS 8 / local rules.');
  }
  return notes;
}

export function FrameworkSwitchingView({
  org,
  orgFrameworks,
  accounts,
  mappings,
  journals,
  adjustments,
  changeHistory,
  userName,
  onRefreshAll,
}: Props) {
  const [toFrameworkId, setToFrameworkId] = useState<FrameworkId>(
    org.primaryFrameworkId === 'ifrs' ? 'uk_gaap' : 'ifrs'
  );
  const targetFw = FRAMEWORK_MAP[toFrameworkId];
  const [toVariant, setToVariant] = useState<string>(targetFw.variants[0]?.id || 'standard');
  const [effectiveDate, setEffectiveDate] = useState(`${Number(org.fiscalYear) + 1}-01-01`);
  const [reason, setReason] = useState('');
  const [warningAck, setWarningAck] = useState(false);
  const [openingReconciled, setOpeningReconciled] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const incompatible = detectIncompatibleTreatments(org.primaryFrameworkId, toFrameworkId, toVariant);
  const pendingAdjustments = adjustments.filter((a) => a.status !== 'approved').length;
  const activeAccounts = accounts.filter((a) => a.frameworkId === org.primaryFrameworkId && a.isActive);
  const mappedToTarget = mappings.filter(
    (m) => m.sourceFrameworkId === org.primaryFrameworkId && m.targetFrameworkId === toFrameworkId
  ).length;

  const handleSelectTarget = (id: FrameworkId) => {
    setToFrameworkId(id);
    setToVariant(FRAMEWORK_MAP[id].variants[0]?.id || 'standard');
  };

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!warningAck) {
      setFeedback({ type: 'err', text: 'You must acknowledge the historical preservation warning before submitting.' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await initiateFrameworkSwitch(org.id, org, {
        toFrameworkId,
        toVariant,
        effectiveDate,
        reason: reason.trim() || 'Strategic reporting alignment',
        backupAccountCount: activeAccounts.length,
        backupEntryCount: journals.length,
        incompatibleTreatments: incompatible,
        outstandingAdjustmentsCount: pendingAdjustments,
        openingBalanceReconciled: openingReconciled,
        requestedBy: userName,
      });
      setReason('');
      setWarningAck(false);
      setOpeningReconciled(false);
      await onRefreshAll();
      setFeedback({ type: 'ok', text: 'Framework change request logged with backup snapshot reference. Review and approve below to activate.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to initiate framework switch.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveSwitch = async (chg: FrameworkChangeHistory) => {
    setSubmitting(true);
    setFeedback(null);
    try {
      await approveAndActivateFrameworkSwitch(org.id, org, chg, userName, orgFrameworks, accounts);
      await onRefreshAll();
      setFeedback({
        type: 'ok',
        text: `Framework switched to ${getFrameworkDisplayName(chg.toFrameworkId, chg.toVariant)}. Historical accounting entries remain preserved untouched.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to activate framework switch.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-slate-200">
        <p className="text-xs text-slate-500">
          Change Management · Current: {getFrameworkDisplayName(org.primaryFrameworkId, org.frameworkVariant)}
        </p>
        <h2 className="mt-1 text-2xl font-semibold text-slate-900">Controlled Framework Switching</h2>
      </div>

      {/* Warning Notice */}
      <div className="bg-amber-50 border border-amber-200 p-5 flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-amber-800 shrink-0 mt-0.5" />
        <div className="text-xs text-amber-950 leading-relaxed">
          <strong className="font-semibold">Historical Integrity Protection:</strong> Switching the accounting framework never rewrites prior journal entries or closed financial statements. FinCore archives the existing framework assignment, records a backup snapshot reference, flags incompatible accounting treatments, and loads the target Chart of Accounts alongside preserved historical records.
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

      {/* Request Form */}
      <form onSubmit={handleCreateRequest} className="bg-white border border-slate-200 p-6 space-y-5">
        <h3 className="text-base font-semibold text-slate-900 pb-3 border-b border-slate-200">
          Prepare Framework Transition Request
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Target Framework</label>
            <select
              value={toFrameworkId}
              onChange={(e) => handleSelectTarget(e.target.value as FrameworkId)}
              className="w-full px-3 py-2 text-sm border border-slate-300 bg-white"
            >
              {ACCOUNTING_FRAMEWORKS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Target Regime / Variant</label>
            <select
              value={toVariant}
              onChange={(e) => setToVariant(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 bg-white"
            >
              {targetFw.variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Effective Date</label>
            <input
              type="date"
              required
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Authorization &amp; Business Justification</label>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Board resolution for group consolidation reporting effective next fiscal year"
              className="w-full px-3 py-2 text-sm border border-slate-300"
            />
          </div>
        </div>

        {/* Automated Pre-Switch Diagnostics */}
        <div className="border-t border-slate-200 pt-4 grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
          <div>
            <h4 className="font-semibold text-slate-900 mb-2">Backup &amp; Readiness Snapshot</h4>
            <ul className="space-y-1.5 text-slate-700">
              <li>Active accounts preserved: <strong className="font-mono">{activeAccounts.length}</strong></li>
              <li>Historical journal entries protected: <strong className="font-mono">{journals.length}</strong></li>
              <li>Existing mappings to {targetFw.shortName}: <strong className="font-mono">{mappedToTarget}</strong></li>
              <li>Outstanding unapproved adjustments: <strong className={`font-mono ${pendingAdjustments > 0 ? 'text-amber-700' : 'text-emerald-800'}`}>{pendingAdjustments}</strong></li>
            </ul>
          </div>
          <div>
            <h4 className="font-semibold text-slate-900 mb-2">Detected Incompatible Treatments</h4>
            <ul className="space-y-1.5 text-slate-700 list-disc pl-4">
              {incompatible.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </div>
        </div>

        <div className="border-t border-slate-200 pt-4 space-y-2.5">
          <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={warningAck}
              onChange={(e) => setWarningAck(e.target.checked)}
              className="mt-0.5 accent-emerald-900"
            />
            <span>I acknowledge that switching frameworks requires opening balance reconciliation and will NOT retroactively rewrite historical journals.</span>
          </label>
          <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={openingReconciled}
              onChange={(e) => setOpeningReconciled(e.target.checked)}
              className="mt-0.5 accent-emerald-900"
            />
            <span>Opening balance reconciliation between {getFrameworkDisplayName(org.primaryFrameworkId)} and {targetFw.shortName} has been reviewed.</span>
          </label>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting || !warningAck}
            className="px-5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            {submitting ? 'Creating Backup Record…' : 'Create Transition Request'}
          </button>
        </div>
      </form>

      {/* Change History & Historical Assignments */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 p-6">
          <h3 className="text-base font-semibold text-slate-900 pb-3 border-b border-slate-200">
            Transition Requests &amp; Audit History
          </h3>
          {changeHistory.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">No framework transitions requested yet.</p>
          ) : (
            <div className="divide-y divide-slate-200">
              {changeHistory.map((chg) => (
                <div key={chg.id} className="py-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        {getFrameworkDisplayName(chg.fromFrameworkId, chg.fromVariant)} → {getFrameworkDisplayName(chg.toFrameworkId, chg.toVariant)}
                      </div>
                      <div className="text-xs font-mono text-slate-500 mt-0.5">
                        Effective {chg.effectiveDate} · Backup {chg.backupSnapshotRef}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-medium whitespace-nowrap ${
                        chg.status === 'approved_active' ? 'text-emerald-800' : 'text-amber-700'
                      }`}
                    >
                      {chg.status === 'approved_active' ? 'Activated' : 'Pending Approval'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">{chg.reason}</p>
                  <div className="text-xs text-slate-500">
                    Preserved: {chg.backupAccountCount ?? 0} accounts · {chg.backupEntryCount ?? 0} journals · Requested by {chg.requestedBy}
                  </div>
                  {chg.status === 'pending_approval' && (
                    <div className="pt-1">
                      <button
                        disabled={submitting}
                        onClick={() => handleApproveSwitch(chg)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Approve &amp; Activate New Framework
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 p-6">
          <h3 className="text-base font-semibold text-slate-900 pb-3 border-b border-slate-200">
            Organization Framework Timeline
          </h3>
          <div className="divide-y divide-slate-200 text-xs">
            {orgFrameworks.map((assign) => (
              <div key={assign.id} className="py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-medium text-slate-900">
                    {getFrameworkDisplayName(assign.frameworkId, assign.variant)}
                  </div>
                  <div className="font-mono text-slate-500 mt-0.5">
                    From {assign.effectiveFrom}
                    {assign.effectiveTo ? ` to ${assign.effectiveTo}` : ' · Present'}
                  </div>
                </div>
                <span className={assign.status === 'active' ? 'text-emerald-800 font-medium' : 'text-slate-500'}>
                  {assign.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
