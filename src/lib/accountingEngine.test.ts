import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFinancialStatements,
  buildMultiGaapAdjustedStatements,
  buildMultiGaapReconciliation,
  buildOhadaClosingEntry,
  calculateDepreciationSchedule,
  calculateIfrs16LeaseSchedule,
  parseCsvLine,
  runComplianceValidation,
  translateFinancialStatements,
} from './accountingEngine';
import type {
  ChartOfAccount,
  GaapAdjustmentEntry,
  JournalEntry,
  Organization,
} from '../types/accounting';

const makeOrg = (overrides: Partial<Organization> = {}): Organization => ({
  id: 'org_test',
  ownerId: 'u_test',
  name: 'Test Entity Ltd',
  country: 'United Kingdom',
  regulatoryJurisdiction: 'FRC / Companies House',
  functionalCurrency: 'GBP',
  presentationCurrency: 'GBP',
  fiscalYear: '2026',
  primaryFrameworkId: 'ifrs',
  frameworkVariant: 'full_ifrs',
  onboardingComplete: true,
  ...overrides,
});

const baseAccounts: ChartOfAccount[] = [
  { id: 'a1', ownerId: 'u', frameworkId: 'ifrs', code: '1800', name: 'Cash and Bank', classification: 'asset', statementCategory: 'Current Assets', cashFlowCategory: 'cash', normalBalance: 'debit', isActive: true, isRequired: true, openingBalance: 50000, priorPeriodBalance: 40000 },
  { id: 'a2', ownerId: 'u', frameworkId: 'ifrs', code: '1600', name: 'Trade Receivables', classification: 'asset', statementCategory: 'Current Assets', cashFlowCategory: 'operating', normalBalance: 'debit', isActive: true, isRequired: true, openingBalance: 10000, priorPeriodBalance: 8000 },
  { id: 'a3', ownerId: 'u', frameworkId: 'ifrs', code: '1100', name: 'Property Plant and Equipment', classification: 'asset', statementCategory: 'Non-Current Assets', cashFlowCategory: 'investing', normalBalance: 'debit', isActive: true, isRequired: true, openingBalance: 40000, priorPeriodBalance: 45000 },
  { id: 'a4', ownerId: 'u', frameworkId: 'ifrs', code: '2500', name: 'Trade Payables', classification: 'liability', statementCategory: 'Current Liabilities', cashFlowCategory: 'operating', normalBalance: 'credit', isActive: true, isRequired: true, openingBalance: 0, priorPeriodBalance: 5000 },
  { id: 'a5', ownerId: 'u', frameworkId: 'ifrs', code: '3100', name: 'Share Capital', classification: 'equity', statementCategory: 'Equity', cashFlowCategory: 'financing', normalBalance: 'credit', isActive: true, isRequired: true, openingBalance: 100000, priorPeriodBalance: 88000 },
  { id: 'a6', ownerId: 'u', frameworkId: 'ifrs', code: '4100', name: 'Revenue', classification: 'revenue', statementCategory: 'Operating Revenue', cashFlowCategory: 'operating', normalBalance: 'credit', isActive: true, isRequired: true, openingBalance: 0 },
  { id: 'a7', ownerId: 'u', frameworkId: 'ifrs', code: '5100', name: 'Operating Expenses', classification: 'expense', statementCategory: 'Operating Expenses', cashFlowCategory: 'operating', normalBalance: 'debit', isActive: true, isRequired: true, openingBalance: 0 },
];

const baseJournals: JournalEntry[] = [
  {
    id: 'j1',
    ownerId: 'u',
    frameworkId: 'ifrs',
    entryNumber: 'GJ-2026-001',
    date: '2026-03-01',
    period: '2026-03',
    journalCode: 'GJ',
    description: 'Cash sale',
    status: 'approved',
    totalDebit: 30000,
    totalCredit: 30000,
    lines: [
      { accountCode: '1800', accountName: 'Cash and Bank', debit: 30000, credit: 0 },
      { accountCode: '4100', accountName: 'Revenue', debit: 0, credit: 30000 },
    ],
    preparedBy: 'Tester',
  },
  {
    id: 'j2',
    ownerId: 'u',
    frameworkId: 'ifrs',
    entryNumber: 'GJ-2026-002',
    date: '2026-03-15',
    period: '2026-03',
    journalCode: 'GJ',
    description: 'Pay operating expenses',
    status: 'posted',
    totalDebit: 10000,
    totalCredit: 10000,
    lines: [
      { accountCode: '5100', accountName: 'Operating Expenses', debit: 10000, credit: 0 },
      { accountCode: '1800', accountName: 'Cash and Bank', debit: 0, credit: 10000 },
    ],
    preparedBy: 'Tester',
  },
];

