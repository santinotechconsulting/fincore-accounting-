import { useState } from 'react';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { ACCOUNTING_FRAMEWORKS, FRAMEWORK_MAP } from '../data/frameworksCatalog';
import { FrameworkId, Organization } from '../types/accounting';
import { createOrganizationWithFramework } from '../lib/firestoreService';

interface Props {
  onCreated: (org: Organization) => void;
  onCancel?: () => void;
  isFirstOrg?: boolean;
}

export function OnboardingWizard({ onCreated, onCancel, isFirstOrg }: Props) {
  const [step, setStep] = useState<1 | 2>(1);
  const [frameworkId, setFrameworkId] = useState<FrameworkId>('ohada_syscohada');
  const [variant, setVariant] = useState<string>('normal');

  const selectedFw = FRAMEWORK_MAP[frameworkId];

  const [name, setName] = useState('');
  const [legalForm, setLegalForm] = useState('SARL / Ltd');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [country, setCountry] = useState(selectedFw.defaultCountry);
  const [regulatoryJurisdiction, setRegulatoryJurisdiction] = useState(selectedFw.defaultJurisdiction);
  const [functionalCurrency, setFunctionalCurrency] = useState(selectedFw.defaultCurrency);
  const [presentationCurrency, setPresentationCurrency] = useState(selectedFw.defaultCurrency);
  const [fiscalYear, setFiscalYear] = useState('2026');
  const [fiscalYearStart, setFiscalYearStart] = useState('2026-01-01');
  const [fiscalYearEnd, setFiscalYearEnd] = useState('2026-12-31');
  const [reportingPeriod, setReportingPeriod] = useState('Annual (12 Months)');
  const [taxRegime, setTaxRegime] = useState(selectedFw.defaultTaxRegime);
  const [statementFormat, setStatementFormat] = useState(selectedFw.defaultStatementFormat);
  const [coaTemplate, setCoaTemplate] = useState(selectedFw.defaultCoaTemplate);
  const [earlyAdoptIfrs18, setEarlyAdoptIfrs18] = useState(false);
  const [includeSampleData, setIncludeSampleData] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSelectFramework = (id: FrameworkId) => {
    setFrameworkId(id);
    const fw = FRAMEWORK_MAP[id];
    setVariant(fw.variants[0]?.id || 'standard');
    setCountry(fw.defaultCountry);
    setRegulatoryJurisdiction(fw.defaultJurisdiction);
    setFunctionalCurrency(fw.defaultCurrency);
    setPresentationCurrency(fw.defaultCurrency);
    setTaxRegime(fw.defaultTaxRegime);
    setStatementFormat(fw.defaultStatementFormat);
    setCoaTemplate(fw.defaultCoaTemplate);
    setEarlyAdoptIfrs18(false);
    setLegalForm(id === 'ohada_syscohada' ? 'SARL / SA' : id === 'uk_gaap' ? 'Private Limited (Ltd)' : 'Limited Company / Group');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Please enter a valid organization name (at least 2 characters).');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const org = await createOrganizationWithFramework({
        name: name.trim(),
        legalForm,
        registrationNumber,
        country,
        regulatoryJurisdiction,
        functionalCurrency,
        presentationCurrency,
        fiscalYear,
        fiscalYearStart,
        fiscalYearEnd,
        reportingPeriod,
        taxRegime,
        statementFormat,
        coaTemplate,
        primaryFrameworkId: frameworkId,
        frameworkVariant: variant,
        earlyAdoptIfrs18: earlyAdoptIfrs18 || variant === 'ifrs_18_early',
        includeSampleData,
      });
      onCreated(org);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save organization configuration.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 py-10 px-6 lg:px-10">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-center justify-between gap-4 pb-6 border-b border-slate-200">
          <div>
            <p className="text-xs font-medium text-emerald-900">
              {isFirstOrg ? 'Initial Company Registration' : 'New Organization Setup'} · Step {step} of 2
            </p>
            <h1 className="mt-1 text-2xl lg:text-3xl font-semibold text-slate-900">
              {step === 1 ? 'Select Primary Accounting Framework' : 'Configure Entity & Reporting Parameters'}
            </h1>
          </div>
          {onCancel && !isFirstOrg && (
            <button
              onClick={onCancel}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
          )}
        </div>

        {step === 1 ? (
          <div className="mt-8 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {ACCOUNTING_FRAMEWORKS.map((fw) => {
                const isSelected = frameworkId === fw.id;
                return (
                  <button
                    key={fw.id}
                    type="button"
                    onClick={() => handleSelectFramework(fw.id)}
                    className={`text-left p-6 border transition-colors cursor-pointer flex flex-col justify-between ${
                      isSelected
                        ? 'bg-emerald-50/60 border-emerald-900'
                        : 'bg-white border-slate-200 hover:border-slate-400'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs text-slate-500">{fw.code}</span>
                        <span className="text-xs font-medium text-emerald-900">
                          {isSelected ? 'Selected' : fw.defaultCurrency}
                        </span>
                      </div>
                      <h2 className="mt-2 text-lg font-semibold text-slate-900">{fw.name}</h2>
                      <p className="mt-2 text-sm text-slate-600 leading-relaxed">{fw.description}</p>
                      <div className="mt-4 pt-3 border-t border-slate-200/80 text-xs text-slate-500 space-y-1">
                        <div>Jurisdiction: <span className="text-slate-700">{fw.jurisdictionScope}</span></div>
                        <div>Version: <span className="font-mono text-slate-700">{fw.currentVersion}</span></div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Regime / Variant Selector */}
            <div className="bg-white border border-slate-200 p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-200">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    {selectedFw.name} — Applicable Regime
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Select the exact statutory tier so FinCore loads the appropriate rules, formats, and validation controls.
                  </p>
                </div>
                {frameworkId === 'ias_component' && (
                  <span className="text-xs font-medium text-amber-800">
                    Operates inside parent IFRS framework
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
                {selectedFw.variants.map((v) => {
                  const active = variant === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setVariant(v.id)}
                      className={`text-left p-4 border transition-colors cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-900 border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold">{v.label}</span>
                        {active && <Check className="w-4 h-4 shrink-0" />}
                      </div>
                      <p className={`mt-2 text-xs leading-relaxed ${active ? 'text-slate-300' : 'text-slate-600'}`}>
                        {v.description}
                      </p>
                    </button>
                  );
                })}
              </div>

              {(frameworkId === 'ifrs' || frameworkId === 'ias_component' || frameworkId === 'uk_adopted_ifrs') && (
                <label className="mt-4 pt-4 border-t border-slate-200 flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={earlyAdoptIfrs18 || variant === 'ifrs_18_early'}
                    onChange={(e) => setEarlyAdoptIfrs18(e.target.checked)}
                    className="mt-0.5 accent-emerald-900"
                  />
                  <span className="text-xs text-slate-700 leading-relaxed">
                    <strong>Early-adopt IFRS 18 presentation categories</strong> (mandatory for annual periods beginning on or after 1 January 2027). Organizes Profit or Loss into Operating, Investing, and Financing categories.
                  </span>
                </label>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-emerald-900 hover:bg-emerald-800 transition-colors cursor-pointer"
              >
                Continue to Entity Details
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-8 bg-white border border-slate-200 p-6 lg:p-8 space-y-6">
            <div className="pb-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-sm">
              <div>
                <span className="text-slate-500">Selected Framework: </span>
                <span className="font-semibold text-slate-900">{selectedFw.name}</span>
                <span className="text-slate-400 mx-2">·</span>
                <span className="text-emerald-900 font-medium">
                  {selectedFw.variants.find((v) => v.id === variant)?.label || variant}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Change framework
              </button>
            </div>

            {error && (
              <div className="p-3 bg-red-50 border border-red-200 text-sm text-red-800 break-words">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Organization / Legal Entity Name *</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={frameworkId === 'ohada_syscohada' ? 'e.g., Société Camerounaise de Distribution SARL' : 'e.g., Meridian Holdings Ltd'}
                  className="w-full px-3 py-2 text-sm border border-slate-300 focus:outline-none focus:border-emerald-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Legal Form</label>
                <input
                  value={legalForm}
                  onChange={(e) => setLegalForm(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 focus:outline-none focus:border-emerald-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  {frameworkId === 'ohada_syscohada' ? 'RCCM / NIU Registration' : 'Company Registration No.'}
                </label>
                <input
                  value={registrationNumber}
                  onChange={(e) => setRegistrationNumber(e.target.value)}
                  placeholder={frameworkId === 'ohada_syscohada' ? 'RC/DLA/2026/B/1042' : '12849201'}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 focus:outline-none focus:border-emerald-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Country of Operation</label>
                <select
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 bg-white focus:outline-none focus:border-emerald-900"
                >
                  <option value="Cameroon">Cameroon</option>
                  <option value="United Kingdom">United Kingdom</option>
                  <option value="Côte d'Ivoire">Côte d'Ivoire</option>
                  <option value="Senegal">Senegal</option>
                  <option value="Gabon">Gabon</option>
                  <option value="France">France</option>
                  <option value="United States">United States</option>
                  <option value="International">International / Multi-Jurisdiction</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Regulatory Jurisdiction</label>
                <input
                  value={regulatoryJurisdiction}
                  onChange={(e) => setRegulatoryJurisdiction(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 focus:outline-none focus:border-emerald-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Functional Currency</label>
                <select
                  value={functionalCurrency}
                  onChange={(e) => setFunctionalCurrency(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 bg-white focus:outline-none focus:border-emerald-900"
                >
                  <option value="XAF">XAF — Central African CFA Franc</option>
                  <option value="XOF">XOF — West African CFA Franc</option>
                  <option value="GBP">GBP — British Pound Sterling</option>
                  <option value="EUR">EUR — Euro</option>
                  <option value="USD">USD — US Dollar</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Presentation Currency</label>
                <select
                  value={presentationCurrency}
                  onChange={(e) => setPresentationCurrency(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 bg-white focus:outline-none focus:border-emerald-900"
                >
                  <option value="XAF">XAF — Central African CFA Franc</option>
                  <option value="XOF">XOF — West African CFA Franc</option>
                  <option value="GBP">GBP — British Pound Sterling</option>
                  <option value="EUR">EUR — Euro</option>
                  <option value="USD">USD — US Dollar</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Fiscal Year</label>
                <input
                  value={fiscalYear}
                  onChange={(e) => setFiscalYear(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 focus:outline-none focus:border-emerald-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Financial Reporting Period</label>
                <select
                  value={reportingPeriod}
                  onChange={(e) => setReportingPeriod(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 bg-white focus:outline-none focus:border-emerald-900"
                >
                  <option>Annual (12 Months)</option>
                  <option>Quarterly + Annual</option>
                  <option>Monthly + Annual</option>
                  <option>Interim Half-Year</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Period Start Date</label>
                <input
                  type="date"
                  value={fiscalYearStart}
                  onChange={(e) => setFiscalYearStart(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 focus:outline-none focus:border-emerald-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Period End Date</label>
                <input
                  type="date"
                  value={fiscalYearEnd}
                  onChange={(e) => setFiscalYearEnd(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 focus:outline-none focus:border-emerald-900"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Tax Regime</label>
                <input
                  value={taxRegime}
                  onChange={(e) => setTaxRegime(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 focus:outline-none focus:border-emerald-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Financial Statement Format</label>
                <input
                  value={statementFormat}
                  onChange={(e) => setStatementFormat(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 focus:outline-none focus:border-emerald-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Chart of Accounts Template</label>
                <input
                  value={coaTemplate}
                  onChange={(e) => setCoaTemplate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 focus:outline-none focus:border-emerald-900"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSampleData}
                  onChange={(e) => setIncludeSampleData(e.target.checked)}
                  className="mt-0.5 accent-emerald-900"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  <strong>Seed illustrative balanced opening transactions &amp; Multi-GAAP sample adjustments</strong> for this framework so Trial Balance, Financial Statements, Cash Flow, and Reconciliation views are populated immediately. Uncheck to start with an empty ledger.
                </span>
              </label>
            </div>

            <div className="flex items-center justify-between pt-4 border-t border-slate-200">
              <p className="text-xs text-slate-500">
                Auto-provisions Chart of Accounts, accounting rules, policies, mappings, and reporting templates in Firestore.
              </p>
              <button
                type="submit"
                disabled={submitting}
                className="px-6 py-2.5 text-sm font-semibold text-white bg-emerald-900 hover:bg-emerald-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                {submitting ? 'Provisioning Environment…' : 'Create Organization'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
