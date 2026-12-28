import { AccountingFramework, FrameworkId } from '../types/accounting';

export const ACCOUNTING_FRAMEWORKS: AccountingFramework[] = [
  {
    id: 'ohada_syscohada',
    code: 'OPTION A',
    name: 'OHADA / SYSCOHADA',
    shortName: 'SYSCOHADA',
    description:
      'For organizations operating in Cameroon and other OHADA member states under the Uniform Act relating to Accounting Law and Financial Information (AUDCIF).',
    jurisdictionScope: 'Cameroon & 17 OHADA member states (CEMAC / UEMOA)',
    issuingBody: 'OHADA — Organization for the Harmonization of Business Law in Africa',
    isParentFramework: true,
    currentVersion: 'SYSCOHADA Révisé (2017)',
    variants: [
      {
        id: 'normal',
        label: 'Système Normal',
        description:
          'Full reporting suite (Bilan, Compte de Résultat, TFT, Notes Annexes) for medium and large enterprises.',
      },
      {
        id: 'simplified',
        label: 'Système Minimal de Trésorerie (SMT)',
        description:
          'Simplified cash-basis reporting regime permitted for eligible micro and very small enterprises.',
      },
    ],
    defaultCurrency: 'XAF',
    defaultTaxRegime: 'Cameroon DGI — Régime Réel (TVA 19.25% / IS 33%)',
    defaultStatementFormat: 'SYSCOHADA Bilan, Compte de Résultat, TFT & Notes Annexes',
    defaultCoaTemplate: 'SYSCOHADA Plan Comptable Général (Classes 1–8)',
    defaultCountry: 'Cameroon',
    defaultJurisdiction: 'OHADA / DGI Cameroon',
    numberingStructure: 'Classes 1–8 decimal coding (3 to 4 digit statutory accounts)',
    journalCodes: [
      { code: 'VE', name: 'Journal des Ventes' },
      { code: 'AC', name: 'Journal des Achats' },
      { code: 'BQ', name: 'Journal de Banque' },
      { code: 'CA', name: 'Journal de Caisse' },
      { code: 'OD', name: 'Opérations Diverses' },
      { code: 'PA', name: 'Journal de Paie' },
    ],
    keyHighlights: [
      'Classes 1–5 balance sheet accounts, 6–7 operating, 8 HAO',
      'Intermediate management balances (Marge, VA, EBE, Résultat Net)',
      'Cameroon statutory TVA (443/445), CNPS social charges & IS (891)',
      'Explicit closing procedure transferring Classes 6–8 to Result (13x)',
    ],
    isCatalog: true,
  },
  {
    id: 'uk_gaap',
    code: 'OPTION B',
    name: 'UK GAAP (FRS 102 / FRS 105)',
    shortName: 'UK GAAP',
    description:
      'For entities operating under United Kingdom Generally Accepted Accounting Practice, clearly distinguishing FRS 102 from the FRS 105 micro-entities regime.',
    jurisdictionScope: 'United Kingdom (Companies Act 2006)',
    issuingBody: 'Financial Reporting Council (FRC)',
    isParentFramework: true,
    currentVersion: 'FRS 102 (2024 Periodic Review) / FRS 105',
    variants: [
      {
        id: 'FRS_102',
        label: 'FRS 102 (Full)',
        description:
          'Standard UK & Ireland GAAP with full notes, cash flow statement (unless exempt), deferred tax, and updated lease/revenue rules.',
      },
      {
        id: 'FRS_102_1A',
        label: 'FRS 102 (Section 1A Small)',
        description:
          'Reduced presentation and disclosure requirements for qualifying small entities under Companies Act 2006.',
      },
      {
        id: 'FRS_105',
        label: 'FRS 105 (Micro-Entities)',
        description:
          'Simplified regime: historical cost only, no deferred tax, no revaluations, no cash flow statement, abridged balance sheet & P&L.',
      },
    ],
    defaultCurrency: 'GBP',
    defaultTaxRegime: 'HMRC UK Corporation Tax & VAT (20%)',
    defaultStatementFormat: 'UK Statutory Profit & Loss Account & Balance Sheet',
    defaultCoaTemplate: 'UK GAAP Nominal Ledger (0010–9999)',
    defaultCountry: 'United Kingdom',
    defaultJurisdiction: 'Companies House / FRC UK',
    numberingStructure: '4-digit nominal account codes (0010 Fixed Assets to 9999 Reserves)',
    journalCodes: [
      { code: 'SL', name: 'Sales Ledger' },
      { code: 'PL', name: 'Purchase Ledger' },
      { code: 'BK', name: 'Bank & Treasury' },
      { code: 'GJ', name: 'General Journal' },
      { code: 'PR', name: 'Payroll Journal' },
    ],
    keyHighlights: [
      'Distinct FRS 102, FRS 102 (1A), and FRS 105 treatment controls',
      'Statutory Creditors due within / after more than one year layout',
      'FRS 105 blocks asset revaluations & deferred tax recognition',
      'Tracks FRS 102 Periodic Review 2024 changes (effective Jan 2026)',
    ],
    isCatalog: true,
  },
  {
    id: 'uk_adopted_ifrs',
    code: 'OPTION C',
    name: 'UK-adopted International Accounting Standards',
    shortName: 'UK-IFRS',
    description:
      'For UK entities required or permitted to apply UK-adopted international accounting standards endorsed by the UK Endorsement Board (UKEB).',
    jurisdictionScope: 'United Kingdom (Listed, Public Interest & Opt-in Entities)',
    issuingBody: 'UK Endorsement Board (UKEB) / Companies Act 2006',
    isParentFramework: true,
    currentVersion: 'UK-adopted IAS (2025/2026 Endorsements)',
    variants: [
      {
        id: 'standard',
        label: 'UK-adopted IFRS (Full)',
        description:
          'Endorsed IFRS & IAS standards combined with UK Companies Act 2006 statutory disclosures and directors’ reports.',
      },
      {
        id: 'early_ifrs18',
        label: 'UK-adopted IFRS (Pending IFRS 18 Tracking)',
        description:
          'Prepared for upcoming UKEB endorsement assessment of IFRS 18 presentation categories.',
      },
    ],
    defaultCurrency: 'GBP',
    defaultTaxRegime: 'HMRC UK Corporation Tax & IAS 12 Deferred Tax',
    defaultStatementFormat: 'UK-IFRS Statement of Financial Position & Comprehensive Income',
    defaultCoaTemplate: 'UK-adopted IFRS Structured CoA (1000–7999)',
    defaultCountry: 'United Kingdom',
    defaultJurisdiction: 'UKEB / FRC / Companies House',
    numberingStructure: '4-digit IFRS taxonomy codes (1xxx Assets to 7xxx Tax/OCI)',
    journalCodes: [
      { code: 'REV', name: 'Revenue & Contract Journal' },
      { code: 'EXP', name: 'Operating Expense Journal' },
      { code: 'CSH', name: 'Cash & Treasury' },
      { code: 'LSE', name: 'IFRS 16 Lease Journal' },
      { code: 'ADJ', name: 'Consolidation & Period-End' },
    ],
    keyHighlights: [
      'UKEB endorsement status distinguished from unendorsed IASB issuances',
      'UK statutory audit, strategic report & remuneration notes alignment',
      'Full IFRS 9, IFRS 15, IFRS 16 and IAS 12 deferred tax support',
      'Statement of Changes in Equity & comprehensive income split',
    ],
    isCatalog: true,
  },
  {
    id: 'ifrs',
    code: 'OPTION D',
    name: 'IFRS',
    shortName: 'IFRS',
    description:
      'For organizations applying International Financial Reporting Standards issued by the IASB, subject to applicable local adoption requirements.',
    jurisdictionScope: 'International / Group Reporting / Cross-Border Investors',
    issuingBody: 'International Accounting Standards Board (IASB)',
    isParentFramework: true,
    currentVersion: 'IFRS Standards (incl. IFRS 18 Effective Jan 2027)',
    variants: [
      {
        id: 'ifrs_full',
        label: 'Full IFRS (IAS 1 Presentation)',
        description:
          'Complete IASB IFRS + IAS suite using IAS 1 presentation for periods beginning before 1 January 2027.',
      },
      {
        id: 'ifrs_18_early',
        label: 'Full IFRS (IFRS 18 Early Adoption)',
        description:
          'Applies IFRS 18 Operating, Investing & Financing profit categories and management-defined performance measures.',
      },
    ],
    defaultCurrency: 'USD',
    defaultTaxRegime: 'IAS 12 Global Income & Deferred Tax Regime',
    defaultStatementFormat: 'IFRS Statement of Financial Position, P&L / OCI, Cash Flows & SOCE',
    defaultCoaTemplate: 'IFRS Taxonomy Chart of Accounts (1000–7999)',
    defaultCountry: 'United Kingdom',
    defaultJurisdiction: 'IASB / Local Adoption Authority',
    numberingStructure: '4-digit IFRS element coding (1xxx–7xxx with OCI tagging)',
    journalCodes: [
      { code: 'AR', name: 'IFRS 15 Revenue Journal' },
      { code: 'AP', name: 'Payables & Accruals' },
      { code: 'TR', name: 'Treasury & FX (IAS 21)' },
      { code: 'LS', name: 'Right-of-Use & Lease (IFRS 16)' },
      { code: 'GL', name: 'General & Fair Value (IFRS 13)' },
    ],
    keyHighlights: [
      'Encompasses all applicable IAS standards (IAS 1 through IAS 40)',
      'Effective-dated transition tracking for IFRS 18 (Jan 2027)',
      'Five-step IFRS 15 revenue & expected credit loss (IFRS 9)',
      'Group consolidation & Multi-GAAP bridge target support',
    ],
    isCatalog: true,
  },
  {
    id: 'ias_component',
    code: 'OPTION E',
    name: 'IAS (Component of IFRS)',
    shortName: 'IAS / IFRS',
    description:
      'Support for applicable International Accounting Standards operated explicitly as part of the unified IFRS framework — never treated as a separate or conflicting standard.',
    jurisdictionScope: 'Unified within IFRS Framework (IASB)',
    issuingBody: 'IASB (Legacy IASC Standards integrated into IFRS)',
    isParentFramework: false,
    parentFrameworkId: 'ifrs',
    currentVersion: 'IAS 1–40 (Integrated under IFRS)',
    variants: [
      {
        id: 'ias_within_ifrs',
        label: 'IAS Standards Profile within IFRS',
        description:
          'Activates IFRS engine with focused compliance tracking on core IAS standards (IAS 1, 2, 7, 8, 10, 12, 16, 19, 21, 23, 24, 36, 37, 38, 40).',
      },
    ],
    defaultCurrency: 'USD',
    defaultTaxRegime: 'IAS 12 Income & Deferred Tax',
    defaultStatementFormat: 'IFRS / IAS Presentation Suite (Operating, OCI, Cash Flow)',
    defaultCoaTemplate: 'IFRS / IAS Integrated Chart of Accounts (1000–7999)',
    defaultCountry: 'International',
    defaultJurisdiction: 'IASB (Integrated IFRS Framework)',
    numberingStructure: 'Inherits IFRS 4-digit element structure (1xxx–7xxx)',
    journalCodes: [
      { code: 'OP', name: 'Operating Journal (IAS 1/2/16)' },
      { code: 'TX', name: 'Tax & Deferred Tax (IAS 12)' },
      { code: 'FX', name: 'Foreign Currency (IAS 21)' },
      { code: 'PR', name: 'Provisions & Benefits (IAS 19/37)' },
      { code: 'IM', name: 'Impairment & Intangibles (IAS 36/38)' },
    ],
    keyHighlights: [
      'Structurally linked to parent IFRS framework to prevent conflicts',
      'Direct mapping to IAS 1, 2, 7, 8, 10, 12, 16, 19, 21, 23, 24, 36, 37, 38, 40',
      'Flags IAS 1 replacement path when IFRS 18 takes effect in 2027',
      'Supports historical & comparative restatements under IAS 8',
    ],
    isCatalog: true,
  },
  {
    id: 'custom',
    code: 'OPTION F',
    name: 'Custom Framework',
    shortName: 'Custom',
    description:
      'Allow qualified administrators and professional accountants to configure a bespoke accounting framework with custom numbering, policies, and statement layouts.',
    jurisdictionScope: 'Organization-Defined / Specialized Regulatory Regime',
    issuingBody: 'Internal Accounting Governance Committee',
    isParentFramework: true,
    currentVersion: 'Organization-Controlled v1.0',
    variants: [
      {
        id: 'bespoke',
        label: 'Custom Governance Profile',
        description:
          'Editable chart of accounts hierarchy, recognition policies, measurement rules, and statement classification.',
      },
    ],
    defaultCurrency: 'USD',
    defaultTaxRegime: 'Configurable Tax Regime',
    defaultStatementFormat: 'Custom Balance Sheet, Income Statement & Cash Flow',
    defaultCoaTemplate: 'Custom Flexible Chart of Accounts (1000–6999)',
    defaultCountry: 'Cameroon',
    defaultJurisdiction: 'Organization-Specific',
    numberingStructure: 'User-defined alphanumeric or numeric hierarchy',
    journalCodes: [
      { code: 'GJ', name: 'General Journal' },
      { code: 'SJ', name: 'Sales & Revenue' },
      { code: 'PJ', name: 'Purchases & Expenses' },
      { code: 'CJ', name: 'Cash & Bank' },
    ],
    keyHighlights: [
      'Separates internal policies from external statutory rules',
      'Supports custom parent/child accounts & bespoke classifications',
      'Full cross-framework mapping to OHADA, UK GAAP, or IFRS',
      'Audited validation checklist prior to statement approval',
    ],
    isCatalog: true,
  },
];

