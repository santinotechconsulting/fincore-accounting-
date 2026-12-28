import {
  AccountClassification,
  CashFlowCategory,
  FrameworkId,
  JournalLine,
  MappingQuality,
  NormalBalance,
  SourceType,
  StatementType,
} from '../types/accounting';

export interface SeedCoaAccount {
  code: string;
  name: string;
  classification: AccountClassification;
  classLabel: string;
  statementCategory: string;
  cashFlowCategory?: CashFlowCategory;
  parentCode?: string;
  normalBalance: NormalBalance;
  isRequired: boolean;
  openingBalance?: number;
  currency?: string;
  description?: string;
}

export function inferCashFlowCategory(acc: {
  code?: string;
  name: string;
  classification: AccountClassification;
  statementCategory?: string;
  cashFlowCategory?: CashFlowCategory;
}): CashFlowCategory {
  if (acc.cashFlowCategory) return acc.cashFlowCategory;
  if (acc.classification === 'revenue' || acc.classification === 'expense') return 'operating';
  const text = `${acc.name} ${acc.statementCategory || ''}`.toLowerCase();
  if (acc.classification === 'asset') {
    if (/cash|bank|banque|caisse|trésorerie/.test(text)) return 'cash';
    if (/property|plant|building|bâtiment|matériel|equipment|intangible|logiciel|right-of-use|rou|fixed|immobilis|investment property/.test(text)) {
      return 'investing';
    }
    return 'operating';
  }
  if (acc.classification === 'equity') return 'financing';
  if (acc.classification === 'liability') {
    if (/loan|borrow|emprunt|debt|lease liab|after 1 year|> 1/.test(text)) return 'financing';
    return 'operating';
  }
  return 'none';
}

export interface SeedMapping {
  sourceAccountCode: string;
  sourceAccountName: string;
  targetFrameworkId: FrameworkId;
  targetAccountCode: string;
  targetCategory: string;
  mappingQuality: MappingQuality;
  treatmentNote: string;
  standardRef: string;
}

export interface SeedRule {
  topic: string;
  standardRef: string;
  ruleSummary: string;
  postingBehavior: string;
  measurementBasis: string;
  sourceType: SourceType;
}

export interface SeedPolicy {
  policyArea: string;
  selectedTreatment: string;
  standardRef: string;
  sourceType: SourceType;
  disclosureText: string;
  effectiveFrom: string;
  version: string;
}

export interface SeedTemplate {
  statementType: StatementType;
  title: string;
  formatCode: string;
  requiredByStandard: boolean;
  notesDisclosureCount: number;
}

export interface SeedJournal {
  entryNumber: string;
  date: string;
  period: string;
  journalCode: string;
  description: string;
  reference: string;
  treatmentTopic: string;
  status: 'draft' | 'posted' | 'approved';
  lines: JournalLine[];
}

export interface SeedAdjustment {
  entryNumber: string;
  targetFrameworkId: FrameworkId;
  period: string;
  date: string;
  differenceCategory: string;
  standardRef: string;
  explanation: string;
  supportingDocRef: string;
  status: 'draft' | 'reviewed' | 'approved';
  lines: {
    accountCode: string;
    targetCategory: string;
    statementClass: AccountClassification;
    debit: number;
    credit: number;
    narrative: string;
  }[];
}

export interface FrameworkConfigProfile {
  numberingStructure: string;
  statementFormat: string;
  journalConfiguration: string;
  recognitionRules: string;
  measurementRules: string;
  depreciationPolicy: string;
  inventoryRules: string;
  revenueRecognition: string;
  leaseAccounting: string;
  provisionAccounting: string;
  impairmentRules: string;
  consolidationRules: string;
  disclosureRequirements: string;
  deferredTaxPolicy: string;
  employeeBenefitsPolicy: string;
  financialInstrumentsPolicy: string;
}