test('trial balance balances and cash flow reconciles without plug', () => {
  const org = makeOrg();
  const st = buildFinancialStatements(org, baseAccounts, baseJournals, false);
  assert.equal(st.isBalanced, true);
  assert.equal(Math.abs(st.totalAssets - (st.totalLiabilities + st.totalEquity)) < 0.01, true);
  assert.equal(st.netIncome, 20000);
  assert.equal(st.openingCash, 50000);
  assert.equal(st.endingCash, 70000);
  assert.equal(st.netCashChange, 20000);
  assert.equal(st.cashFlowReconciles, true);
  assert.equal(st.hasComparativeData, true);
});

test('multi-GAAP reconciliation uses explicit statementClass (deferred tax liability never hits P&L)', () => {
  const org = makeOrg();
  const st = buildFinancialStatements(org, baseAccounts, baseJournals, false);
  const adj: GaapAdjustmentEntry = {
    id: 'adj1',
    ownerId: 'u',
    entryNumber: 'ADJ-01',
    sourceFrameworkId: 'ifrs',
    targetFrameworkId: 'uk_gaap',
    period: '2026-03',
    date: '2026-03-31',
    explanation: 'Deferred tax liability reclassification test',
    status: 'approved',
    totalDebit: 5000,
    totalCredit: 5000,
    preparedBy: 'Tester',
    lines: [
      { accountCode: '3100', targetCategory: 'Retained Reserves', statementClass: 'equity', debit: 5000, credit: 0 },
      { accountCode: '2400', targetCategory: 'Deferred tax liability', statementClass: 'liability', debit: 0, credit: 5000 },
    ],
  };

  const recon = buildMultiGaapReconciliation(st, [adj], 'uk_gaap');
  assert.equal(recon.incomeAdjustments, 0, 'Liability line labeled "Deferred tax liability" must not hit Net Income');
  assert.equal(recon.equityAdjustments, -5000);
  assert.equal(recon.targetEquity, st.totalEquity - 5000);

  const adjusted = buildMultiGaapAdjustedStatements(org, st, [adj], 'uk_gaap');
  assert.equal(adjusted.totalEquity, st.totalEquity - 5000);
  assert.equal(adjusted.totalLiabilities, st.totalLiabilities + 5000);
  assert.equal(st.totalLiabilities, 0, 'Primary statements must remain untouched');
});

test('OHADA closing entry clears P&L into 131 and allocates 10% legal reserve to 111', () => {
  const org = makeOrg({ primaryFrameworkId: 'ohada_syscohada', functionalCurrency: 'XAF', presentationCurrency: 'XAF' });
  const ohadaCoa: ChartOfAccount[] = baseAccounts.map((a) => ({ ...a, frameworkId: 'ohada_syscohada' }));
  const ohadaJe: JournalEntry[] = baseJournals.map((j) => ({ ...j, frameworkId: 'ohada_syscohada' }));
  const st = buildFinancialStatements(org, ohadaCoa, ohadaJe, false);

  const closing = buildOhadaClosingEntry(st.trialBalance, true);
  assert.equal(closing.netResult, 20000);
  assert.equal(closing.legalReserveAmount, 2000);
  const sumDr = closing.lines.reduce((s, l) => s + l.debit, 0);
  const sumCr = closing.lines.reduce((s, l) => s + l.credit, 0);
  assert.equal(Math.abs(sumDr - sumCr) < 0.01, true, 'Closing entry must strictly balance');
  assert.equal(closing.lines.some((l) => l.accountCode === '111' && l.credit === 2000), true);
  assert.equal(closing.lines.some((l) => l.accountCode === '131' && l.credit === 18000), true);
});

test('FRS 105 flags deferred tax balance as compliance issue', () => {
  const org = makeOrg({ primaryFrameworkId: 'uk_gaap', frameworkVariant: 'FRS_105' });
  const accs: ChartOfAccount[] = [
    ...baseAccounts.map((a) => ({ ...a, frameworkId: 'uk_gaap' })),
    {
      id: 'dt',
      ownerId: 'u',
      frameworkId: 'uk_gaap',
      code: '2400',
      name: 'Deferred Tax Liability',
      classification: 'liability',
      statementCategory: 'Provisions',
      normalBalance: 'credit',
      isActive: true,
      isRequired: false,
      openingBalance: 1000,
    },
  ];
  const checks = runComplianceValidation(org, accs, [], [], [], []);
  assert.equal(checks.some((c) => c.status === 'issue' && /FRS 105/i.test(c.label)), true);
});

test('IAS 21 FX translation preserves accounting equation via OCI translation reserve', () => {
  const org = makeOrg();
  const base = buildFinancialStatements(org, baseAccounts, baseJournals, false);
  const translated = translateFinancialStatements(base, {
    id: 'fx1',
    ownerId: 'u',
    period: '2026-12',
    fromCurrency: 'GBP',
    toCurrency: 'EUR',
    closingRate: 1.2,
    averageRate: 1.15,
    equityRate: 1.1,
  });
  assert.equal(
    Math.abs(translated.totalAssets - (translated.totalLiabilities + translated.totalEquity)) < 0.01,
    true,
    'Translated Balance Sheet must balance exactly'
  );
  assert.equal(typeof translated.changesInEquity.fxTranslationReserve, 'number');
  assert.notEqual(translated.changesInEquity.fxTranslationReserve, 0);
});

