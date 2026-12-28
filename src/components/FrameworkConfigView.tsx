import { useState } from 'react';
import { Pencil, Plus, Save, Trash2 } from 'lucide-react';
import {
  AccountingPolicySetting,
  AccountingRule,
  FrameworkConfiguration,
  Organization,
  ReportingTemplate,
  SourceType,
} from '../types/accounting';
import { FRAMEWORK_MAP, getFrameworkDisplayName } from '../data/frameworksCatalog';
import {
  deleteAccountingRule,
  deletePolicySetting,
  saveAccountingRule,
  savePolicySetting,
  updateAccountingRule,
  updateFrameworkConfiguration,
  updatePolicySetting,
} from '../lib/firestoreService';

interface Props {
  org: Organization;
  configurations: FrameworkConfiguration[];
  rules: AccountingRule[];
  policies: AccountingPolicySetting[];
  templates: ReportingTemplate[];
  onRefresh: () => Promise<void>;
}

const CONFIG_FIELDS: { key: keyof FrameworkConfiguration; label: string }[] = [
  { key: 'numberingStructure', label: 'Account Numbering Structure' },
  { key: 'statementFormat', label: 'Financial Statement Format' },
  { key: 'journalConfiguration', label: 'Journal Configuration' },
  { key: 'recognitionRules', label: 'Recognition Rules' },
  { key: 'measurementRules', label: 'Measurement Rules' },
  { key: 'depreciationPolicy', label: 'Depreciation Policies' },
  { key: 'inventoryRules', label: 'Inventory Accounting Rules' },
  { key: 'revenueRecognition', label: 'Revenue Recognition Rules' },
  { key: 'leaseAccounting', label: 'Lease Accounting Rules' },
  { key: 'provisionAccounting', label: 'Provision Accounting Rules' },
  { key: 'impairmentRules', label: 'Impairment Rules' },
  { key: 'deferredTaxPolicy', label: 'Deferred Taxation Policy' },
  { key: 'employeeBenefitsPolicy', label: 'Employee Benefits Policy' },
  { key: 'financialInstrumentsPolicy', label: 'Financial Instruments Policy' },
  { key: 'consolidationRules', label: 'Consolidation Rules' },
  { key: 'disclosureRequirements', label: 'Disclosure Requirements' },
];