export function getFrameworkConfigProfile(frameworkId: FrameworkId, variant: string): FrameworkConfigProfile {
  if (frameworkId === 'ohada_syscohada') {
    const isSmt = variant === 'simplified';
    return {
      numberingStructure: isSmt
        ? 'SMT Simplified Cash & Balance Coding (Classes 1–7)'
        : 'SYSCOHADA Decimal Classes 1–8 (3 to 4 digit mandatory codes)',
      statementFormat: isSmt
        ? 'SMT Simplified Bilan, Résultat & Trésorerie'
        : 'SYSCOHADA Normal Bilan, Compte de Résultat (SIG), TFT & 36 Notes Annexes',
      journalConfiguration: 'Journals: VE (Ventes), AC (Achats), BQ (Banque), CA (Caisse), OD (Opérations Diverses), PA (Paie)',
      recognitionRules: isSmt
        ? 'Simplified cash receipts/disbursements adjusted at fiscal year-end for stocks and trade balances.'
        : 'Full accrual basis under AUDCIF; strict separation of Operating (AO) and Exceptional/HAO (Class 8).',
      measurementRules: 'Historical entry cost including directly attributable purchase charges; prudence principle.',
      depreciationPolicy: 'Straight-line (linéaire) or declining balance (dégressif) aligned to economic/fiscal useful lives (28x/681).',
      inventoryRules: 'Weighted average cost (CMP) or FIFO; LIFO prohibited; impairment recorded in 39x/659.',
      revenueRecognition: 'Recognized upon transfer of ownership/delivery of goods (701) or service completion (706).',
      leaseAccounting: 'Crédit-bail capitalized when meeting AUDCIF substance criteria; simple operating rentals expensed in 622/623.',
      provisionAccounting: 'Liabilities for risks & charges recognized in Class 19 (long-term) or 499 (short-term) when probable.',
      impairmentRules: 'Dépréciations recorded separately in 29x (fixed assets), 39x (inventory), and 49x (receivables).',
      consolidationRules: 'Combined or consolidated accounts mandatory for OHADA groups exceeding statutory thresholds.',
      disclosureRequirements: isSmt
        ? 'Concise SMT equity, stock, and cash summary notes.'
        : 'Mandatory Notes Annexes aligned with Cameroon DGI DSF statutory pack.',
      deferredTaxPolicy: 'Not recognized in individual statutory SYSCOHADA accounts; recorded in consolidated or Multi-GAAP IFRS layer.',
      employeeBenefitsPolicy: 'Salaries (661) and Cameroon CNPS social charges (664) accrued monthly; retirement indemnities disclosed or provisioned.',
      financialInstrumentsPolicy: 'Recorded at nominal/historical cost; unrealized FX gains/losses tracked via Écarts de Conversion (476/477).',
    };
  }

  if (frameworkId === 'uk_gaap') {
    if (variant === 'FRS_105') {
      return {
        numberingStructure: '4-digit UK Nominal Ledger (0010 Fixed Assets to 9999 Reserves)',
        statementFormat: 'FRS 105 Abridged Micro-Entity Balance Sheet & Profit and Loss Account',
        journalConfiguration: 'Journals: SL (Sales), PL (Purchases), BK (Bank), GJ (General), PR (Payroll)',
        recognitionRules: 'Simplified micro-entity accrual accounting; strict statutory eligibility check.',
        measurementRules: 'Historical cost basis ONLY. Revaluations and fair value measurement are prohibited under FRS 105.',
        depreciationPolicy: 'Systematic depreciation over useful economic life (straight-line or reducing balance).',
        inventoryRules: 'Lower of cost and estimated selling price less costs to complete and sell.',
        revenueRecognition: 'Recognized upon transfer of risks/rewards or stage of completion (pre-2026 simplified rule).',
        leaseAccounting: 'Operating leases expensed straight-line over lease term; finance leases recognized on balance sheet.',
        provisionAccounting: 'Present obligation from past event, probable outflow, reliable estimate; no general reserves.',
        impairmentRules: 'Impairment loss recognized when carrying amount exceeds recoverable amount.',
        consolidationRules: 'Micro-entities excluded from group consolidation under FRS 105.',
        disclosureRequirements: 'Minimal Companies Act micro-entity footnotes; NO Cash Flow Statement or SOCE required.',
        deferredTaxPolicy: 'PROHIBITED under FRS 105 — micro-entities do not recognize deferred tax.',
        employeeBenefitsPolicy: 'Short-term wages and employer NIC accrued; defined benefit plans follow simplified treatment.',
        financialInstrumentsPolicy: 'Measured at cost less impairment; derivatives excluded from fair value remeasurement.',
      };
    }

    return {
      numberingStructure: '4-digit UK Nominal Ledger (0010 Fixed Assets to 9999 Reserves)',
      statementFormat:
        variant === 'FRS_102_1A'
          ? 'FRS 102 Section 1A Small Entity Balance Sheet, P&L & Notes'
          : 'FRS 102 Full Balance Sheet, P&L, Cash Flow Statement & SOCE',
      journalConfiguration: 'Journals: SL (Sales), PL (Purchases), BK (Bank), GJ (General), PR (Payroll)',
      recognitionRules: 'Full UK GAAP accrual basis aligned to FRS 102 (2024 Periodic Review amendments from Jan 2026).',
      measurementRules: 'Historical cost or permitted revaluation model for PPE; fair value for non-basic financial instruments.',
      depreciationPolicy: 'Straight-line or reducing balance reflecting pattern of consumption of economic benefits.',
      inventoryRules: 'Lower of cost and estimated selling price less costs to complete and sell (LIFO prohibited).',
      revenueRecognition: '5-step revenue model under amended FRS 102 Section 23 (transfer of control).',
      leaseAccounting: 'On-balance-sheet lessee model under amended FRS 102 Section 20 (with short-term/low-value exemptions).',
      provisionAccounting: 'Section 21 present obligation, probable outflow, reliable best estimate discounted if material.',
      impairmentRules: 'Section 27 recoverable amount test at reporting date upon impairment indicators.',
      consolidationRules: 'Section 9 line-by-line consolidation for non-exempt UK parent entities.',
      disclosureRequirements:
        variant === 'FRS_102_1A'
          ? 'Reduced Section 1A disclosures; exempt from Cash Flow Statement.'
          : 'Full Companies Act 2006 notes, accounting policies, related parties, and deferred tax rollforward.',
      deferredTaxPolicy: 'Section 29 timing difference plus approach (un-discounted at substantively enacted UK CT rates).',
      employeeBenefitsPolicy: 'Section 28 accruals, holiday pay, pension contributions, and defined benefit actuarial liabilities.',
      financialInstrumentsPolicy: 'Section 11 basic instruments at amortized cost; Section 12 other instruments at fair value through P&L.',
    };
  }

  if (frameworkId === 'uk_adopted_ifrs') {
    return {
      numberingStructure: '4-digit IFRS Element Taxonomy (1xxx Assets to 7xxx Tax/OCI)',
      statementFormat: 'UK-adopted IFRS SOFP, P&L & OCI, Cash Flow Statement, SOCE & Companies Act Notes',
      journalConfiguration: 'Journals: REV (Revenue), EXP (Expenses), CSH (Treasury), LSE (IFRS 16 Leases), ADJ (Period-End)',
      recognitionRules: 'Applies UKEB-endorsed IFRS & IAS standards with UK Companies Act 2006 statutory overlay.',
      measurementRules: 'Mixed model: historical/amortized cost, fair value (IFRS 13), and recoverable value (IAS 36).',
      depreciationPolicy: 'Component depreciation per IAS 16; annual review of useful life, residual value, and method.',
      inventoryRules: 'IAS 2 lower of cost and NRV (FIFO or weighted average; LIFO prohibited).',
      revenueRecognition: 'IFRS 15 five-step model recognizing revenue as performance obligations are satisfied.',
      leaseAccounting: 'IFRS 16 single lessee model recognizing ROU assets and discounted lease liabilities.',
      provisionAccounting: 'IAS 37 present obligation, probable outflow, discounted best estimate.',
      impairmentRules: 'IAS 36 annual goodwill/indefinite intangible test; indicator-based testing for PPE/ROU assets.',
      consolidationRules: 'IFRS 10 single control model eliminating intra-group balances and presenting NCI.',
      disclosureRequirements: 'Full IFRS disclosures plus UK Strategic Report, Directors’ Report & statutory audit fee notes.',
      deferredTaxPolicy: 'IAS 12 balance sheet temporary difference method at UK substantively enacted rates.',
      employeeBenefitsPolicy: 'IAS 19 defined contribution expense; defined benefit via Projected Unit Credit with OCI remeasurements.',
      financialInstrumentsPolicy: 'IFRS 9 classification (Amortized Cost/FVOCI/FVTPL) with forward-looking Expected Credit Losses.',
    };
  }

  if (frameworkId === 'ifrs' || frameworkId === 'ias_component') {
    const isIfrs18 = variant === 'ifrs_18_early';
    return {
      numberingStructure: '4-digit IFRS Taxonomy Codes (1xxx Assets to 7xxx Tax & OCI)',
      statementFormat: isIfrs18
        ? 'IFRS 18 P&L (Operating / Investing / Financing), SOFP, Cash Flow & SOCE'
        : 'IFRS / IAS 1 SOFP, P&L & OCI, Cash Flow Statement, SOCE & Full Notes',
      journalConfiguration: 'Journals: AR (IFRS 15), AP (Payables), TR (Treasury/IAS 21), LS (IFRS 16), GL (General/IFRS 13)',
      recognitionRules:
        frameworkId === 'ias_component'
          ? 'Core IAS standards (IAS 1–40) operating explicitly within the unified IFRS framework.'
          : 'Full IASB IFRS & IAS recognition criteria effective for the selected reporting period.',
      measurementRules: 'Historical cost, amortized cost (IFRS 9), fair value (IFRS 13), and discounted cash flows (IAS 36/37).',
      depreciationPolicy: 'IAS 16 componentized depreciation; optional revaluation model with surplus to OCI.',
      inventoryRules: 'IAS 2 lower of cost and NRV; FIFO or weighted average cost formula.',
      revenueRecognition: 'IFRS 15 five-step control transfer framework with contract asset/liability tracking.',
      leaseAccounting: 'IFRS 16 right-of-use asset and lease liability (depreciation + finance cost).',
      provisionAccounting: 'IAS 37 present obligation, probable (>50%) outflow, discounted when material.',
      impairmentRules: 'IAS 36 CGU recoverable amount testing; goodwill impairment never reversed.',
      consolidationRules: 'IFRS 10 line-by-line consolidation with uniform group policies and NCI separation.',
      disclosureRequirements: isIfrs18
        ? 'IFRS 18 mandatory subtotals, MPM reconciliations, and operating expense nature disaggregation.'
        : 'Comprehensive IAS 1 material policy disclosures, IFRS 7/13/15/16 note schedules.',
      deferredTaxPolicy: 'IAS 12 temporary difference liability method (undiscounted, enacted tax rates).',
      employeeBenefitsPolicy: 'IAS 19 short-term accruals & actuarial defined benefit obligations (remeasurements to OCI).',
      financialInstrumentsPolicy: 'IFRS 9 business model & SPPI classification plus 12-month / lifetime ECL allowances.',
    };
  }

  return {
    numberingStructure: 'Custom Organization-Defined Hierarchy (1000–6999 default)',
    statementFormat: 'Custom Balance Sheet, Income Statement & Cash Flow Statement',
    journalConfiguration: 'Journals: GJ (General), SJ (Sales), PJ (Purchases), CJ (Cash & Bank)',
    recognitionRules: 'Configurable accrual recognition policies governed by internal accounting committee.',
    measurementRules: 'Configurable historical cost or fair value measurement policies.',
    depreciationPolicy: 'Straight-line over estimated useful economic life (configurable per asset class).',
    inventoryRules: 'Weighted average cost; periodic impairment review.',
    revenueRecognition: 'Recognized upon delivery or performance completion per internal revenue policy.',
    leaseAccounting: 'Configurable operating expense or capitalized right-of-use model.',
    provisionAccounting: 'Recognize probable legal or constructive obligations based on best estimate.',
    impairmentRules: 'Annual review of carrying amounts against recoverable value.',
    consolidationRules: 'Optional group consolidation via Multi-GAAP adjustment layer.',
    disclosureRequirements: 'Organization-defined accounting policy notes separating internal policy from statutory references.',
    deferredTaxPolicy: 'Configurable per local tax authority requirements.',
    employeeBenefitsPolicy: 'Accrued payroll and statutory social contribution obligations.',
    financialInstrumentsPolicy: 'Recorded at amortized cost with periodic credit allowance review.',
  };
}