export const FRAMEWORK_MAP: Record<FrameworkId, AccountingFramework> = ACCOUNTING_FRAMEWORKS.reduce(
  (acc, fw) => {
    acc[fw.id] = fw;
    return acc;
  },
  {} as Record<FrameworkId, AccountingFramework>
);

export function getFrameworkDisplayName(frameworkId: string, variant?: string): string {
  const fw = FRAMEWORK_MAP[frameworkId as FrameworkId];
  if (!fw) return frameworkId;
  if (!variant) return fw.shortName;
  const v = fw.variants.find((item) => item.id === variant);
  return v ? `${fw.shortName} · ${v.label}` : fw.shortName;
}

export function getCurrencySymbol(currency: string): string {
  switch (currency) {
    case 'GBP':
      return '£';
    case 'EUR':
      return '€';
    case 'USD':
      return '$';
    case 'XAF':
    case 'XOF':
      return 'FCFA ';
    default:
      return `${currency} `;
  }
}

export function formatMoney(amount: number, currency: string): string {
  const abs = Math.abs(amount);
  const decimals = currency === 'XAF' || currency === 'XOF' ? 0 : 2;
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const sym = getCurrencySymbol(currency);
  if (amount < -0.004) return `(${sym}${formatted})`;
  return `${sym}${formatted}`;
}
