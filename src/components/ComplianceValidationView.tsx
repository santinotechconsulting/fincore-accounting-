import {
  AccountMapping,
  ChartOfAccount,
  Organization,
  StatementApproval,
} from '../types/accounting';
import { getFrameworkDisplayName } from '../data/frameworksCatalog';
import { ComplianceCheckItem } from '../lib/accountingEngine';

interface Props {
  org: Organization;
  accounts: ChartOfAccount[];
  mappings: AccountMapping[];
  complianceChecks: ComplianceCheckItem[];
  approvals: StatementApproval[];
}

export function ComplianceValidationView({
  org,
  accounts,
  mappings,
  complianceChecks,
  approvals,
}: Props) {
  const activeAccounts = accounts.filter((a) => a.isActive && a.frameworkId === org.primaryFrameworkId);
  const mappedCodes = new Set(
    mappings.filter((m) => m.sourceFrameworkId === org.primaryFrameworkId).map((m) => m.sourceAccountCode)
  );
  const unmapped = activeAccounts.filter((a) => !mappedCodes.has(a.code));

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-slate-200">
        <p className="text-xs text-slate-500">
          Validation &amp; Compliance Review · {getFrameworkDisplayName(org.primaryFrameworkId, org.frameworkVariant)}
        </p>
        <h2 className="mt-1 text-2xl font-semibold text-slate-900">Framework Validation &amp; Readiness</h2>
      </div>

      {/* Mandatory Statutory Disclaimer */}
      <div className="bg-slate-100 border border-slate-300 p-4 text-xs text-slate-700 leading-relaxed">
        <strong>Regulatory Notice:</strong> Selecting an accounting framework in FinCore does <strong>not</strong> automatically guarantee statutory compliance. These automated checks surface structural gaps, unmapped accounts, unsupported treatments, and pending approvals. Qualified professional accountants must review and formally approve financial statements prior to external filing.
      </div>

      {/* Full Validation Matrix */}
      <div className="bg-white border border-slate-200 overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
              <th className="py-3 px-4">Category</th>
              <th className="py-3 px-4">Validation Check</th>
              <th className="py-3 px-4">Result</th>
              <th className="py-3 px-4">Diagnostic Detail</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-xs">
            {complianceChecks.map((check) => (
              <tr key={check.id} className="hover:bg-slate-50">
                <td className="py-3.5 px-4 text-slate-600 whitespace-nowrap">{check.category}</td>
                <td className="py-3.5 px-4 font-medium text-slate-900">{check.label}</td>
                <td className="py-3.5 px-4 whitespace-nowrap font-medium">
                  <span
                    className={
                      check.status === 'pass'
                        ? 'text-emerald-800'
                        : check.status === 'warning'
                        ? 'text-amber-700'
                        : 'text-red-700'
                    }
                  >
                    {check.status === 'pass' ? 'Passed' : check.status === 'warning' ? 'Review Needed' : 'Action Required'}
                  </span>
                </td>
                <td className="py-3.5 px-4 text-slate-700 max-w-lg">{check.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 p-6">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <h3 className="text-base font-semibold text-slate-900">Unmapped Active Accounts</h3>
            <span className="font-mono text-xs text-slate-500">{unmapped.length}</span>
          </div>
          {unmapped.length === 0 ? (
            <p className="py-6 text-sm text-emerald-800">All active accounts are mapped for cross-framework reporting.</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto text-xs">
              {unmapped.map((a) => (
                <div key={a.id} className="py-2 flex items-center justify-between gap-2">
                  <span>
                    <span className="font-mono text-slate-500 mr-2">{a.code}</span>
                    <span className="text-slate-900">{a.name}</span>
                  </span>
                  <span className="text-slate-500">{a.statementCategory}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 p-6">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <h3 className="text-base font-semibold text-slate-900">Financial Statement Approvals</h3>
            <span className="font-mono text-xs text-slate-500">{approvals.length}</span>
          </div>
          {approvals.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">
              No statements signed off yet. Sign off statements directly from the Financial Reports module after reviewing validation checks.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {approvals.map((a) => (
                <div key={a.id} className="py-3">
                  <div className="font-medium text-slate-900">{a.statementTitle}</div>
                  <div className="text-slate-500 mt-0.5">
                    {a.period} · Signed off by {a.approvedBy} · {a.validationPassed ? 'Zero blocking errors' : 'Approved with open review notes'}
                  </div>
                  {a.reviewNotes && <div className="text-slate-600 mt-1">{a.reviewNotes}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