export function getSeedCoa(frameworkId: FrameworkId, currency: string): SeedCoaAccount[] {
  if (frameworkId === 'ohada_syscohada') {
    return [
      { code: '101', name: 'Capital social', classification: 'equity', classLabel: 'Class 1 · Capitaux', statementCategory: 'Capitaux propres', normalBalance: 'credit', isRequired: true, description: 'Issued share capital (OHADA 101)' },
      { code: '111', name: 'Réserve légale', classification: 'equity', classLabel: 'Class 1 · Capitaux', statementCategory: 'Capitaux propres', parentCode: '101', normalBalance: 'credit', isRequired: true, description: 'Statutory legal reserve (10% of profit)' },
      { code: '121', name: 'Report à nouveau créditeur', classification: 'equity', classLabel: 'Class 1 · Capitaux', statementCategory: 'Capitaux propres', normalBalance: 'credit', isRequired: false },
      { code: '131', name: 'Résultat net : Bénéfice', classification: 'equity', classLabel: 'Class 1 · Capitaux', statementCategory: 'Capitaux propres', normalBalance: 'credit', isRequired: true },
      { code: '162', name: 'Emprunts et dettes auprès des étab. de crédit', classification: 'liability', classLabel: 'Class 1 · Capitaux', statementCategory: 'Dettes financières', normalBalance: 'credit', isRequired: false },
      { code: '191', name: 'Provisions pour litiges et risques', classification: 'liability', classLabel: 'Class 1 · Capitaux', statementCategory: 'Provisions pour risques', normalBalance: 'credit', isRequired: false },
      { code: '213', name: 'Logiciels et sites internet', classification: 'asset', classLabel: 'Class 2 · Immobilisations', statementCategory: 'Immobilisations incorporelles', normalBalance: 'debit', isRequired: false },
      { code: '231', name: 'Bâtiments industriels et commerciaux', classification: 'asset', classLabel: 'Class 2 · Immobilisations', statementCategory: 'Immobilisations corporelles', normalBalance: 'debit', isRequired: true },
      { code: '244', name: 'Matériel et mobilier de bureau', classification: 'asset', classLabel: 'Class 2 · Immobilisations', statementCategory: 'Immobilisations corporelles', normalBalance: 'debit', isRequired: true },
      { code: '245', name: 'Matériel de transport', classification: 'asset', classLabel: 'Class 2 · Immobilisations', statementCategory: 'Immobilisations corporelles', normalBalance: 'debit', isRequired: false },
      { code: '284', name: 'Amortissements du matériel', classification: 'asset', classLabel: 'Class 2 · Immobilisations', statementCategory: 'Amortissements cumulés', parentCode: '244', normalBalance: 'credit', isRequired: true },
      { code: '311', name: 'Marchandises A', classification: 'asset', classLabel: 'Class 3 · Stocks', statementCategory: 'Actif circulant · Stocks', normalBalance: 'debit', isRequired: true },
      { code: '401', name: 'Fournisseurs, dettes en compte', classification: 'liability', classLabel: 'Class 4 · Tiers', statementCategory: 'Passif circulant', normalBalance: 'credit', isRequired: true },
      { code: '411', name: 'Clients', classification: 'asset', classLabel: 'Class 4 · Tiers', statementCategory: 'Actif circulant · Créances', normalBalance: 'debit', isRequired: true },
      { code: '422', name: 'Personnel, rémunérations dues', classification: 'liability', classLabel: 'Class 4 · Tiers', statementCategory: 'Passif circulant', normalBalance: 'credit', isRequired: true },
      { code: '431', name: 'Sécurité sociale (CNPS Cameroun)', classification: 'liability', classLabel: 'Class 4 · Tiers', statementCategory: 'Passif circulant', normalBalance: 'credit', isRequired: true },
      { code: '443', name: 'État, TVA facturée (19.25%)', classification: 'liability', classLabel: 'Class 4 · Tiers', statementCategory: 'Passif circulant · Impôts', normalBalance: 'credit', isRequired: true },
      { code: '445', name: 'État, TVA récupérable', classification: 'asset', classLabel: 'Class 4 · Tiers', statementCategory: 'Actif circulant · Créances', normalBalance: 'debit', isRequired: false },
      { code: '521', name: 'Banques locales (CEMAC)', classification: 'asset', classLabel: 'Class 5 · Trésorerie', statementCategory: 'Trésorerie - Actif', normalBalance: 'debit', isRequired: true },
      { code: '571', name: 'Caisse siège social', classification: 'asset', classLabel: 'Class 5 · Trésorerie', statementCategory: 'Trésorerie - Actif', normalBalance: 'debit', isRequired: false },
      { code: '601', name: 'Achats de marchandises', classification: 'expense', classLabel: 'Class 6 · Charges AO', statementCategory: 'Achats & Marge commerciale', normalBalance: 'debit', isRequired: true },
      { code: '622', name: 'Locations et charges locatives', classification: 'expense', classLabel: 'Class 6 · Charges AO', statementCategory: 'Services extérieurs', normalBalance: 'debit', isRequired: false },
      { code: '661', name: 'Rémunérations directes du personnel', classification: 'expense', classLabel: 'Class 6 · Charges AO', statementCategory: 'Charges de personnel', normalBalance: 'debit', isRequired: true },
      { code: '664', name: 'Charges sociales (CNPS)', classification: 'expense', classLabel: 'Class 6 · Charges AO', statementCategory: 'Charges de personnel', normalBalance: 'debit', isRequired: false },
      { code: '671', name: 'Intérêts des emprunts', classification: 'expense', classLabel: 'Class 6 · Charges AO', statementCategory: 'Charges financières', normalBalance: 'debit', isRequired: false },
      { code: '681', name: 'Dotations aux amortissements d’exploitation', classification: 'expense', classLabel: 'Class 6 · Charges AO', statementCategory: 'Dotations amortissements', normalBalance: 'debit', isRequired: true },
      { code: '701', name: 'Ventes de marchandises', classification: 'revenue', classLabel: 'Class 7 · Produits AO', statementCategory: 'Chiffre d’affaires', normalBalance: 'credit', isRequired: true },
      { code: '706', name: 'Services vendus', classification: 'revenue', classLabel: 'Class 7 · Produits AO', statementCategory: 'Chiffre d’affaires', normalBalance: 'credit', isRequired: false },
      { code: '891', name: 'Impôts sur les bénéfices de l’exercice (IS)', classification: 'expense', classLabel: 'Class 8 · HAO & Impôts', statementCategory: 'Impôts sur le résultat', normalBalance: 'debit', isRequired: true },
    ];
  }

  if (frameworkId === 'uk_gaap') {
    return [
      { code: '0010', name: 'Freehold Land and Buildings', classification: 'asset', classLabel: 'Fixed Assets', statementCategory: 'Tangible Fixed Assets', normalBalance: 'debit', isRequired: true },
      { code: '0020', name: 'Plant, Equipment & IT Hardware', classification: 'asset', classLabel: 'Fixed Assets', statementCategory: 'Tangible Fixed Assets', normalBalance: 'debit', isRequired: true },
      { code: '0021', name: 'Accumulated Depreciation — Equipment', classification: 'asset', classLabel: 'Fixed Assets', statementCategory: 'Tangible Fixed Assets', parentCode: '0020', normalBalance: 'credit', isRequired: true },
      { code: '0040', name: 'Intangible Assets — Software & Licences', classification: 'asset', classLabel: 'Fixed Assets', statementCategory: 'Intangible Assets', normalBalance: 'debit', isRequired: false },
      { code: '1001', name: 'Inventories / Stock', classification: 'asset', classLabel: 'Current Assets', statementCategory: 'Current Assets · Stock', normalBalance: 'debit', isRequired: true },
      { code: '1100', name: 'Trade Debtors Control Account', classification: 'asset', classLabel: 'Current Assets', statementCategory: 'Current Assets · Debtors', normalBalance: 'debit', isRequired: true },
      { code: '1150', name: 'Prepayments & Accrued Income', classification: 'asset', classLabel: 'Current Assets', statementCategory: 'Current Assets · Debtors', normalBalance: 'debit', isRequired: false },
      { code: '1200', name: 'Bank Current Account (GBP)', classification: 'asset', classLabel: 'Current Assets', statementCategory: 'Cash at Bank and in Hand', normalBalance: 'debit', isRequired: true },
      { code: '2100', name: 'Trade Creditors Control Account', classification: 'liability', classLabel: 'Creditors < 1 Yr', statementCategory: 'Creditors: Due Within 1 Year', normalBalance: 'credit', isRequired: true },
      { code: '2200', name: 'HMRC VAT Control Account (20%)', classification: 'liability', classLabel: 'Creditors < 1 Yr', statementCategory: 'Creditors: Due Within 1 Year', normalBalance: 'credit', isRequired: true },
      { code: '2210', name: 'PAYE / NIC Payable', classification: 'liability', classLabel: 'Creditors < 1 Yr', statementCategory: 'Creditors: Due Within 1 Year', normalBalance: 'credit', isRequired: true },
      { code: '2220', name: 'Corporation Tax Liability', classification: 'liability', classLabel: 'Creditors < 1 Yr', statementCategory: 'Creditors: Due Within 1 Year', normalBalance: 'credit', isRequired: true },
      { code: '2300', name: 'Bank Loan (Due > 1 Year)', classification: 'liability', classLabel: 'Creditors > 1 Yr', statementCategory: 'Creditors: Due After 1 Year', normalBalance: 'credit', isRequired: false },
      { code: '2400', name: 'Deferred Tax Liability (FRS 102 only)', classification: 'liability', classLabel: 'Provisions', statementCategory: 'Provisions for Liabilities', normalBalance: 'credit', isRequired: false, description: 'Not permitted under FRS 105 micro-entity regime.' },
      { code: '3000', name: 'Called Up Share Capital', classification: 'equity', classLabel: 'Capital & Reserves', statementCategory: 'Share Capital', normalBalance: 'credit', isRequired: true },
      { code: '3200', name: 'Profit and Loss Reserves', classification: 'equity', classLabel: 'Capital & Reserves', statementCategory: 'Retained Earnings', normalBalance: 'credit', isRequired: true },
      { code: '4000', name: 'Turnover — Goods & Contracts', classification: 'revenue', classLabel: 'Turnover', statementCategory: 'Turnover', normalBalance: 'credit', isRequired: true },
      { code: '4010', name: 'Turnover — Advisory & Services', classification: 'revenue', classLabel: 'Turnover', statementCategory: 'Turnover', normalBalance: 'credit', isRequired: false },
      { code: '5000', name: 'Cost of Sales — Materials & Purchases', classification: 'expense', classLabel: 'Cost of Sales', statementCategory: 'Cost of Sales', normalBalance: 'debit', isRequired: true },
      { code: '7000', name: 'Gross Wages & Employer NIC', classification: 'expense', classLabel: 'Admin Expenses', statementCategory: 'Administrative Expenses', normalBalance: 'debit', isRequired: true },
      { code: '7100', name: 'Rent, Rates & Premises', classification: 'expense', classLabel: 'Admin Expenses', statementCategory: 'Administrative Expenses', normalBalance: 'debit', isRequired: false },
      { code: '7600', name: 'Accountancy & Audit Fees', classification: 'expense', classLabel: 'Admin Expenses', statementCategory: 'Administrative Expenses', normalBalance: 'debit', isRequired: false },
      { code: '8000', name: 'Depreciation Charge', classification: 'expense', classLabel: 'Admin Expenses', statementCategory: 'Administrative Expenses', normalBalance: 'debit', isRequired: true },
      { code: '8200', name: 'Loan Interest Payable', classification: 'expense', classLabel: 'Finance Costs', statementCategory: 'Interest Payable & Similar', normalBalance: 'debit', isRequired: false },
      { code: '8900', name: 'UK Corporation Tax Charge', classification: 'expense', classLabel: 'Taxation', statementCategory: 'Tax on Profit', normalBalance: 'debit', isRequired: true },
    ];
  }

  if (frameworkId === 'ifrs' || frameworkId === 'uk_adopted_ifrs' || frameworkId === 'ias_component') {
    return [
      { code: '1100', name: 'Property, Plant and Equipment (IAS 16)', classification: 'asset', classLabel: 'Non-Current Assets', statementCategory: 'Non-Current Assets', normalBalance: 'debit', isRequired: true },
      { code: '1110', name: 'Accumulated Depreciation — PPE', classification: 'asset', classLabel: 'Non-Current Assets', statementCategory: 'Non-Current Assets', parentCode: '1100', normalBalance: 'credit', isRequired: true },
      { code: '1200', name: 'Right-of-Use Assets (IFRS 16)', classification: 'asset', classLabel: 'Non-Current Assets', statementCategory: 'Non-Current Assets', normalBalance: 'debit', isRequired: true },
      { code: '1300', name: 'Intangible Assets (IAS 38)', classification: 'asset', classLabel: 'Non-Current Assets', statementCategory: 'Non-Current Assets', normalBalance: 'debit', isRequired: false },
      { code: '1400', name: 'Deferred Tax Assets (IAS 12)', classification: 'asset', classLabel: 'Non-Current Assets', statementCategory: 'Non-Current Assets', normalBalance: 'debit', isRequired: false },
      { code: '1500', name: 'Inventories (IAS 2)', classification: 'asset', classLabel: 'Current Assets', statementCategory: 'Current Assets', normalBalance: 'debit', isRequired: true },
      { code: '1600', name: 'Trade & Other Receivables (IFRS 9)', classification: 'asset', classLabel: 'Current Assets', statementCategory: 'Current Assets', normalBalance: 'debit', isRequired: true },
      { code: '1610', name: 'Allowance for Expected Credit Losses', classification: 'asset', classLabel: 'Current Assets', statementCategory: 'Current Assets', parentCode: '1600', normalBalance: 'credit', isRequired: true },
      { code: '1800', name: 'Cash and Cash Equivalents (IAS 7)', classification: 'asset', classLabel: 'Current Assets', statementCategory: 'Current Assets', normalBalance: 'debit', isRequired: true },
      { code: '2100', name: 'Long-Term Borrowings (IFRS 9)', classification: 'liability', classLabel: 'Non-Current Liabilities', statementCategory: 'Non-Current Liabilities', normalBalance: 'credit', isRequired: false },
      { code: '2200', name: 'Lease Liabilities — Non-Current (IFRS 16)', classification: 'liability', classLabel: 'Non-Current Liabilities', statementCategory: 'Non-Current Liabilities', normalBalance: 'credit', isRequired: true },
      { code: '2300', name: 'Deferred Tax Liabilities (IAS 12)', classification: 'liability', classLabel: 'Non-Current Liabilities', statementCategory: 'Non-Current Liabilities', normalBalance: 'credit', isRequired: true },
      { code: '2400', name: 'Provisions (IAS 37)', classification: 'liability', classLabel: 'Non-Current Liabilities', statementCategory: 'Non-Current Liabilities', normalBalance: 'credit', isRequired: false },
      { code: '2500', name: 'Trade and Other Payables', classification: 'liability', classLabel: 'Current Liabilities', statementCategory: 'Current Liabilities', normalBalance: 'credit', isRequired: true },
      { code: '2550', name: 'Contract Liabilities (IFRS 15)', classification: 'liability', classLabel: 'Current Liabilities', statementCategory: 'Current Liabilities', normalBalance: 'credit', isRequired: false },
      { code: '2600', name: 'Current Tax Liabilities (IAS 12)', classification: 'liability', classLabel: 'Current Liabilities', statementCategory: 'Current Liabilities', normalBalance: 'credit', isRequired: true },
      { code: '3100', name: 'Share Capital', classification: 'equity', classLabel: 'Equity', statementCategory: 'Share Capital', normalBalance: 'credit', isRequired: true },
      { code: '3200', name: 'Retained Earnings', classification: 'equity', classLabel: 'Equity', statementCategory: 'Retained Earnings', normalBalance: 'credit', isRequired: true },
      { code: '3300', name: 'Other Comprehensive Income Reserve', classification: 'equity', classLabel: 'Equity', statementCategory: 'Other Reserves', normalBalance: 'credit', isRequired: false },
      { code: '4100', name: 'Revenue from Contracts (IFRS 15)', classification: 'revenue', classLabel: 'Operating Income', statementCategory: 'Operating Category', normalBalance: 'credit', isRequired: true },
      { code: '4200', name: 'Investment & Interest Income', classification: 'revenue', classLabel: 'Investing Income', statementCategory: 'Investing Category', normalBalance: 'credit', isRequired: false },
      { code: '5100', name: 'Cost of Sales (IAS 2)', classification: 'expense', classLabel: 'Operating Expense', statementCategory: 'Operating Category', normalBalance: 'debit', isRequired: true },
      { code: '5200', name: 'Employee Benefit Expense (IAS 19)', classification: 'expense', classLabel: 'Operating Expense', statementCategory: 'Operating Category', normalBalance: 'debit', isRequired: true },
      { code: '5300', name: 'Depreciation & ROU Amortization', classification: 'expense', classLabel: 'Operating Expense', statementCategory: 'Operating Category', normalBalance: 'debit', isRequired: true },
      { code: '5400', name: 'Administrative & General Expenses', classification: 'expense', classLabel: 'Operating Expense', statementCategory: 'Operating Category', normalBalance: 'debit', isRequired: false },
      { code: '6100', name: 'Finance Costs & Lease Interest', classification: 'expense', classLabel: 'Financing Expense', statementCategory: 'Financing Category', normalBalance: 'debit', isRequired: true },
      { code: '7100', name: 'Income Tax Expense (IAS 12)', classification: 'expense', classLabel: 'Income Tax', statementCategory: 'Income Taxes', normalBalance: 'debit', isRequired: true },
    ];
  }

  return [
    { code: '1000', name: 'Cash & Bank Accounts', classification: 'asset', classLabel: 'Assets', statementCategory: 'Current Assets', normalBalance: 'debit', isRequired: true, currency },
    { code: '1100', name: 'Accounts Receivable', classification: 'asset', classLabel: 'Assets', statementCategory: 'Current Assets', normalBalance: 'debit', isRequired: true, currency },
    { code: '1200', name: 'Inventory', classification: 'asset', classLabel: 'Assets', statementCategory: 'Current Assets', normalBalance: 'debit', isRequired: false, currency },
    { code: '1500', name: 'Fixed Assets', classification: 'asset', classLabel: 'Assets', statementCategory: 'Non-Current Assets', normalBalance: 'debit', isRequired: true, currency },
    { code: '1510', name: 'Accumulated Depreciation', classification: 'asset', classLabel: 'Assets', statementCategory: 'Non-Current Assets', parentCode: '1500', normalBalance: 'credit', isRequired: true, currency },
    { code: '2000', name: 'Accounts Payable', classification: 'liability', classLabel: 'Liabilities', statementCategory: 'Current Liabilities', normalBalance: 'credit', isRequired: true, currency },
    { code: '2500', name: 'Long-Term Debt', classification: 'liability', classLabel: 'Liabilities', statementCategory: 'Non-Current Liabilities', normalBalance: 'credit', isRequired: false, currency },
    { code: '3000', name: 'Share Capital / Equity', classification: 'equity', classLabel: 'Equity', statementCategory: 'Equity', normalBalance: 'credit', isRequired: true, currency },
    { code: '3100', name: 'Retained Earnings', classification: 'equity', classLabel: 'Equity', statementCategory: 'Equity', normalBalance: 'credit', isRequired: true, currency },
    { code: '4000', name: 'Primary Revenue', classification: 'revenue', classLabel: 'Revenue', statementCategory: 'Operating Revenue', normalBalance: 'credit', isRequired: true, currency },
    { code: '5000', name: 'Cost of Goods & Services', classification: 'expense', classLabel: 'Expenses', statementCategory: 'Operating Expenses', normalBalance: 'debit', isRequired: true, currency },
    { code: '5200', name: 'Salaries & Benefits', classification: 'expense', classLabel: 'Expenses', statementCategory: 'Operating Expenses', normalBalance: 'debit', isRequired: true, currency },
    { code: '5400', name: 'Depreciation Expense', classification: 'expense', classLabel: 'Expenses', statementCategory: 'Operating Expenses', normalBalance: 'debit', isRequired: true, currency },
    { code: '5900', name: 'Tax Expense', classification: 'expense', classLabel: 'Expenses', statementCategory: 'Taxation', normalBalance: 'debit', isRequired: false, currency },
  ];
}