export function FrameworkConfigView({
  org,
  configurations,
  rules,
  policies,
  templates,
  onRefresh,
}: Props) {
  const activeConfig =
    configurations.find((c) => c.frameworkId === org.primaryFrameworkId) || configurations[0];
  const [tab, setTab] = useState<'profile' | 'rules' | 'policies' | 'templates'>('profile');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Partial<FrameworkConfiguration>>({});
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Add / edit policy form
  const [showPolicyForm, setShowPolicyForm] = useState(false);
  const [editingPolicyId, setEditingPolicyId] = useState<string | null>(null);
  const [polArea, setPolArea] = useState('');
  const [polTreatment, setPolTreatment] = useState('');
  const [polRef, setPolRef] = useState('');
  const [polSource, setPolSource] = useState<SourceType>('internal_policy');
  const [polDisclosure, setPolDisclosure] = useState('');
  const [polVersion, setPolVersion] = useState('1.0');
  const [polEffective, setPolEffective] = useState(`${org.fiscalYear}-01-01`);

  // Add / edit rule form
  const [showRuleForm, setShowRuleForm] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleTopic, setRuleTopic] = useState('');
  const [ruleRef, setRuleRef] = useState('');
  const [ruleSummary, setRuleSummary] = useState('');
  const [rulePosting, setRulePosting] = useState('');
  const [ruleBasis, setRuleBasis] = useState('');
  const [ruleSource, setRuleSource] = useState<SourceType>('internal_policy');

  const fw = FRAMEWORK_MAP[org.primaryFrameworkId];
  const fwRules = rules.filter((r) => r.frameworkId === org.primaryFrameworkId);
  const fwPolicies = policies.filter((p) => p.frameworkId === org.primaryFrameworkId);
  const fwTemplates = templates.filter((t) => t.frameworkId === org.primaryFrameworkId);

  const handleEditStart = () => {
    setDraft(activeConfig ? { ...activeConfig } : {});
    setEditing(true);
    setFeedback(null);
  };

  const handleSaveConfig = async () => {
    if (!activeConfig) return;
    setSaving(true);
    try {
      const payload: Partial<FrameworkConfiguration> = {};
      for (const f of CONFIG_FIELDS) {
        const val = draft[f.key];
        if (typeof val === 'string') {
          const maxLen =
            f.key === 'statementFormat' || f.key === 'numberingStructure'
              ? 160
              : f.key === 'recognitionRules' ||
                f.key === 'measurementRules' ||
                f.key === 'disclosureRequirements'
              ? 600
              : 400;
          (payload as Record<string, string>)[f.key] = val.slice(0, maxLen);
        }
      }
      await updateFrameworkConfiguration(org.id, activeConfig.id, payload);
      await onRefresh();
      setEditing(false);
      setFeedback({ type: 'ok', text: 'Framework configuration profile saved to database.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save configuration.' });
    } finally {
      setSaving(false);
    }
  };

  const resetPolicyForm = () => {
    setEditingPolicyId(null);
    setPolArea('');
    setPolTreatment('');
    setPolRef('');
    setPolSource('internal_policy');
    setPolDisclosure('');
    setPolVersion('1.0');
    setPolEffective(`${org.fiscalYear}-01-01`);
    setShowPolicyForm(false);
  };

  const handleEditPolicy = (pol: AccountingPolicySetting) => {
    setEditingPolicyId(pol.id);
    setPolArea(pol.policyArea);
    setPolTreatment(pol.selectedTreatment);
    setPolRef(pol.standardRef || '');
    setPolSource(pol.sourceType);
    setPolDisclosure(pol.disclosureText || '');
    const numericVer = parseFloat(pol.version || '1.0');
    setPolVersion(Number.isFinite(numericVer) ? (numericVer + 0.1).toFixed(1) : '1.1');
    setPolEffective(pol.effectiveFrom || `${org.fiscalYear}-01-01`);
    setShowPolicyForm(true);
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!polArea.trim() || !polTreatment.trim()) return;
    setSaving(true);
    try {
      if (editingPolicyId) {
        await updatePolicySetting(org.id, editingPolicyId, {
          selectedTreatment: polTreatment,
          standardRef: polRef,
          sourceType: polSource,
          disclosureText: polDisclosure,
          effectiveFrom: polEffective,
          version: polVersion || '1.1',
        });
        setFeedback({ type: 'ok', text: `Accounting policy revised to v${polVersion || '1.1'}.` });
      } else {
        await savePolicySetting(org.id, {
          frameworkId: org.primaryFrameworkId,
          policyArea: polArea,
          selectedTreatment: polTreatment,
          standardRef: polRef || (polSource === 'internal_policy' ? 'Internal Policy' : fw.shortName),
          sourceType: polSource,
          disclosureText: polDisclosure,
          effectiveFrom: polEffective,
          version: polVersion || '1.0',
        });
        setFeedback({ type: 'ok', text: 'Accounting policy saved.' });
      }
      resetPolicyForm();
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save policy.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePolicy = async (policyId: string) => {
    setSaving(true);
    try {
      await deletePolicySetting(org.id, policyId);
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Accounting policy removed.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to remove accounting policy.' });
    } finally {
      setSaving(false);
    }
  };

  const resetRuleForm = () => {
    setEditingRuleId(null);
    setRuleTopic('');
    setRuleRef('');
    setRuleSummary('');
    setRulePosting('');
    setRuleBasis('');
    setRuleSource('internal_policy');
    setShowRuleForm(false);
  };

  const handleEditRule = (r: AccountingRule) => {
    setEditingRuleId(r.id);
    setRuleTopic(r.topic);
    setRuleRef(r.standardRef || '');
    setRuleSummary(r.ruleSummary);
    setRulePosting(r.postingBehavior || '');
    setRuleBasis(r.measurementBasis || '');
    setRuleSource(r.sourceType);
    setShowRuleForm(true);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleTopic.trim() || !ruleSummary.trim()) return;
    setSaving(true);
    try {
      if (editingRuleId) {
        await updateAccountingRule(org.id, editingRuleId, {
          standardRef: ruleRef,
          ruleSummary,
          postingBehavior: rulePosting,
          measurementBasis: ruleBasis,
          sourceType: ruleSource,
        });
        setFeedback({ type: 'ok', text: 'Posting rule updated.' });
      } else {
        await saveAccountingRule(org.id, {
          frameworkId: org.primaryFrameworkId,
          topic: ruleTopic,
          standardRef: ruleRef || fw.shortName,
          ruleSummary,
          postingBehavior: rulePosting,
          measurementBasis: ruleBasis,
          sourceType: ruleSource,
          isActive: true,
        });
        setFeedback({ type: 'ok', text: 'Custom posting rule added.' });
      }
      resetRuleForm();
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save rule.' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRule = async (rule: AccountingRule) => {
    setSaving(true);
    try {
      await updateAccountingRule(org.id, rule.id, { isActive: !rule.isActive });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update rule status.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    setSaving(true);
    try {
      await deleteAccountingRule(org.id, ruleId);
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Posting rule removed.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to remove posting rule.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500">
            Framework Configuration · {getFrameworkDisplayName(org.primaryFrameworkId, org.frameworkVariant)}
          </p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-900">
            Accounting Policies &amp; Framework Profile
          </h2>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70">
          {([
            ['profile', 'Profile'],
            ['rules', 'Posting Rules'],
            ['policies', 'Policies'],
            ['templates', 'Statement Templates'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === key ? 'bg-white text-slate-900' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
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

      {tab === 'profile' && (
        <div className="bg-white border border-slate-200 p-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-200">
            <div>
              <h3 className="text-base font-semibold text-slate-900">{fw.name} Configuration Profile</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {fw.jurisdictionScope} · {fw.currentVersion}
              </p>
            </div>
            {editing ? (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setEditing(false)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSaveConfig}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> {saving ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            ) : (
              <button
                onClick={handleEditStart}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 cursor-pointer"
              >
                Edit Profile
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200">
            {CONFIG_FIELDS.map((field) => {
              const currentVal = String(activeConfig?.[field.key] || 'Not configured');
              return (
                <div key={field.key} className="py-4 grid grid-cols-1 md:grid-cols-3 gap-2 md:gap-6">
                  <div className="text-xs font-medium text-slate-600">{field.label}</div>
                  <div className="md:col-span-2">
                    {editing ? (
                      <textarea
                        rows={2}
                        value={String(draft[field.key] ?? '')}
                        onChange={(e) => setDraft({ ...draft, [field.key]: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 focus:outline-none focus:border-emerald-900"
                      />
                    ) : (
                      <p className="text-sm text-slate-900 leading-relaxed">{currentVal}</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'rules' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center gap-3">
            <p className="text-xs text-slate-500">
              Official standard rules and organization-specific recognition or posting rules.
            </p>
            <button
              onClick={() => {
                resetRuleForm();
                setShowRuleForm(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> Add Rule
            </button>
          </div>

          {showRuleForm && (
            <form onSubmit={handleSaveRule} className="bg-white border border-slate-200 p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Topic *</label>
                <input
                  required
                  disabled={Boolean(editingRuleId)}
                  value={ruleTopic}
                  onChange={(e) => setRuleTopic(e.target.value)}
                  placeholder="e.g., Crypto Assets or Grants"
                  className="w-full px-3 py-2 text-sm border border-slate-300 disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Standard Reference</label>
                <input
                  value={ruleRef}
                  onChange={(e) => setRuleRef(e.target.value)}
                  placeholder="e.g., IAS 20 / Internal"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Source Classification</label>
                <select
                  value={ruleSource}
                  onChange={(e) => setRuleSource(e.target.value as SourceType)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 bg-white"
                >
                  <option value="internal_policy">Internal Policy</option>
                  <option value="official_standard">Official Standard</option>
                </select>
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Rule Summary *</label>
                <textarea
                  required
                  rows={2}
                  value={ruleSummary}
                  onChange={(e) => setRuleSummary(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Posting Behavior (Dr / Cr guidance)</label>
                <input
                  value={rulePosting}
                  onChange={(e) => setRulePosting(e.target.value)}
                  placeholder="e.g., Dr Bank / Cr Deferred Grant Income"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Measurement Basis</label>
                <input
                  value={ruleBasis}
                  onChange={(e) => setRuleBasis(e.target.value)}
                  placeholder="e.g., Fair value / Cost"
                  className="w-full px-3 py-2 text-sm border border-slate-300"
                />
              </div>
              <div className="md:col-span-3 flex justify-end gap-2">
                <button type="button" onClick={resetRuleForm} className="px-3 py-1.5 text-xs font-medium border border-slate-300 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-1.5 text-xs font-semibold text-white bg-emerald-900 cursor-pointer">
                  {editingRuleId ? 'Save Rule Changes' : 'Save Rule'}
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Topic</th>
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Rule Summary</th>
                  <th className="py-3 px-4">Posting Behavior</th>
                  <th className="py-3 px-4">Source / Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {fwRules.map((rule) => (
                  <tr key={rule.id} className={`hover:bg-slate-50 ${!rule.isActive ? 'opacity-55' : ''}`}>
                    <td className="py-3.5 px-4 font-medium text-slate-900 whitespace-nowrap">{rule.topic}</td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">{rule.standardRef}</td>
                    <td className="py-3.5 px-4 text-slate-700 max-w-md">{rule.ruleSummary}</td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-600">{rule.postingBehavior}</td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {rule.sourceType === 'official_standard' ? 'Official' : 'Internal'} · {rule.isActive ? 'Active' : 'Inactive'}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-2">
                      <button
                        onClick={() => handleToggleRule(rule)}
                        className="text-xs text-slate-600 hover:text-slate-900 underline cursor-pointer"
                      >
                        {rule.isActive ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        onClick={() => handleEditRule(rule)}
                        aria-label="Edit rule"
                        className="text-slate-500 hover:text-slate-900 cursor-pointer align-middle"
                      >
                        <Pencil className="w-3.5 h-3.5 inline" />
                      </button>
                      <button
                        onClick={() => handleDeleteRule(rule.id)}
                        aria-label="Delete rule"
                        className="text-slate-400 hover:text-red-700 cursor-pointer align-middle"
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

      {tab === 'policies' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <p className="text-xs text-slate-500">
              Clearly distinguishes official statutory requirements from internally configured accounting policies.
            </p>
            <button
              onClick={() => {
                resetPolicyForm();
                setShowPolicyForm(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> Add Policy
            </button>
          </div>

          {showPolicyForm && (
            <form onSubmit={handleSavePolicy} className="bg-white border border-slate-200 p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Policy Area *</label>
                <input
                  required
                  disabled={Boolean(editingPolicyId)}
                  value={polArea}
                  onChange={(e) => setPolArea(e.target.value)}
                  placeholder="e.g., Intangible Amortization"
                  className="w-full px-3 py-2 text-sm border border-slate-300 disabled:bg-slate-50 focus:outline-none focus:border-emerald-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Source Classification</label>
                <select
                  value={polSource}
                  onChange={(e) => setPolSource(e.target.value as SourceType)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 bg-white focus:outline-none focus:border-emerald-900"
                >
                  <option value="internal_policy">Internal Policy</option>
                  <option value="official_standard">Official Standard</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Version</label>
                  <input
                    value={polVersion}
                    onChange={(e) => setPolVersion(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Effective From</label>
                  <input
                    type="date"
                    value={polEffective}
                    onChange={(e) => setPolEffective(e.target.value)}
                    className="w-full px-2 py-2 text-xs font-mono border border-slate-300"
                  />
                </div>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Selected Treatment *</label>
                <input
                  required
                  value={polTreatment}
                  onChange={(e) => setPolTreatment(e.target.value)}
                  placeholder="e.g., Straight-line over 3 years"
                  className="w-full px-3 py-2 text-sm border border-slate-300 focus:outline-none focus:border-emerald-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Standard Reference</label>
                <input
                  value={polRef}
                  onChange={(e) => setPolRef(e.target.value)}
                  placeholder="e.g., IAS 38 / FRS 102 Sec 18"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 focus:outline-none focus:border-emerald-900"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Financial Statement Disclosure Note</label>
                <textarea
                  rows={2}
                  value={polDisclosure}
                  onChange={(e) => setPolDisclosure(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 focus:outline-none focus:border-emerald-900"
                />
              </div>
              <div className="md:col-span-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={resetPolicyForm}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 cursor-pointer"
                >
                  {editingPolicyId ? 'Save Revised Version' : 'Save Policy'}
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 divide-y divide-slate-200">
            {fwPolicies.map((pol) => (
              <div key={pol.id} className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-sm text-slate-900">{pol.policyArea}</div>
                  <div className="flex items-center gap-3 text-xs text-slate-500 font-mono">
                    <span>
                      {pol.sourceType === 'official_standard' ? 'Official Standard' : 'Internal Policy'} · {pol.standardRef} · v{pol.version || '1.0'}
                      {pol.effectiveFrom ? ` · eff. ${pol.effectiveFrom}` : ''}
                    </span>
                    <button
                      onClick={() => handleEditPolicy(pol)}
                      className="text-emerald-900 font-sans font-medium hover:underline cursor-pointer"
                    >
                      Revise
                    </button>
                    <button
                      onClick={() => handleDeletePolicy(pol.id)}
                      aria-label="Delete policy"
                      className="text-slate-400 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="mt-1.5 text-sm text-slate-800">{pol.selectedTreatment}</p>
                {pol.disclosureText && (
                  <p className="mt-1 text-xs text-slate-500 leading-relaxed">{pol.disclosureText}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'templates' && (
        <div className="bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Template Code</th>
                <th className="py-3 px-4">Statement Title</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Statutory Requirement</th>
                <th className="py-3 px-4 text-right">Note Disclosures</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {fwTemplates.map((tmpl) => (
                <tr key={tmpl.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono text-xs text-slate-600">{tmpl.formatCode}</td>
                  <td className="py-3 px-4 font-medium text-slate-900">{tmpl.title}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">{tmpl.statementType.replace(/_/g, ' ')}</td>
                  <td className="py-3 px-4 text-xs font-medium text-slate-800">
                    {tmpl.requiredByStandard ? 'Required' : 'Exempt / Optional'}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-600">
                    {tmpl.notesDisclosureCount ?? 0}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