test('depreciation schedule and IFRS 16 lease schedule compute accurate figures', () => {
  const dep = calculateDepreciationSchedule({
    cost: 100000,
    residualValue: 10000,
    usefulLifeYears: 5,
    method: 'straight_line',
    periodMonths: 6,
  });
  assert.equal(dep.annualCharge, 18000);
  assert.equal(dep.periodCharge, 9000);
  assert.equal(dep.schedule[4].closingNbv, 10000);

  const lease = calculateIfrs16LeaseSchedule({
    annualPayment: 10000,
    termYears: 3,
    annualDiscountRatePct: 5,
  });
  assert.equal(Math.round(lease.presentValue), 27232);
  assert.equal(lease.schedule[2].closingLiab, 0);
});

test('parseCsvLine handles quoted commas and escaped double quotes', () => {
  const row = parseCsvLine('1100,"Property, Plant and Equipment","asset","Non-Current ""Fixed"" Assets",debit,1000');
  assert.deepEqual(row, [
    '1100',
    'Property, Plant and Equipment',
    'asset',
    'Non-Current "Fixed" Assets',
    'debit',
    '1000',
  ]);
});

test('negative opening balance on credit-normal equity account moves to openingDebit', () => {
  const org = makeOrg();
  const accs: ChartOfAccount[] = [
    { id: 'c1', ownerId: 'u', frameworkId: 'ifrs', code: '1800', name: 'Cash', classification: 'asset', statementCategory: 'Current Assets', cashFlowCategory: 'cash', normalBalance: 'debit', isActive: true, isRequired: true, openingBalance: 8000 },
    { id: 'c2', ownerId: 'u', frameworkId: 'ifrs', code: '3100', name: 'Share Capital', classification: 'equity', statementCategory: 'Equity', cashFlowCategory: 'financing', normalBalance: 'credit', isActive: true, isRequired: true, openingBalance: 10000 },
    { id: 'c3', ownerId: 'u', frameworkId: 'ifrs', code: '3200', name: 'Accumulated Deficit', classification: 'equity', statementCategory: 'Equity', cashFlowCategory: 'financing', normalBalance: 'credit', isActive: true, isRequired: true, openingBalance: -2000 },
  ];
  const st = buildFinancialStatements(org, accs, [], false);
  const deficitRow = st.trialBalance.find((r) => r.code === '3200');
  assert.ok(deficitRow);
  assert.equal(deficitRow.openingDebit, 2000);
  assert.equal(deficitRow.openingCredit, 0);
  assert.equal(st.isBalanced, true);
  assert.equal(st.totalEquity, 8000);
});

test('indirect cash flow reconciles without double-counting operating ECL impairment expense', () => {
  const org = makeOrg();
  const accs: ChartOfAccount[] = [
    ...baseAccounts,
    { id: 'ecl_allow', ownerId: 'u', frameworkId: 'ifrs', code: '1610', name: 'Allowance for Expected Credit Loss', classification: 'asset', statementCategory: 'Current Assets', cashFlowCategory: 'operating', normalBalance: 'credit', isActive: true, isRequired: false, openingBalance: 0 },
    { id: 'ecl_exp', ownerId: 'u', frameworkId: 'ifrs', code: '5200', name: 'ECL Impairment Expense', classification: 'expense', statementCategory: 'Operating Expenses', cashFlowCategory: 'operating', normalBalance: 'debit', isActive: true, isRequired: false, openingBalance: 0 },
  ];
  const journals: JournalEntry[] = [
    ...baseJournals,
    {
      id: 'j_ecl',
      ownerId: 'u',
      frameworkId: 'ifrs',
      entryNumber: 'GJ-2026-003',
      date: '2026-03-31',
      period: '2026-03',
      journalCode: 'GJ',
      description: 'Record trade receivable ECL impairment',
      status: 'approved',
      totalDebit: 1500,
      totalCredit: 1500,
      lines: [
        { accountCode: '5200', accountName: 'ECL Impairment Expense', debit: 1500, credit: 0 },
        { accountCode: '1610', accountName: 'Allowance for Expected Credit Loss', debit: 0, credit: 1500 },
      ],
      preparedBy: 'Tester',
    },
  ];
  const st = buildFinancialStatements(org, accs, journals, false);
  assert.equal(st.netIncome, 18500);
  assert.equal(st.netCashChange, 20000);
  assert.equal(st.cashFlowSections[0].total, 20000);
  assert.equal(st.cashFlowSections[0].lines[1].amount, 0, 'Operating ECL must not be added as an investing non-cash adjustment');
  assert.equal(st.cashFlowSections[1].total, 0);
  assert.equal(st.cashFlowReconciles, true);
});