export function getSeedMappings(frameworkId: FrameworkId): SeedMapping[] {
  if (frameworkId === 'ohada_syscohada') {
    return [
      { sourceAccountCode: '101', sourceAccountName: 'Capital social', targetFrameworkId: 'ifrs', targetAccountCode: '3100', targetCategory: 'Equity — Share Capital', mappingQuality: 'exact', treatmentNote: 'Direct equivalent under IAS 1 / IFRS equity classification.', standardRef: 'IAS 1 / IAS 32' },
      { sourceAccountCode: '231', sourceAccountName: 'Bâtiments industriels et commerciaux', targetFrameworkId: 'ifrs', targetAccountCode: '1100', targetCategory: 'Non-Current Assets — PPE', mappingQuality: 'partial', treatmentNote: 'Verify useful lives, residual value, and componentization differences under IAS 16.', standardRef: 'IAS 16' },
      { sourceAccountCode: '411', sourceAccountName: 'Clients', targetFrameworkId: 'ifrs', targetAccountCode: '1600', targetCategory: 'Current Assets — Trade Receivables', mappingQuality: 'recognition_difference', treatmentNote: 'IFRS 9 requires forward-looking Expected Credit Loss (ECL) allowance adjustment.', standardRef: 'IFRS 9' },
      { sourceAccountCode: '622', sourceAccountName: 'Locations et charges locatives', targetFrameworkId: 'ifrs', targetAccountCode: '1200', targetCategory: 'ROU Asset / Lease Liability Bridge', mappingQuality: 'recognition_difference', treatmentNote: 'Operating leases expensed in OHADA must be capitalized on balance sheet under IFRS 16.', standardRef: 'IFRS 16' },
      { sourceAccountCode: '701', sourceAccountName: 'Ventes de marchandises', targetFrameworkId: 'ifrs', targetAccountCode: '4100', targetCategory: 'Operating Revenue — Contracts', mappingQuality: 'partial', treatmentNote: 'Confirm performance obligations and variable consideration timing per IFRS 15.', standardRef: 'IFRS 15' },
      { sourceAccountCode: '521', sourceAccountName: 'Banques locales (CEMAC)', targetFrameworkId: 'ifrs', targetAccountCode: '1800', targetCategory: 'Cash and Cash Equivalents', mappingQuality: 'exact', treatmentNote: 'Direct mapping to IAS 7 cash equivalents.', standardRef: 'IAS 7' },
      { sourceAccountCode: '101', sourceAccountName: 'Capital social', targetFrameworkId: 'uk_gaap', targetAccountCode: '3000', targetCategory: 'Called Up Share Capital', mappingQuality: 'exact', treatmentNote: 'Equivalent nominal classification under UK Companies Act 2006.', standardRef: 'FRS 102 Sec 4' },
    ];
  }
  if (frameworkId === 'uk_gaap') {
    return [
      { sourceAccountCode: '0020', sourceAccountName: 'Plant, Equipment & IT Hardware', targetFrameworkId: 'ifrs', targetAccountCode: '1100', targetCategory: 'Non-Current Assets — PPE', mappingQuality: 'partial', treatmentNote: 'Review component depreciation and impairment indicator differences.', standardRef: 'IAS 16' },
      { sourceAccountCode: '1100', sourceAccountName: 'Trade Debtors Control Account', targetFrameworkId: 'ifrs', targetAccountCode: '1600', targetCategory: 'Current Assets — Trade Receivables', mappingQuality: 'recognition_difference', treatmentNote: 'FRS 102 incurred-loss differs from IFRS 9 forward-looking ECL.', standardRef: 'IFRS 9' },
      { sourceAccountCode: '2400', sourceAccountName: 'Deferred Tax Liability', targetFrameworkId: 'ifrs', targetAccountCode: '2300', targetCategory: 'Non-Current Liabilities — DTL', mappingQuality: 'reclassification', treatmentNote: 'Timing-difference-plus (FRS 102 Sec 29) vs temporary-difference method (IAS 12).', standardRef: 'IAS 12' },
      { sourceAccountCode: '4000', sourceAccountName: 'Turnover — Goods & Contracts', targetFrameworkId: 'ifrs', targetAccountCode: '4100', targetCategory: 'Revenue from Contracts', mappingQuality: 'exact', treatmentNote: 'Aligned with 5-step model under FRS 102 (2024 review) and IFRS 15.', standardRef: 'IFRS 15' },
      { sourceAccountCode: '1200', sourceAccountName: 'Bank Current Account (GBP)', targetFrameworkId: 'ohada_syscohada', targetAccountCode: '521', targetCategory: 'Trésorerie - Actif (Banques)', mappingQuality: 'exact', treatmentNote: 'Direct equivalent cash balance mapping.', standardRef: 'SYSCOHADA Cl. 5' },
    ];
  }
  return [
    { sourceAccountCode: '1100', sourceAccountName: 'Property, Plant and Equipment', targetFrameworkId: 'ohada_syscohada', targetAccountCode: '244', targetCategory: 'Immobilisations corporelles', mappingQuality: 'partial', treatmentNote: 'Reconcile IFRS componentization with statutory OHADA useful lives.', standardRef: 'AUDCIF / IAS 16' },
    { sourceAccountCode: '1200', sourceAccountName: 'Right-of-Use Assets', targetFrameworkId: 'ohada_syscohada', targetAccountCode: '622', targetCategory: 'Locations et charges locatives', mappingQuality: 'recognition_difference', treatmentNote: 'Remove ROU capitalization when reporting back to local statutory operating lease basis.', standardRef: 'IFRS 16' },
    { sourceAccountCode: '1800', sourceAccountName: 'Cash and Cash Equivalents', targetFrameworkId: 'uk_gaap', targetAccountCode: '1200', targetCategory: 'Cash at Bank and in Hand', mappingQuality: 'exact', treatmentNote: 'Direct cash equivalent mapping.', standardRef: 'FRS 102 Sec 7' },
    { sourceAccountCode: '4100', sourceAccountName: 'Revenue from Contracts', targetFrameworkId: 'uk_gaap', targetAccountCode: '4000', targetCategory: 'Turnover', mappingQuality: 'exact', treatmentNote: 'Aligned revenue recognition under IFRS 15 / FRS 102 Sec 23.', standardRef: 'IFRS 15' },
  ];
}

export function getSeedRules(frameworkId: FrameworkId, variant: string): SeedRule[] {
  if (frameworkId === 'ohada_syscohada') {
    return [
      { topic: 'Depreciation', standardRef: 'AUDCIF Art. 45', ruleSummary: 'Straight-line or declining method allocated to 681 / 28x. Useful lives follow economic consumption and Cameroon fiscal schedules.', postingBehavior: 'Dr 681 Dotations / Cr 284 Amortissements', measurementBasis: 'Historical cost', sourceType: 'official_standard' },
      { topic: 'Leases', standardRef: 'SYSCOHADA Crédit-Bail', ruleSummary: 'Simple operating leases expensed directly to 622; finance leases meeting substance criteria capitalized as fixed asset.', postingBehavior: 'Dr 622 Locations / Cr 401 or 521', measurementBasis: 'Invoice rent amount', sourceType: 'official_standard' },
      { topic: 'Taxation & TVA', standardRef: 'Cameroon DGI CGI', ruleSummary: 'Output VAT (19.25% incl. CAC) credited to 443; deductible input VAT debited to 445. Corporate tax IS charged in 891.', postingBehavior: 'Dr 411 / Cr 701 + Cr 443', measurementBasis: 'Statutory invoice tax rate', sourceType: 'official_standard' },
      { topic: 'Year-End Closing', standardRef: 'SYSCOHADA Ch. IV', ruleSummary: 'Classes 6, 7, and 8 close into Net Result (131/139). 10% allocated to Legal Reserve (111) where required.', postingBehavior: 'Dr 7xx / Cr 6xx / Cr 131', measurementBasis: 'Accrual closing balance', sourceType: 'official_standard' },
    ];
  }
  if (frameworkId === 'uk_gaap') {
    if (variant === 'FRS_105') {
      return [
        { topic: 'Deferred Tax Restriction', standardRef: 'FRS 105 Sec 24', ruleSummary: 'Deferred tax MUST NOT be recognized under the FRS 105 micro-entities regime.', postingBehavior: 'Block deferred tax postings; current CT only to 8900/2220', measurementBasis: 'Current tax payable', sourceType: 'official_standard' },
        { topic: 'Asset Valuation Limit', standardRef: 'FRS 105 Sec 12', ruleSummary: 'Historical cost only; upward asset revaluations and fair value gains are prohibited.', postingBehavior: 'Cost less depreciation to 8000 / 0021', measurementBasis: 'Historical cost only', sourceType: 'official_standard' },
        { topic: 'Operating Leases', standardRef: 'FRS 105 Sec 15', ruleSummary: 'Operating leases stay off balance sheet and are expensed straight-line to P&L.', postingBehavior: 'Dr 7100 Rent / Cr 2100 or 1200', measurementBasis: 'Straight-line lease cost', sourceType: 'official_standard' },
      ];
    }
    return [
      { topic: 'Revenue Recognition', standardRef: 'FRS 102 Sec 23', ruleSummary: 'Five-step revenue recognition model aligned with 2024 Periodic Review amendments.', postingBehavior: 'Dr 1100 Trade Debtors / Cr 4000 Turnover + Cr 2200 VAT', measurementBasis: 'Transaction price allocated', sourceType: 'official_standard' },
      { topic: 'Deferred Taxation', standardRef: 'FRS 102 Sec 29', ruleSummary: 'Timing difference plus approach recognized on capital allowance and loss timing differences.', postingBehavior: 'Dr 8900 Tax Charge / Cr 2400 Deferred Tax', measurementBasis: 'Undiscounted enacted rate', sourceType: 'official_standard' },
      { topic: 'Lease Capitalization', standardRef: 'FRS 102 Sec 20', ruleSummary: 'On-balance-sheet lessee recognition for leases exceeding 12 months (effective Jan 2026 review).', postingBehavior: 'Dr ROU Asset / Cr Lease Liability', measurementBasis: 'Present value of lease payments', sourceType: 'official_standard' },
      { topic: 'Depreciation', standardRef: 'FRS 102 Sec 17', ruleSummary: 'Systematic depreciation over useful economic life; residual value reviewed when indicators arise.', postingBehavior: 'Dr 8000 / Cr 0021', measurementBasis: 'Historical cost or revaluation', sourceType: 'official_standard' },
    ];
  }
  return [
    { topic: 'Revenue Recognition', standardRef: 'IFRS 15', ruleSummary: 'Recognize revenue as distinct performance obligations are satisfied by transferring control.', postingBehavior: 'Dr 1600 Receivables / Cr 4100 Revenue', measurementBasis: 'Allocated transaction price', sourceType: 'official_standard' },
    { topic: 'Lease Accounting', standardRef: 'IFRS 16', ruleSummary: 'Single lessee model recognizing Right-of-Use asset depreciation and lease liability finance cost.', postingBehavior: 'Dr 1200 ROU Asset / Cr 2200 Lease Liability', measurementBasis: 'Discounted PV at IBR', sourceType: 'official_standard' },
    { topic: 'Expected Credit Loss', standardRef: 'IFRS 9', ruleSummary: 'Forward-looking 12-month or lifetime ECL impairment allowance against trade receivables.', postingBehavior: 'Dr 5400 Admin / Cr 1610 ECL Allowance', measurementBasis: 'Probability-weighted ECL', sourceType: 'official_standard' },
    { topic: 'Deferred Income Tax', standardRef: 'IAS 12', ruleSummary: 'Balance sheet temporary difference liability method comparing carrying value vs tax base.', postingBehavior: 'Dr 7100 Tax Expense / Cr 2300 DTL', measurementBasis: 'Undiscounted enacted tax rate', sourceType: 'official_standard' },
  ];
}

export function getSeedPolicies(frameworkId: FrameworkId, variant: string): SeedPolicy[] {
  const effectiveFrom = new Date().getFullYear() + '-01-01';
  if (frameworkId === 'ohada_syscohada') {
    return [
      { policyArea: 'Inventory Valuation', selectedTreatment: 'Weighted Average Cost (CMP)', standardRef: 'AUDCIF Art. 44', sourceType: 'official_standard', disclosureText: 'Stocks are valued at weighted average acquisition cost and impaired where net realizable value falls below cost.', effectiveFrom, version: '1.0' },
      { policyArea: 'Capitalization Threshold', selectedTreatment: 'Assets above 500,000 XAF capitalized; below expensed directly', standardRef: 'Internal Policy', sourceType: 'internal_policy', disclosureText: 'Management threshold established for operational materiality while preserving statutory asset registers.', effectiveFrom, version: '1.0' },
      { policyArea: 'Depreciation Method', selectedTreatment: 'Straight-line (Linéaire) over useful life', standardRef: 'AUDCIF Art. 45', sourceType: 'official_standard', disclosureText: 'Fixed assets depreciated straight-line: Buildings 20 yrs, Office Equipment 5 yrs, Vehicles 4 yrs.', effectiveFrom, version: '1.0' },
    ];
  }
  if (frameworkId === 'uk_gaap') {
    return [
      { policyArea: 'Depreciation Basis', selectedTreatment: 'Straight-line monthly accrual', standardRef: variant === 'FRS_105' ? 'FRS 105 Sec 12' : 'FRS 102 Sec 17', sourceType: 'official_standard', disclosureText: 'Equipment depreciated at 20% straight-line; Freehold buildings depreciated at 2% straight-line.', effectiveFrom, version: '1.0' },
      { policyArea: 'Accounting Regime', selectedTreatment: variant === 'FRS_105' ? 'Micro-entity historical cost only' : variant === 'FRS_102_1A' ? 'Small entity reduced disclosures (1A)' : 'Full FRS 102 accrual & deferred tax', standardRef: variant, sourceType: 'official_standard', disclosureText: 'Prepared in compliance with UK Companies Act 2006 statutory eligibility criteria.', effectiveFrom, version: '1.0' },
      { policyArea: 'Bad Debt Review Policy', selectedTreatment: '90+ days overdue 50% review; 180+ days 100% provision', standardRef: 'Internal Policy', sourceType: 'internal_policy', disclosureText: 'Internal credit control review supplementary to statutory impairment triggers.', effectiveFrom, version: '1.0' },
    ];
  }
  return [
    { policyArea: 'Statement Presentation', selectedTreatment: variant === 'ifrs_18_early' ? 'IFRS 18 Operating/Investing/Financing Categories' : 'IAS 1 Nature/Function Presentation', standardRef: variant === 'ifrs_18_early' ? 'IFRS 18' : 'IAS 1', sourceType: 'official_standard', disclosureText: 'Financial statements distinguish operating, investing, and financing results consistently across comparative periods.', effectiveFrom, version: '1.0' },
    { policyArea: 'Lease Exemptions', selectedTreatment: 'Short-term (<12 mo) & low-value (<$5,000) expensed', standardRef: 'IFRS 16.5', sourceType: 'official_standard', disclosureText: 'Elects practical expedient to expense short-term and low-value leases straight-line.', effectiveFrom, version: '1.0' },
    { policyArea: 'Materiality Threshold', selectedTreatment: 'Internal materiality threshold of 1% of pre-tax income', standardRef: 'Internal Policy', sourceType: 'internal_policy', disclosureText: 'Internal reporting materiality policy approved by Audit & Finance Committee.', effectiveFrom, version: '1.0' },
  ];
}

export function getSeedTemplates(frameworkId: FrameworkId, variant: string): SeedTemplate[] {
  if (frameworkId === 'ohada_syscohada') {
    const isSmt = variant === 'simplified';
    return [
      { statementType: 'trial_balance', title: 'Balance Générale des Comptes (6 colonnes)', formatCode: 'OHADA-BG6', requiredByStandard: true, notesDisclosureCount: 0 },
      { statementType: 'balance_sheet', title: isSmt ? 'Bilan SMT' : 'Bilan — Actif & Passif (Système Normal)', formatCode: isSmt ? 'SYS-SMT-B' : 'SYS-N-BIL', requiredByStandard: true, notesDisclosureCount: 12 },
      { statementType: 'income_statement', title: isSmt ? 'Compte de Résultat SMT' : 'Compte de Résultat & SIG', formatCode: isSmt ? 'SYS-SMT-R' : 'SYS-N-CR', requiredByStandard: true, notesDisclosureCount: 8 },
      { statementType: 'cash_flow', title: 'Tableau des Flux de Trésorerie (TFT)', formatCode: 'SYS-N-TFT', requiredByStandard: !isSmt, notesDisclosureCount: 4 },
      { statementType: 'notes', title: 'Notes Annexes (DSF)', formatCode: 'SYS-N-NA', requiredByStandard: true, notesDisclosureCount: isSmt ? 6 : 36 },
    ];
  }
  if (frameworkId === 'uk_gaap') {
    const isMicro = variant === 'FRS_105';
    const isSmall = variant === 'FRS_102_1A';
    return [
      { statementType: 'trial_balance', title: 'Extended Trial Balance (UK Nominal)', formatCode: 'UK-TB', requiredByStandard: true, notesDisclosureCount: 0 },
      { statementType: 'balance_sheet', title: isMicro ? 'Micro-Entity Balance Sheet' : 'Statutory Balance Sheet', formatCode: isMicro ? 'FRS105-BS' : 'FRS102-BS', requiredByStandard: true, notesDisclosureCount: isMicro ? 2 : 14 },
      { statementType: 'income_statement', title: isMicro ? 'Micro-Entity Profit & Loss Account' : 'Profit and Loss Account', formatCode: isMicro ? 'FRS105-PL' : 'FRS102-PL', requiredByStandard: true, notesDisclosureCount: isMicro ? 0 : 8 },
      { statementType: 'cash_flow', title: 'Statement of Cash Flows (Sec 7)', formatCode: 'FRS102-CF', requiredByStandard: !isMicro && !isSmall, notesDisclosureCount: 3 },
      { statementType: 'changes_in_equity', title: 'Statement of Changes in Equity', formatCode: 'FRS102-SOCE', requiredByStandard: !isMicro && !isSmall, notesDisclosureCount: 2 },
      { statementType: 'notes', title: 'Notes to the Financial Statements', formatCode: isMicro ? 'FRS105-NT' : 'FRS102-NT', requiredByStandard: true, notesDisclosureCount: isMicro ? 3 : isSmall ? 10 : 24 },
    ];
  }
  return [
    { statementType: 'trial_balance', title: 'IFRS Trial Balance', formatCode: 'IFRS-TB', requiredByStandard: true, notesDisclosureCount: 0 },
    { statementType: 'balance_sheet', title: 'Statement of Financial Position', formatCode: 'IAS1-SOFP', requiredByStandard: true, notesDisclosureCount: 16 },
    { statementType: 'income_statement', title: variant === 'ifrs_18_early' ? 'Statement of Profit or Loss (IFRS 18)' : 'Statement of Profit or Loss & OCI', formatCode: variant === 'ifrs_18_early' ? 'IFRS18-PL' : 'IAS1-PL', requiredByStandard: true, notesDisclosureCount: 10 },
    { statementType: 'cash_flow', title: 'Statement of Cash Flows (IAS 7)', formatCode: 'IAS7-SCF', requiredByStandard: true, notesDisclosureCount: 5 },
    { statementType: 'changes_in_equity', title: 'Statement of Changes in Equity', formatCode: 'IAS1-SOCE', requiredByStandard: true, notesDisclosureCount: 4 },
    { statementType: 'notes', title: 'IFRS Notes & Policy Disclosures', formatCode: 'IFRS-NT', requiredByStandard: true, notesDisclosureCount: 32 },
  ];
}

export function getSampleJournals(frameworkId: FrameworkId, fiscalYear: string): SeedJournal[] {
  const y = fiscalYear.slice(0, 4) || '2026';
  if (frameworkId === 'ohada_syscohada') {
    return [
      {
        entryNumber: `OD-${y}-001`,
        date: `${y}-01-05`,
        period: `${y}-01`,
        journalCode: 'OD',
        description: 'Capital social libéré et dépôt bancaire initial',
        reference: 'STAT-001',
        treatmentTopic: 'Opening Capital',
        status: 'approved',
        lines: [
          { accountCode: '521', accountName: 'Banques locales (CEMAC)', debit: 85000000, credit: 0, memo: 'Initial deposit' },
          { accountCode: '101', accountName: 'Capital social', debit: 0, credit: 85000000, memo: 'Share capital' },
        ],
      },
      {
        entryNumber: `AC-${y}-002`,
        date: `${y}-01-18`,
        period: `${y}-01`,
        journalCode: 'AC',
        description: 'Acquisition matériel informatique et mobilier de bureau',
        reference: 'FAC-2026-14',
        treatmentTopic: 'Fixed Assets',
        status: 'posted',
        lines: [
          { accountCode: '244', accountName: 'Matériel et mobilier de bureau', debit: 22000000, credit: 0, memo: 'Equipment cost' },
          { accountCode: '445', accountName: 'État, TVA récupérable', debit: 4235000, credit: 0, memo: 'TVA 19.25%' },
          { accountCode: '521', accountName: 'Banques locales (CEMAC)', debit: 0, credit: 26235000, memo: 'Bank settlement' },
        ],
      },
      {
        entryNumber: `AC-${y}-003`,
        date: `${y}-02-04`,
        period: `${y}-02`,
        journalCode: 'AC',
        description: 'Achats de marchandises pour revente',
        reference: 'FAC-SUP-88',
        treatmentTopic: 'Inventory',
        status: 'posted',
        lines: [
          { accountCode: '601', accountName: 'Achats de marchandises', debit: 34000000, credit: 0, memo: 'Merchandise' },
          { accountCode: '401', accountName: 'Fournisseurs, dettes en compte', debit: 0, credit: 34000000, memo: 'Supplier credit' },
        ],
      },
      {
        entryNumber: `VE-${y}-004`,
        date: `${y}-03-12`,
        period: `${y}-03`,
        journalCode: 'VE',
        description: 'Ventes trimestrielles de marchandises (HT + TVA 19.25%)',
        reference: 'VTE-2026-019',
        treatmentTopic: 'Revenue',
        status: 'posted',
        lines: [
          { accountCode: '411', accountName: 'Clients', debit: 71550000, credit: 0, memo: 'Customer invoice' },
          { accountCode: '701', accountName: 'Ventes de marchandises', debit: 0, credit: 60000000, memo: 'Net sales' },
          { accountCode: '443', accountName: 'État, TVA facturée (19.25%)', debit: 0, credit: 11550000, memo: 'VAT output' },
        ],
      },
      {
        entryNumber: `BQ-${y}-005`,
        date: `${y}-03-20`,
        period: `${y}-03`,
        journalCode: 'BQ',
        description: 'Encaissement client partiel et loyer bureaux',
        reference: 'VIR-3091',
        treatmentTopic: 'Leases',
        status: 'posted',
        lines: [
          { accountCode: '521', accountName: 'Banques locales (CEMAC)', debit: 42000000, credit: 0, memo: 'Receipt' },
          { accountCode: '411', accountName: 'Clients', debit: 0, credit: 42000000, memo: 'Settled AR' },
          { accountCode: '622', accountName: 'Locations et charges locatives', debit: 6000000, credit: 0, memo: 'Office lease rent' },
          { accountCode: '521', accountName: 'Banques locales (CEMAC)', debit: 0, credit: 6000000, memo: 'Rent payment' },
        ],
      },
      {
        entryNumber: `PA-${y}-006`,
        date: `${y}-03-28`,
        period: `${y}-03`,
        journalCode: 'PA',
        description: 'Centralisation paie mensuelle et cotisations CNPS',
        reference: 'PAIE-03',
        treatmentTopic: 'Employee Benefits',
        status: 'posted',
        lines: [
          { accountCode: '661', accountName: 'Rémunérations directes du personnel', debit: 9500000, credit: 0, memo: 'Gross salaries' },
          { accountCode: '664', accountName: 'Charges sociales (CNPS)', debit: 1650000, credit: 0, memo: 'Employer CNPS' },
          { accountCode: '422', accountName: 'Personnel, rémunérations dues', debit: 0, credit: 9500000, memo: 'Net & payroll liab' },
          { accountCode: '431', accountName: 'Sécurité sociale (CNPS Cameroun)', debit: 0, credit: 1650000, memo: 'CNPS payable' },
        ],
      },
      {
        entryNumber: `OD-${y}-007`,
        date: `${y}-03-31`,
        period: `${y}-03`,
        journalCode: 'OD',
        description: 'Dotation amortissement matériel et impôt IS estimé',
        reference: 'CLO-Q1',
        treatmentTopic: 'Depreciation',
        status: 'posted',
        lines: [
          { accountCode: '681', accountName: 'Dotations aux amortissements d’exploitation', debit: 1100000, credit: 0, memo: 'Quarterly dep' },
          { accountCode: '284', accountName: 'Amortissements du matériel', debit: 0, credit: 1100000, memo: 'Accumulated dep' },
        ],
      },
    ];
  }

  if (frameworkId === 'uk_gaap') {
    return [
      {
        entryNumber: `GJ-${y}-001`,
        date: `${y}-01-05`,
        period: `${y}-01`,
        journalCode: 'GJ',
        description: 'Initial share capital issued and bank funding',
        reference: 'SH-001',
        treatmentTopic: 'Opening Capital',
        status: 'approved',
        lines: [
          { accountCode: '1200', accountName: 'Bank Current Account (GBP)', debit: 180000, credit: 0, memo: 'Share issue' },
          { accountCode: '3000', accountName: 'Called Up Share Capital', debit: 0, credit: 180000, memo: 'Ordinary shares' },
        ],
      },
      {
        entryNumber: `PL-${y}-002`,
        date: `${y}-01-20`,
        period: `${y}-01`,
        journalCode: 'PL',
        description: 'Acquisition of office IT & commercial equipment',
        reference: 'INV-UK-104',
        treatmentTopic: 'Fixed Assets',
        status: 'posted',
        lines: [
          { accountCode: '0020', accountName: 'Plant, Equipment & IT Hardware', debit: 48000, credit: 0, memo: 'Capex addition' },
          { accountCode: '1200', accountName: 'Bank Current Account (GBP)', debit: 0, credit: 48000, memo: 'Bank payment' },
        ],
      },
      {
        entryNumber: `SL-${y}-003`,
        date: `${y}-02-14`,
        period: `${y}-02`,
        journalCode: 'SL',
        description: 'Client billing — Q1 advisory & product sales',
        reference: 'SLS-2026-011',
        treatmentTopic: 'Revenue',
        status: 'posted',
        lines: [
          { accountCode: '1100', accountName: 'Trade Debtors Control Account', debit: 144000, credit: 0, memo: 'Gross invoice' },
          { accountCode: '4000', accountName: 'Turnover — Goods & Contracts', debit: 0, credit: 120000, memo: 'Net turnover' },
          { accountCode: '2200', accountName: 'HMRC VAT Control Account (20%)', debit: 0, credit: 24000, memo: 'Output VAT' },
        ],
      },
      {
        entryNumber: `PL-${y}-004`,
        date: `${y}-03-01`,
        period: `${y}-03`,
        journalCode: 'PL',
        description: 'Direct cost of sales & premises rent',
        reference: 'PUR-890',
        treatmentTopic: 'Inventory',
        status: 'posted',
        lines: [
          { accountCode: '5000', accountName: 'Cost of Sales — Materials & Purchases', debit: 42000, credit: 0, memo: 'Direct materials' },
          { accountCode: '7100', accountName: 'Rent, Rates & Premises', debit: 14000, credit: 0, memo: 'Premises rent' },
          { accountCode: '2100', accountName: 'Trade Creditors Control Account', debit: 0, credit: 56000, memo: 'Payables' },
        ],
      },
      {
        entryNumber: `PR-${y}-005`,
        date: `${y}-03-28`,
        period: `${y}-03`,
        journalCode: 'PR',
        description: 'Quarterly wages, employer NIC & depreciation',
        reference: 'PRL-Q1',
        treatmentTopic: 'Depreciation',
        status: 'posted',
        lines: [
          { accountCode: '7000', accountName: 'Gross Wages & Employer NIC', debit: 28000, credit: 0, memo: 'Payroll cost' },
          { accountCode: '2210', accountName: 'PAYE / NIC Payable', debit: 0, credit: 8000, memo: 'HMRC PAYE' },
          { accountCode: '1200', accountName: 'Bank Current Account (GBP)', debit: 0, credit: 20000, memo: 'Net salaries' },
          { accountCode: '8000', accountName: 'Depreciation Charge', debit: 2400, credit: 0, memo: 'Q1 dep 20% SL' },
          { accountCode: '0021', accountName: 'Accumulated Depreciation — Equipment', debit: 0, credit: 2400, memo: 'Accum dep' },
        ],
      },
    ];
  }

  return [
    {
      entryNumber: `GL-${y}-001`,
      date: `${y}-01-05`,
      period: `${y}-01`,
      journalCode: 'GL',
      description: 'Issued share capital funding into cash & equivalents',
      reference: 'CAP-01',
      treatmentTopic: 'Opening Capital',
      status: 'approved',
      lines: [
        { accountCode: '1800', accountName: 'Cash and Cash Equivalents (IAS 7)', debit: 450000, credit: 0, memo: 'Capital contribution' },
        { accountCode: '3100', accountName: 'Share Capital', debit: 0, credit: 450000, memo: 'Equity issuance' },
      ],
    },
    {
      entryNumber: `LS-${y}-002`,
      date: `${y}-01-15`,
      period: `${y}-01`,
      journalCode: 'LS',
      description: 'IFRS 16 right-of-use asset & lease liability recognition',
      reference: 'LSE-2026-01',
      treatmentTopic: 'Leases',
      status: 'posted',
      lines: [
        { accountCode: '1200', accountName: 'Right-of-Use Assets (IFRS 16)', debit: 120000, credit: 0, memo: 'PV lease payments' },
        { accountCode: '2200', accountName: 'Lease Liabilities — Non-Current (IFRS 16)', debit: 0, credit: 120000, memo: 'Lease obligation' },
      ],
    },
    {
      entryNumber: `AR-${y}-003`,
      date: `${y}-02-20`,
      period: `${y}-02`,
      journalCode: 'AR',
      description: 'IFRS 15 contract revenue recognized on control transfer',
      reference: 'CON-440',
      treatmentTopic: 'Revenue',
      status: 'posted',
      lines: [
        { accountCode: '1600', accountName: 'Trade & Other Receivables (IFRS 9)', debit: 260000, credit: 0, memo: 'Customer invoice' },
        { accountCode: '4100', accountName: 'Revenue from Contracts (IFRS 15)', debit: 0, credit: 260000, memo: 'Satisfied PO' },
      ],
    },
    {
      entryNumber: `AP-${y}-004`,
      date: `${y}-03-10`,
      period: `${y}-03`,
      journalCode: 'AP',
      description: 'Cost of sales, employee benefits & expected credit loss',
      reference: 'OPS-Q1',
      treatmentTopic: 'Impairment',
      status: 'posted',
      lines: [
        { accountCode: '5100', accountName: 'Cost of Sales (IAS 2)', debit: 95000, credit: 0, memo: 'Direct costs' },
        { accountCode: '5200', accountName: 'Employee Benefit Expense (IAS 19)', debit: 58000, credit: 0, memo: 'Salaries' },
        { accountCode: '5300', accountName: 'Depreciation & ROU Amortization', debit: 10000, credit: 0, memo: 'ROU amort' },
        { accountCode: '5400', accountName: 'Administrative & General Expenses', debit: 4200, credit: 0, memo: 'IFRS 9 ECL' },
        { accountCode: '2500', accountName: 'Trade and Other Payables', debit: 0, credit: 153000, memo: 'Payables' },
        { accountCode: '1110', accountName: 'Accumulated Depreciation — PPE', debit: 0, credit: 10000, memo: 'Accum amort' },
        { accountCode: '1610', accountName: 'Allowance for Expected Credit Losses', debit: 0, credit: 4200, memo: 'ECL reserve' },
      ],
    },
    {
      entryNumber: `TR-${y}-005`,
      date: `${y}-03-31`,
      period: `${y}-03`,
      journalCode: 'TR',
      description: 'Lease interest finance cost & investment income',
      reference: 'FIN-Q1',
      treatmentTopic: 'Finance Costs',
      status: 'posted',
      lines: [
        { accountCode: '6100', accountName: 'Finance Costs & Lease Interest', debit: 3600, credit: 0, memo: 'IFRS 16 interest' },
        { accountCode: '1800', accountName: 'Cash and Cash Equivalents (IAS 7)', debit: 0, credit: 3600, memo: 'Cash paid' },
      ],
    },
  ];
}

export function getSampleGaapAdjustments(frameworkId: FrameworkId, fiscalYear: string): SeedAdjustment[] {
  const y = fiscalYear.slice(0, 4) || '2026';
  if (frameworkId === 'ohada_syscohada') {
    return [
      {
        entryNumber: `ADJ-IFRS-${y}-01`,
        targetFrameworkId: 'ifrs',
        period: `${y}-03`,
        date: `${y}-03-31`,
        differenceCategory: 'Lease Capitalization',
        standardRef: 'IFRS 16',
        explanation: 'Capitalize 5-year office lease expensed under OHADA account 622 into Right-of-Use asset and discounted lease liability; reclassify rent expense to amortization and interest.',
        supportingDocRef: 'LEASE-SCHED-2026-01',
        status: 'reviewed',
        lines: [
          { accountCode: '1200', targetCategory: 'Right-of-Use Assets (IFRS 16)', statementClass: 'asset', debit: 24000000, credit: 0, narrative: 'Initial PV capitalization' },
          { accountCode: '2200', targetCategory: 'Lease Liabilities (IFRS 16)', statementClass: 'liability', debit: 0, credit: 24000000, narrative: 'Discounted liability' },
          { accountCode: '5300', targetCategory: 'Depreciation & ROU Amortization', statementClass: 'expense', debit: 1200000, credit: 0, narrative: 'Q1 ROU amortization' },
          { accountCode: '6100', targetCategory: 'Finance Costs & Lease Interest', statementClass: 'expense', debit: 360000, credit: 0, narrative: 'Q1 finance charge' },
          { accountCode: '622', targetCategory: 'Locations et charges locatives', statementClass: 'expense', debit: 0, credit: 1560000, narrative: 'Reverse operating rent' },
        ],
      },
      {
        entryNumber: `ADJ-IFRS-${y}-02`,
        targetFrameworkId: 'ifrs',
        period: `${y}-03`,
        date: `${y}-03-31`,
        differenceCategory: 'Expected Credit Loss',
        standardRef: 'IFRS 9',
        explanation: 'Recognize forward-looking 12-month Expected Credit Loss (ECL) allowance on trade receivables balance (411) for IFRS group reporting.',
        supportingDocRef: 'ECL-MATRIX-Q1',
        status: 'draft',
        lines: [
          { accountCode: '5400', targetCategory: 'Impairment Loss on Receivables (IFRS 9)', statementClass: 'expense', debit: 1450000, credit: 0, narrative: 'ECL charge to P&L' },
          { accountCode: '1610', targetCategory: 'Allowance for Expected Credit Losses', statementClass: 'asset', debit: 0, credit: 1450000, narrative: 'Contra receivable' },
        ],
      },
    ];
  }
  if (frameworkId === 'uk_gaap') {
    return [
      {
        entryNumber: `ADJ-IFRS-${y}-01`,
        targetFrameworkId: 'ifrs',
        period: `${y}-03`,
        date: `${y}-03-31`,
        differenceCategory: 'Expected Credit Loss',
        standardRef: 'IFRS 9',
        explanation: 'Bridge from FRS 102 incurred-loss impairment to IFRS 9 forward-looking expected credit loss model.',
        supportingDocRef: 'UK-IFRS9-BRIDGE-Q1',
        status: 'reviewed',
        lines: [
          { accountCode: '5400', targetCategory: 'Impairment Loss on Receivables (IFRS 9)', statementClass: 'expense', debit: 3200, credit: 0, narrative: 'Incremental ECL' },
          { accountCode: '1610', targetCategory: 'Allowance for Expected Credit Losses', statementClass: 'asset', debit: 0, credit: 3200, narrative: 'Contra asset' },
        ],
      },
    ];
  }
  return [
    {
      entryNumber: `ADJ-OHADA-${y}-01`,
      targetFrameworkId: 'ohada_syscohada',
      period: `${y}-03`,
      date: `${y}-03-31`,
      differenceCategory: 'Lease Derecognition',
      standardRef: 'IFRS 16 -> AUDCIF',
      explanation: 'Adjust IFRS 16 Right-of-Use amortization & interest back to statutory operating rent presentation.',
      supportingDocRef: 'STAT-BRIDGE-Q1',
      status: 'draft',
      lines: [
        { accountCode: '622', targetCategory: 'Locations et charges locatives', statementClass: 'expense', debit: 13600, credit: 0, narrative: 'Statutory rent' },
        { accountCode: '5300', targetCategory: 'Depreciation & ROU Amortization', statementClass: 'expense', debit: 0, credit: 10000, narrative: 'Reverse ROU amort' },
        { accountCode: '6100', targetCategory: 'Finance Costs & Lease Interest', statementClass: 'expense', debit: 0, credit: 3600, narrative: 'Reverse interest' },
      ],
    },
  ];
}
