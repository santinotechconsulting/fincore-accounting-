import {
  AccountClassification,
  AccountMapping,
  AccountingPolicySetting,
  CashFlowCategory,
  ChartOfAccount,
  FrameworkId,
  FxRate,
  GaapAdjustmentEntry,
  JournalEntry,
  JournalLine,
  MappingQuality,
  Organization,
} from '../types/accounting';
import { STANDARDS_EFFECTIVE_DATES_SEED } from '../data/standardsLibrary';
import { inferCashFlowCategory } from '../data/frameworkTemplates';

export interface TrialBalanceRow {
  code: string;
  name: string;
  classification: AccountClassification;
  classLabel: string;
  statementCategory: string;
  cashFlowCategory: CashFlowCategory;
  normalBalance: 'debit' | 'credit';
  openingDebit: number;
  openingCredit: number;
  periodDebit: number;
  periodCredit: number;
  endingDebit: number;
  endingCredit: number;
  priorPeriodBalance: number;
  signedBalance: number; // positive = natural balance
}

export interface StatementLine {
  label: string;
  code?: string;
  amount: number;
  priorAmount?: number;
  isSubtotal?: boolean;
  isTotal?: boolean;
}

export interface StatementSection {
  title: string;
  lines: StatementLine[];
  total: number;
  priorTotal?: number;
}

export interface FinancialStatementsResult {
  trialBalance: TrialBalanceRow[];
  totalDebits: number;
  totalCredits: number;
  isBalanced: boolean;
  balanceSheetAssets: StatementSection[];
  balanceSheetLiabEquity: StatementSection[];
  totalAssets: number;
  totalLiabilities: number;
  totalEquity: number;
  netIncome: number;
  priorTotalAssets: number;
  priorTotalLiabilities: number;
  priorTotalEquity: number;
  priorNetIncome: number;
  hasComparativeData: boolean;
  incomeStatementSections: StatementSection[];
  cashFlowSections: StatementSection[];
  openingCash: number;
  netCashChange: number;
  endingCash: number;
  cashFlowReconciles: boolean;
  ohadaSig?: {
    margeCommerciale: number;
    valeurAjoutee: number;
    ebe: number;
    resultatExploitation: number;
    resultatFinancier: number;
    resultatNet: number;
  };
  ratios: {
    label: string;
    value: string;
    note: string;
  }[];
  changesInEquity: {
    shareCapital: number;
    reserves: number;
    netIncome: number;
    fxTranslationReserve: number;
    totalEquity: number;
  };
  translatedMeta?: {
    fromCurrency: string;
    toCurrency: string;
    closingRate: number;
    averageRate: number;
    equityRate: number;
    fxTranslationReserve: number;
  };
}

export interface ComplianceCheckItem {
  id: string;
  category: string;
  label: string;
  status: 'pass' | 'warning' | 'issue';
  detail: string;
}

export interface ReconciliationBridgeRow {
  accountCode: string;
  accountName: string;
  targetCategory: string;
  statementClass: AccountClassification;
  sourceBalance: number;
  adjustmentNet: number;
  adjustedBalance: number;
  note: string;
}

export interface MappingSuggestion {
  sourceAccountCode: string;
  sourceAccountName: string;
  targetFrameworkId: FrameworkId;
  targetAccountCode: string;
  targetCategory: string;
  mappingQuality: MappingQuality;
  treatmentNote: string;
  standardRef: string;
}

export function computeTrialBalance(
  accounts: ChartOfAccount[],
  journals: JournalEntry[],
  includeDrafts = false
): TrialBalanceRow[] {
  const byCode = new Map<string, TrialBalanceRow>();

  for (const acc of accounts) {
    const opening = Number(acc.openingBalance) || 0;
    const cfCat = inferCashFlowCategory(acc);
    byCode.set(acc.code, {
      code: acc.code,
      name: acc.name,
      classification: acc.classification,
      classLabel: acc.classLabel || acc.classification,
      statementCategory: acc.statementCategory || acc.classification,
      cashFlowCategory: cfCat,
      normalBalance: acc.normalBalance,
      openingDebit:
        acc.normalBalance === 'debit'
          ? opening > 0
            ? opening
            : 0
          : opening < 0
          ? -opening
          : 0,
      openingCredit:
        acc.normalBalance === 'credit'
          ? opening > 0
            ? opening
            : 0
          : opening < 0
          ? -opening
          : 0,
      periodDebit: 0,
      periodCredit: 0,
      endingDebit: 0,
      endingCredit: 0,
      priorPeriodBalance: Number(acc.priorPeriodBalance) || 0,
      signedBalance: 0,
    });
  }

  for (const je of journals) {
    if (!includeDrafts && je.status === 'draft') continue;
    for (const line of je.lines) {
      let row = byCode.get(line.accountCode);
      if (!row) {
        row = {
          code: line.accountCode,
          name: line.accountName || `Account ${line.accountCode}`,
          classification: 'asset',
          classLabel: 'Unclassified',
          statementCategory: 'Unclassified',
          cashFlowCategory: inferCashFlowCategory({
            code: line.accountCode,
            name: line.accountName || '',
            classification: 'asset',
          }),
          normalBalance: 'debit',
          openingDebit: 0,
          openingCredit: 0,
          periodDebit: 0,
          periodCredit: 0,
          endingDebit: 0,
          endingCredit: 0,
          priorPeriodBalance: 0,
          signedBalance: 0,
        };
        byCode.set(line.accountCode, row);
      }
      row.periodDebit += Number(line.debit) || 0;
      row.periodCredit += Number(line.credit) || 0;
    }
  }

  const rows: TrialBalanceRow[] = [];
  for (const row of byCode.values()) {
    const totD = row.openingDebit + row.periodDebit;
    const totC = row.openingCredit + row.periodCredit;
    const net = totD - totC;
    row.endingDebit = net > 0 ? net : 0;
    row.endingCredit = net < 0 ? -net : 0;
    row.signedBalance = row.normalBalance === 'debit' ? net : -net;
    rows.push(row);
  }

  return rows.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
}

function buildStatementsFromTrialBalance(
  org: Organization,
  trialBalance: TrialBalanceRow[],
  frameworkOverride?: FrameworkId
): FinancialStatementsResult {
  const totalDebits = trialBalance.reduce((s, r) => s + r.endingDebit, 0);
  const totalCredits = trialBalance.reduce((s, r) => s + r.endingCredit, 0);
  const isBalanced = Math.abs(totalDebits - totalCredits) < 0.01;

  const assetsRows = trialBalance.filter((r) => r.classification === 'asset');
  const liabRows = trialBalance.filter((r) => r.classification === 'liability');
  const equityRows = trialBalance.filter((r) => r.classification === 'equity');
  const revRows = trialBalance.filter((r) => r.classification === 'revenue');
  const expRows = trialBalance.filter((r) => r.classification === 'expense');

  const assetContribution = (r: TrialBalanceRow) => r.endingDebit - r.endingCredit;
  const liabEqContribution = (r: TrialBalanceRow) => r.endingCredit - r.endingDebit;
  const revContribution = (r: TrialBalanceRow) => r.endingCredit - r.endingDebit;
  const expContribution = (r: TrialBalanceRow) => r.endingDebit - r.endingCredit;

  const totalAssets = assetsRows.reduce((s, r) => s + assetContribution(r), 0);
  const totalLiabilities = liabRows.reduce((s, r) => s + liabEqContribution(r), 0);
  const baseEquity = equityRows.reduce((s, r) => s + liabEqContribution(r), 0);
  const totalRevenue = revRows.reduce((s, r) => s + revContribution(r), 0);
  const totalExpenses = expRows.reduce((s, r) => s + expContribution(r), 0);
  const netIncome = totalRevenue - totalExpenses;
  const totalEquity = baseEquity + netIncome;

  // Comparative prior-period totals (derived from priorPeriodBalance or openingBalance)
  const priorVal = (r: TrialBalanceRow) =>
    r.priorPeriodBalance !== 0
      ? r.priorPeriodBalance
      : r.openingDebit - r.openingCredit !== 0
      ? r.normalBalance === 'debit'
        ? r.openingDebit - r.openingCredit
        : r.openingCredit - r.openingDebit
      : 0;
  const hasComparativeData = trialBalance.some((r) => Math.abs(priorVal(r)) >= 0.01);
  const priorTotalAssets = assetsRows.reduce((s, r) => s + priorVal(r), 0);
  const priorTotalLiabilities = liabRows.reduce((s, r) => s + priorVal(r), 0);
  const priorNetIncome =
    revRows.reduce((s, r) => s + r.priorPeriodBalance, 0) -
    expRows.reduce((s, r) => s + r.priorPeriodBalance, 0);
  const priorTotalEquity = equityRows.reduce((s, r) => s + priorVal(r), 0) + priorNetIncome;

  const fw = frameworkOverride || org.primaryFrameworkId;

  const groupRows = (
    rows: TrialBalanceRow[],
    fn: (r: TrialBalanceRow) => number,
    titleFn: (r: TrialBalanceRow) => string
  ) => {
    const map = new Map<string, StatementLine[]>();
    for (const r of rows) {
      const amt = fn(r);
      const prior = priorVal(r);
      if (Math.abs(amt) < 0.005 && Math.abs(prior) < 0.005) continue;
      const t = titleFn(r);
      if (!map.has(t)) map.set(t, []);
      map.get(t)!.push({ code: r.code, label: r.name, amount: amt, priorAmount: prior });
    }
    return Array.from(map.entries()).map(([title, lines]) => ({
      title,
      lines,
      total: lines.reduce((s, l) => s + l.amount, 0),
      priorTotal: lines.reduce((s, l) => s + (l.priorAmount || 0), 0),
    }));
  };

  const balanceSheetAssets = groupRows(assetsRows, assetContribution, (r) => r.statementCategory);
  const balanceSheetLiab = groupRows(liabRows, liabEqContribution, (r) => r.statementCategory);
  const equityLines: StatementLine[] = equityRows
    .map((r) => ({ code: r.code, label: r.name, amount: liabEqContribution(r), priorAmount: priorVal(r) }))
    .filter((l) => Math.abs(l.amount) >= 0.005 || Math.abs(l.priorAmount || 0) >= 0.005);
  equityLines.push({
    label: fw === 'ohada_syscohada' ? 'Résultat net de l’exercice (131/139)' : 'Current Period Profit / (Loss)',
    amount: netIncome,
    priorAmount: priorNetIncome,
    isSubtotal: true,
  });

  const balanceSheetLiabEquity: StatementSection[] = [
    {
      title:
        fw === 'ohada_syscohada'
          ? 'Capitaux propres'
          : fw === 'uk_gaap'
          ? 'Capital and Reserves'
          : 'Equity',
      lines: equityLines,
      total: totalEquity,
      priorTotal: priorTotalEquity,
    },
    ...balanceSheetLiab,
  ];

  // Framework-specific Income Statement presentation
  let incomeStatementSections: StatementSection[] = [];
  let ohadaSig: FinancialStatementsResult['ohadaSig'];

  if (fw === 'ohada_syscohada') {
    const sales701 = revRows.filter((r) => r.code.startsWith('70') || r.classification === 'revenue').reduce((s, r) => s + revContribution(r), 0);
    const achats601 = expRows.filter((r) => r.code.startsWith('60')).reduce((s, r) => s + expContribution(r), 0);
    const services62 = expRows.filter((r) => r.code.startsWith('61') || r.code.startsWith('62') || r.code.startsWith('63')).reduce((s, r) => s + expContribution(r), 0);
    const personnel66 = expRows.filter((r) => r.code.startsWith('66')).reduce((s, r) => s + expContribution(r), 0);
    const dep68 = expRows.filter((r) => r.code.startsWith('68')).reduce((s, r) => s + expContribution(r), 0);
    const fin67 = expRows.filter((r) => r.code.startsWith('67')).reduce((s, r) => s + expContribution(r), 0);
    const tax89 = expRows.filter((r) => r.code.startsWith('89')).reduce((s, r) => s + expContribution(r), 0);
    const otherExp = totalExpenses - (achats601 + services62 + personnel66 + dep68 + fin67 + tax89);

    const margeCommerciale = sales701 - achats601;
    const valeurAjoutee = margeCommerciale - services62;
    const ebe = valeurAjoutee - personnel66;
    const resultatExploitation = ebe - dep68 - otherExp;
    const resultatFinancier = -fin67;

    ohadaSig = {
      margeCommerciale,
      valeurAjoutee,
      ebe,
      resultatExploitation,
      resultatFinancier,
      resultatNet: netIncome,
    };

    incomeStatementSections = [
      {
        title: 'Soldes Intermédiaires de Gestion (SYSCOHADA)',
        lines: [
          { label: 'Chiffre d’affaires (701/706)', amount: sales701 },
          { label: 'Achats de marchandises & matières (60x)', amount: -achats601 },
          { label: 'Marge commerciale', amount: margeCommerciale, isSubtotal: true },
          { label: 'Services extérieurs & autres charges (61–63)', amount: -services62 },
          { label: 'Valeur Ajoutée (VA)', amount: valeurAjoutee, isSubtotal: true },
          { label: 'Charges de personnel & CNPS (66x)', amount: -personnel66 },
          { label: 'Excédent Brut d’Exploitation (EBE)', amount: ebe, isSubtotal: true },
          { label: 'Dotations aux amortissements (681)', amount: -dep68 },
          ...(Math.abs(otherExp) >= 0.01 ? [{ label: 'Autres charges / ajustements', amount: -otherExp }] : []),
          { label: 'Résultat d’Exploitation', amount: resultatExploitation, isSubtotal: true },
          { label: 'Résultat Financier (67x / 77x)', amount: resultatFinancier },
          { label: 'Impôts sur le résultat (IS 891)', amount: -tax89 },
          { label: 'Résultat Net de l’Exercice', amount: netIncome, isTotal: true },
        ],
        total: netIncome,
      },
    ];
  } else if (fw === 'uk_gaap') {
    const turnover = revRows.reduce((s, r) => s + revContribution(r), 0);
    const cos = expRows.filter((r) => r.statementCategory.toLowerCase().includes('cost of sales')).reduce((s, r) => s + expContribution(r), 0);
    const grossProfit = turnover - cos;
    const interest = expRows.filter((r) => r.statementCategory.toLowerCase().includes('interest') || r.statementCategory.toLowerCase().includes('finance')).reduce((s, r) => s + expContribution(r), 0);
    const tax = expRows.filter((r) => r.statementCategory.toLowerCase().includes('tax')).reduce((s, r) => s + expContribution(r), 0);
    const admin = totalExpenses - cos - interest - tax;
    const operatingProfit = grossProfit - admin;

    incomeStatementSections = [
      {
        title: org.frameworkVariant === 'FRS_105' ? 'Micro-Entity Profit & Loss Account' : 'Statutory Profit and Loss Account (FRS 102)',
        lines: [
          { label: 'Turnover', amount: turnover },
          { label: 'Cost of sales', amount: -cos },
          { label: 'Gross profit', amount: grossProfit, isSubtotal: true },
          { label: 'Administrative expenses', amount: -admin },
          { label: 'Operating profit / (loss)', amount: operatingProfit, isSubtotal: true },
          { label: 'Interest payable and similar expenses', amount: -interest },
          { label: 'Profit before taxation', amount: operatingProfit - interest, isSubtotal: true },
          { label: 'Tax on profit', amount: -tax },
          { label: 'Profit / (loss) for the financial year', amount: netIncome, isTotal: true },
        ],
        total: netIncome,
      },
    ];
  } else {
    const isIfrs18 = Boolean(org.earlyAdoptIfrs18 || org.frameworkVariant === 'ifrs_18_early');
    const invInc = revRows.filter((r) => r.statementCategory.toLowerCase().includes('investing')).reduce((s, r) => s + revContribution(r), 0);
    const opRev = totalRevenue - invInc;
    const finCost = expRows.filter((r) => r.statementCategory.toLowerCase().includes('financing') || /finance cost|interest/i.test(r.name)).reduce((s, r) => s + expContribution(r), 0);
    const taxExp = expRows.filter((r) => r.statementCategory.toLowerCase().includes('tax') && !/deferred tax (asset|liability)/i.test(r.name)).reduce((s, r) => s + expContribution(r), 0);
    const opExp = totalExpenses - finCost - taxExp;
    const operatingProfit = opRev - opExp;

    incomeStatementSections = [
      {
        title: isIfrs18 ? 'Statement of Profit or Loss (IFRS 18 Structure)' : 'Statement of Profit or Loss (IAS 1)',
        lines: [
          { label: isIfrs18 ? 'Operating Revenue' : 'Revenue (IFRS 15)', amount: opRev },
          { label: 'Operating Expenses', amount: -opExp },
          { label: isIfrs18 ? 'Operating profit (IFRS 18 Subtotal)' : 'Operating profit / (loss)', amount: operatingProfit, isSubtotal: true },
          { label: 'Investing Category Income', amount: invInc },
          ...(isIfrs18
            ? [{ label: 'Profit before financing and income taxes', amount: operatingProfit + invInc, isSubtotal: true }]
            : []),
          { label: 'Financing Category Expenses', amount: -finCost },
          { label: 'Profit before income tax', amount: operatingProfit + invInc - finCost, isSubtotal: true },
          { label: 'Income tax expense (IAS 12)', amount: -taxExp },
          { label: 'Profit / (loss) for the period', amount: netIncome, isTotal: true },
        ],
        total: netIncome,
      },
    ];
  }

  // True Period-Delta Indirect Cash Flow Statement using explicit cashFlowCategory metadata (NO plug!)
  const deltaDebit = (r: TrialBalanceRow) => r.periodDebit - r.periodCredit;
  const deltaCredit = (r: TrialBalanceRow) => r.periodCredit - r.periodDebit;

  const cashRows = trialBalance.filter((r) => r.cashFlowCategory === 'cash');
  const openingCash = cashRows.reduce((s, r) => s + (r.openingDebit - r.openingCredit), 0);
  const endingCash = cashRows.reduce((s, r) => s + (r.endingDebit - r.endingCredit), 0);
  const netCashChange = endingCash - openingCash;

  // Use investing contra-asset deltas rather than expense-name regex so operating ECL allowances are never double-counted
  const investingContraDelta = assetsRows
    .filter((r) => r.cashFlowCategory === 'investing' && r.normalBalance === 'credit')
    .reduce((s, r) => s + deltaCredit(r), 0);

  const nonCashDep = investingContraDelta;

  const operatingAssetDelta = assetsRows
    .filter((r) => r.cashFlowCategory === 'operating')
    .reduce((s, r) => s + deltaDebit(r), 0);

  const operatingLiabDelta = liabRows
    .filter((r) => r.cashFlowCategory === 'operating')
    .reduce((s, r) => s + deltaCredit(r), 0);

  const operatingCash = netIncome + nonCashDep - operatingAssetDelta + operatingLiabDelta;

  const investingGrossDelta = assetsRows
    .filter((r) => r.cashFlowCategory === 'investing' && r.normalBalance === 'debit')
    .reduce((s, r) => s + deltaDebit(r), 0);
  const investingCash = investingGrossDelta === 0 ? 0 : -investingGrossDelta;

  const equityFinancingDelta = equityRows
    .filter((r) => r.cashFlowCategory === 'financing')
    .reduce((s, r) => s + deltaCredit(r), 0);
  const debtFinancingDelta = liabRows
    .filter((r) => r.cashFlowCategory === 'financing')
    .reduce((s, r) => s + deltaCredit(r), 0);
  const financingCash = equityFinancingDelta + debtFinancingDelta;

  const computedNetCash = operatingCash + investingCash + financingCash;
  const cashFlowReconciles = Math.abs(computedNetCash - netCashChange) < 1;

  const cashFlowSections: StatementSection[] = [
    {
      title: 'Operating Activities (Indirect)',
      lines: [
        { label: 'Net profit / (loss) for the period', amount: netIncome },
        { label: 'Non-cash adjustments (accumulated depreciation & amortization)', amount: nonCashDep },
        { label: 'Change in operating working capital assets', amount: -operatingAssetDelta },
        { label: 'Change in operating payables & statutory liabilities', amount: operatingLiabDelta },
      ],
      total: operatingCash,
    },
    {
      title: 'Investing Activities',
      lines: [
        { label: 'Net capital expenditure, intangibles & ROU additions', amount: investingCash },
      ],
      total: investingCash,
    },
    {
      title: 'Financing Activities',
      lines: [
        { label: 'Proceeds from share capital & equity reserves', amount: equityFinancingDelta },
        { label: 'Net borrowings & long-term lease liabilities', amount: debtFinancingDelta },
      ],
      total: financingCash,
    },
  ];

  // Financial Ratios
  const currentAssets = assetsRows
    .filter((r) => r.cashFlowCategory === 'cash' || r.cashFlowCategory === 'operating')
    .reduce((s, r) => s + assetContribution(r), 0);
  const currentLiabs = liabRows
    .filter((r) => r.cashFlowCategory === 'operating')
    .reduce((s, r) => s + liabEqContribution(r), 0);
  const inventoryVal = assetsRows
    .filter((r) => /stock|invent|marchand/i.test(r.name))
    .reduce((s, r) => s + assetContribution(r), 0);
  const shareCapital = equityRows
    .filter((r) => /capital/i.test(r.name))
    .reduce((s, r) => s + liabEqContribution(r), 0);

  const ratios = [
    {
      label: 'Current Ratio',
      value: currentLiabs > 0 ? `${(currentAssets / currentLiabs).toFixed(2)}×` : '—',
      note: 'Current assets ÷ current liabilities',
    },
    {
      label: 'Quick Ratio',
      value: currentLiabs > 0 ? `${((currentAssets - inventoryVal) / currentLiabs).toFixed(2)}×` : '—',
      note: '(Current assets − inventory) ÷ current liabilities',
    },
    {
      label: 'Debt to Equity',
      value: totalEquity > 0 ? `${(totalLiabilities / totalEquity).toFixed(2)}×` : '—',
      note: 'Total liabilities ÷ total equity',
    },
    {
      label: 'Net Profit Margin',
      value: totalRevenue > 0 ? `${((netIncome / totalRevenue) * 100).toFixed(1)}%` : '—',
      note: 'Net income ÷ total revenue',
    },
    {
      label: 'Return on Equity',
      value: totalEquity > 0 ? `${((netIncome / totalEquity) * 100).toFixed(1)}%` : '—',
      note: 'Net income ÷ ending equity',
    },
  ];

  return {
    trialBalance,
    totalDebits,
    totalCredits,
    isBalanced,
    balanceSheetAssets,
    balanceSheetLiabEquity,
    totalAssets,
    totalLiabilities,
    totalEquity,
    netIncome,
    priorTotalAssets,
    priorTotalLiabilities,
    priorTotalEquity,
    priorNetIncome,
    hasComparativeData,
    incomeStatementSections,
    cashFlowSections,
    openingCash,
    netCashChange: computedNetCash,
    endingCash,
    cashFlowReconciles,
    ohadaSig,
    ratios,
    changesInEquity: {
      shareCapital,
      reserves: baseEquity - shareCapital,
      netIncome,
      fxTranslationReserve: 0,
      totalEquity,
    },
  };
}

export function buildFinancialStatements(
  org: Organization,
  accounts: ChartOfAccount[],
  journals: JournalEntry[],
  includeDrafts = false
): FinancialStatementsResult {
  const trialBalance = computeTrialBalance(accounts, journals, includeDrafts);
  return buildStatementsFromTrialBalance(org, trialBalance);
}

/**
 * Resolves an adjustment line's account classification explicitly (never by keyword regex).
 */
export function resolveAdjustmentLineClass(
  line: { accountCode: string; statementClass?: AccountClassification },
  sourceStatements: FinancialStatementsResult
): AccountClassification {
  if (line.statementClass) return line.statementClass;
  const sourceRow = sourceStatements.trialBalance.find((r) => r.code === line.accountCode);
  if (sourceRow) return sourceRow.classification;
  // Safe structural fallback based on IFRS/UK/OHADA first-digit account convention when legacy data omits statementClass
  const first = (line.accountCode || '')[0];
  if (first === '1') return 'asset';
  if (first === '2') return 'liability';
  if (first === '3') return 'equity';
  if (first === '4' || first === '7') return 'revenue';
  if (first === '5' || first === '6' || first === '8') return 'expense';
  return 'asset';
}

export function buildMultiGaapReconciliation(
  sourceStatements: FinancialStatementsResult,
  adjustments: GaapAdjustmentEntry[],
  targetFrameworkId: FrameworkId
): {
  rows: ReconciliationBridgeRow[];
  sourceEquity: number;
  equityAdjustments: number;
  targetEquity: number;
  sourceNetIncome: number;
  incomeAdjustments: number;
  targetNetIncome: number;
} {
  const filtered = adjustments.filter((a) => a.targetFrameworkId === targetFrameworkId);
  const adjByCode = new Map<
    string,
    {
      debit: number;
      credit: number;
      category: string;
      statementClass: AccountClassification;
      note: string;
    }
  >();

  let incomeAdjustments = 0;
  let equityDirectAdjustments = 0;

  for (const adj of filtered) {
    for (const line of adj.lines) {
      const code = line.accountCode || 'ADJ';
      const statementClass = resolveAdjustmentLineClass(line, sourceStatements);
      const debit = Number(line.debit) || 0;
      const credit = Number(line.credit) || 0;

      const prev = adjByCode.get(code) || {
        debit: 0,
        credit: 0,
        category: line.targetCategory,
        statementClass,
        note: adj.standardRef || adj.differenceCategory || '',
      };
      prev.debit += debit;
      prev.credit += credit;
      adjByCode.set(code, prev);

      if (statementClass === 'revenue' || statementClass === 'expense') {
        incomeAdjustments += credit - debit;
      } else if (statementClass === 'equity') {
        equityDirectAdjustments += credit - debit;
      }
    }
  }

  const totalEquityImpact = equityDirectAdjustments + incomeAdjustments;
  const rows: ReconciliationBridgeRow[] = [];

  for (const [code, adj] of adjByCode.entries()) {
    const sourceRow = sourceStatements.trialBalance.find((r) => r.code === code);
    const sourceBal = sourceRow ? sourceRow.endingDebit - sourceRow.endingCredit : 0;
    const adjNet = adj.debit - adj.credit;
    rows.push({
      accountCode: code,
      accountName: sourceRow?.name || adj.category,
      targetCategory: adj.category,
      statementClass: adj.statementClass,
      sourceBalance: sourceBal,
      adjustmentNet: adjNet,
      adjustedBalance: sourceBal + adjNet,
      note: adj.note,
    });
  }

  return {
    rows: rows.sort((a, b) => a.accountCode.localeCompare(b.accountCode)),
    sourceEquity: sourceStatements.totalEquity,
    equityAdjustments: totalEquityImpact,
    targetEquity: sourceStatements.totalEquity + totalEquityImpact,
    sourceNetIncome: sourceStatements.netIncome,
    incomeAdjustments,
    targetNetIncome: sourceStatements.netIncome + incomeAdjustments,
  };
}

/**
 * Generates FULL non-destructive adjusted Financial Statements (SOFP, P&L, Cash Flow, Ratios)
 * by overlaying Multi-GAAP adjustment entries onto a cloned Trial Balance without modifying primary books.
 */
export function buildMultiGaapAdjustedStatements(
  org: Organization,
  sourceStatements: FinancialStatementsResult,
  adjustments: GaapAdjustmentEntry[],
  targetFrameworkId: FrameworkId
): FinancialStatementsResult {
  const cloned = new Map<string, TrialBalanceRow>();
  for (const row of sourceStatements.trialBalance) {
    cloned.set(row.code, { ...row });
  }

  const filtered = adjustments.filter((a) => a.targetFrameworkId === targetFrameworkId);
  for (const adj of filtered) {
    for (const line of adj.lines) {
      const code = line.accountCode || 'ADJ';
      const cls = resolveAdjustmentLineClass(line, sourceStatements);
      const debit = Number(line.debit) || 0;
      const credit = Number(line.credit) || 0;
      let target = cloned.get(code);
      if (!target) {
        target = {
          code,
          name: line.targetCategory || `Adjustment ${code}`,
          classification: cls,
          classLabel: cls.charAt(0).toUpperCase() + cls.slice(1),
          statementCategory: line.targetCategory || cls,
          cashFlowCategory: inferCashFlowCategory({
            code,
            name: line.targetCategory || '',
            classification: cls,
          }),
          normalBalance: cls === 'asset' || cls === 'expense' ? 'debit' : 'credit',
          openingDebit: 0,
          openingCredit: 0,
          periodDebit: 0,
          periodCredit: 0,
          endingDebit: 0,
          endingCredit: 0,
          priorPeriodBalance: 0,
          signedBalance: 0,
        };
        cloned.set(code, target);
      }
      target.periodDebit += debit;
      target.periodCredit += credit;
      const net = target.openingDebit + target.periodDebit - (target.openingCredit + target.periodCredit);
      target.endingDebit = net > 0 ? net : 0;
      target.endingCredit = net < 0 ? -net : 0;
      target.signedBalance = target.normalBalance === 'debit' ? net : -net;
    }
  }

  const adjustedTb = Array.from(cloned.values()).sort((a, b) =>
    a.code.localeCompare(b.code, undefined, { numeric: true })
  );
  return buildStatementsFromTrialBalance(org, adjustedTb, targetFrameworkId);
}

/**
 * IAS 21 Multi-Currency Translation: Closing rate for Assets/Liabilities,
 * Historical/Spot rate for Equity, Average rate for P&L, with FX Translation Reserve balancing OCI.
 */
export function translateFinancialStatements(
  base: FinancialStatementsResult,
  rate: FxRate
): FinancialStatementsResult {
  const cRate = rate.closingRate || 1;
  const aRate = rate.averageRate || 1;
  const eRate = rate.equityRate || cRate;

  const totalAssets = base.totalAssets * cRate;
  const totalLiabilities = base.totalLiabilities * cRate;
  const shareCapital = base.changesInEquity.shareCapital * eRate;
  const reserves = base.changesInEquity.reserves * eRate;
  const netIncome = base.netIncome * aRate;
  const targetTotalEquity = totalAssets - totalLiabilities;
  const fxTranslationReserve = targetTotalEquity - (shareCapital + reserves + netIncome);

  const scaleSections = (sections: StatementSection[], factor: number): StatementSection[] =>
    sections.map((s) => ({
      ...s,
      total: s.total * factor,
      priorTotal: s.priorTotal !== undefined ? s.priorTotal * factor : undefined,
      lines: s.lines.map((l) => ({
        ...l,
        amount: l.amount * factor,
        priorAmount: l.priorAmount !== undefined ? l.priorAmount * factor : undefined,
      })),
    }));

  const translatedLiabEq = base.balanceSheetLiabEquity.map((s, idx) => {
    if (idx === 0) {
      const scaled = scaleSections([s], eRate)[0];
      const nextLines = scaled.lines.map((l) =>
        l.isSubtotal ? { ...l, amount: netIncome } : l
      );
      if (Math.abs(fxTranslationReserve) >= 0.01) {
        nextLines.push({
          label: 'FX Translation Reserve (IAS 21 OCI)',
          amount: fxTranslationReserve,
          isSubtotal: true,
        });
      }
      return { ...scaled, lines: nextLines, total: targetTotalEquity };
    }
    return scaleSections([s], cRate)[0];
  });

  return {
    ...base,
    totalAssets,
    totalLiabilities,
    totalEquity: targetTotalEquity,
    netIncome,
    openingCash: base.openingCash * eRate,
    endingCash: base.endingCash * cRate,
    netCashChange: base.netCashChange * aRate,
    balanceSheetAssets: scaleSections(base.balanceSheetAssets, cRate),
    balanceSheetLiabEquity: translatedLiabEq,
    incomeStatementSections: scaleSections(base.incomeStatementSections, aRate),
    cashFlowSections: scaleSections(base.cashFlowSections, aRate),
    changesInEquity: {
      shareCapital,
      reserves,
      netIncome,
      fxTranslationReserve,
      totalEquity: targetTotalEquity,
    },
    translatedMeta: {
      fromCurrency: rate.fromCurrency,
      toCurrency: rate.toCurrency,
      closingRate: cRate,
      averageRate: aRate,
      equityRate: eRate,
      fxTranslationReserve,
    },
  };
}

/**
 * Generates an OHADA / SYSCOHADA year-end closing entry transferring Classes 6, 7 & 8
 * into Résultat Net (131 Bénéfice / 139 Perte) and optional 10% Legal Reserve (111).
 */
export function buildOhadaClosingEntry(
  trialBalance: TrialBalanceRow[],
  allocateLegalReserve = true
): { lines: JournalLine[]; netResult: number; legalReserveAmount: number } {
  const lines: JournalLine[] = [];
  let totalCreditIncome = 0;
  let totalDebitExpense = 0;

  for (const row of trialBalance) {
    if (row.classification === 'revenue') {
      const bal = row.endingCredit - row.endingDebit;
      if (bal > 0.005) {
        lines.push({
          accountCode: row.code,
          accountName: row.name,
          debit: bal,
          credit: 0,
          memo: 'Closing revenue to result',
        });
        totalCreditIncome += bal;
      }
    } else if (row.classification === 'expense') {
      const bal = row.endingDebit - row.endingCredit;
      if (bal > 0.005) {
        lines.push({
          accountCode: row.code,
          accountName: row.name,
          debit: 0,
          credit: bal,
          memo: 'Closing expense to result',
        });
        totalDebitExpense += bal;
      }
    }
  }

  const netResult = totalCreditIncome - totalDebitExpense;
  let legalReserveAmount = 0;

  if (netResult > 0.005) {
    if (allocateLegalReserve) {
      legalReserveAmount = Math.round(netResult * 0.1 * 100) / 100;
      lines.push({
        accountCode: '111',
        accountName: 'Réserve légale',
        debit: 0,
        credit: legalReserveAmount,
        memo: 'Statutory 10% legal reserve appropriation',
      });
    }
    const netRetained = Math.round((netResult - legalReserveAmount) * 100) / 100;
    lines.push({
      accountCode: '131',
      accountName: 'Résultat net : Bénéfice',
      debit: 0,
      credit: netRetained,
      memo: 'OHADA year-end net profit transfer',
    });
  } else if (netResult < -0.005) {
    lines.push({
      accountCode: '139',
      accountName: 'Résultat net : Perte',
      debit: Math.abs(netResult),
      credit: 0,
      memo: 'OHADA year-end net loss transfer',
    });
  }

  return { lines, netResult, legalReserveAmount };
}

/**
 * Generates straight-line or declining-balance depreciation journal preview.
 */
export function calculateDepreciationSchedule(params: {
  cost: number;
  residualValue: number;
  usefulLifeYears: number;
  method: 'straight_line' | 'declining_balance';
  periodMonths: number;
}): { annualCharge: number; periodCharge: number; endingCarryingValue: number; schedule: { year: number; charge: number; closingNbv: number }[] } {
  const depreciable = Math.max(0, params.cost - params.residualValue);
  const years = Math.max(1, Math.round(params.usefulLifeYears));
  const schedule: { year: number; charge: number; closingNbv: number }[] = [];
  let nbv = params.cost;

  if (params.method === 'straight_line') {
    const annual = depreciable / years;
    for (let y = 1; y <= years; y++) {
      const charge = Math.min(annual, Math.max(0, nbv - params.residualValue));
      nbv -= charge;
      schedule.push({ year: y, charge, closingNbv: Math.max(params.residualValue, nbv) });
    }
  } else {
    const rate = 2 / years;
    for (let y = 1; y <= years; y++) {
      const raw = nbv * rate;
      const charge = y === years ? Math.max(0, nbv - params.residualValue) : Math.min(raw, Math.max(0, nbv - params.residualValue));
      nbv -= charge;
      schedule.push({ year: y, charge, closingNbv: Math.max(params.residualValue, nbv) });
    }
  }

  const annualCharge = schedule[0]?.charge || 0;
  const periodCharge = Math.round(((annualCharge * params.periodMonths) / 12) * 100) / 100;
  return {
    annualCharge,
    periodCharge,
    endingCarryingValue: Math.max(params.residualValue, params.cost - periodCharge),
    schedule,
  };
}

/**
 * Generates IFRS 16 single-lessee initial PV capitalization and first-period amortization + interest.
 */
export function calculateIfrs16LeaseSchedule(params: {
  annualPayment: number;
  termYears: number;
  annualDiscountRatePct: number;
}): {
  presentValue: number;
  periodAmortization: number;
  firstYearInterest: number;
  firstYearPrincipalReduction: number;
  schedule: { year: number; openingLiab: number; interest: number; payment: number; closingLiab: number; rouNbv: number }[];
} {
  const r = params.annualDiscountRatePct / 100;
  const n = Math.max(1, Math.round(params.termYears));
  const pv = r > 0 ? params.annualPayment * ((1 - Math.pow(1 + r, -n)) / r) : params.annualPayment * n;
  const presentValue = Math.round(pv * 100) / 100;
  const periodAmortization = Math.round((presentValue / n) * 100) / 100;

  let liab = presentValue;
  let rou = presentValue;
  const schedule: { year: number; openingLiab: number; interest: number; payment: number; closingLiab: number; rouNbv: number }[] = [];

  for (let y = 1; y <= n; y++) {
    const interest = Math.round(liab * r * 100) / 100;
    const closingLiab = y === n ? 0 : Math.max(0, Math.round((liab + interest - params.annualPayment) * 100) / 100);
    rou = Math.max(0, Math.round((rou - periodAmortization) * 100) / 100);
    schedule.push({
      year: y,
      openingLiab: liab,
      interest,
      payment: params.annualPayment,
      closingLiab,
      rouNbv: rou,
    });
    liab = closingLiab;
  }

  const firstYearInterest = schedule[0]?.interest || 0;
  return {
    presentValue,
    periodAmortization,
    firstYearInterest,
    firstYearPrincipalReduction: Math.round((params.annualPayment - firstYearInterest) * 100) / 100,
    schedule,
  };
}

/**
 * Intelligent Auto-Mapping suggestions for unmapped accounts while flagging recognition/measurement differences.
 */
export function suggestAccountMappings(
  accounts: ChartOfAccount[],
  existingMappings: AccountMapping[],
  sourceFrameworkId: FrameworkId,
  targetFrameworkId: FrameworkId
): MappingSuggestion[] {
  const alreadyMapped = new Set(
    existingMappings
      .filter((m) => m.sourceFrameworkId === sourceFrameworkId && m.targetFrameworkId === targetFrameworkId)
      .map((m) => m.sourceAccountCode)
  );

  const suggestions: MappingSuggestion[] = [];
  for (const acc of accounts) {
    if (acc.frameworkId !== sourceFrameworkId || !acc.isActive || alreadyMapped.has(acc.code)) continue;
    const t = acc.name.toLowerCase();
    let targetCode = '';
    let targetCategory = '';
    let quality: MappingQuality = 'partial';
    let note = 'Verify recognition & measurement alignment before finalizing group reporting.';
    let stdRef = targetFrameworkId === 'ifrs' ? 'IAS 1' : targetFrameworkId === 'uk_gaap' ? 'FRS 102' : 'AUDCIF';

    if (/cash|bank|banque|caisse/.test(t)) {
      targetCode = targetFrameworkId === 'ohada_syscohada' ? '521' : targetFrameworkId === 'uk_gaap' ? '1200' : '1800';
      targetCategory = 'Cash and Cash Equivalents';
      quality = 'exact';
      note = 'Direct cash equivalent mapping.';
      stdRef = targetFrameworkId === 'ifrs' ? 'IAS 7' : stdRef;
    } else if (/client|receiv|debtor/.test(t)) {
      targetCode = targetFrameworkId === 'ohada_syscohada' ? '411' : targetFrameworkId === 'uk_gaap' ? '1100' : '1600';
      targetCategory = 'Trade & Other Receivables';
      quality = 'recognition_difference';
      note = 'Check forward-looking IFRS 9 Expected Credit Loss (ECL) allowance differences.';
      stdRef = 'IFRS 9';
    } else if (/stock|invent|marchand/.test(t)) {
      targetCode = targetFrameworkId === 'ohada_syscohada' ? '311' : targetFrameworkId === 'uk_gaap' ? '1001' : '1500';
      targetCategory = 'Inventories';
      quality = 'exact';
      note = 'Lower of cost and NRV; confirm FIFO / weighted average formula consistency.';
      stdRef = 'IAS 2';
    } else if (/bâtiment|building|matériel|equipment|plant|property|immobilis/.test(t) && acc.classification === 'asset') {
      targetCode = targetFrameworkId === 'ohada_syscohada' ? '244' : targetFrameworkId === 'uk_gaap' ? '0020' : '1100';
      targetCategory = 'Property, Plant and Equipment';
      quality = 'partial';
      note = 'Review useful lives, residual values, and componentization.';
      stdRef = 'IAS 16';
    } else if (/location|rent|lease/.test(t)) {
      targetCode = targetFrameworkId === 'ohada_syscohada' ? '622' : targetFrameworkId === 'uk_gaap' ? '7100' : '1200';
      targetCategory = targetFrameworkId === 'ifrs' ? 'Right-of-Use Asset / Lease Bridge' : 'Operating Lease Expense';
      quality = 'recognition_difference';
      note = 'Capitalization required under IFRS 16 & amended FRS 102 Sec 20 vs expensed under FRS 105 / simple OHADA rentals.';
      stdRef = 'IFRS 16';
    } else if (/fournisseur|creditor|payable/.test(t)) {
      targetCode = targetFrameworkId === 'ohada_syscohada' ? '401' : targetFrameworkId === 'uk_gaap' ? '2100' : '2500';
      targetCategory = 'Trade and Other Payables';
      quality = 'exact';
      note = 'Direct equivalent current liability.';
      stdRef = targetFrameworkId === 'ifrs' ? 'IFRS 9' : stdRef;
    } else if (/capital/.test(t) && acc.classification === 'equity') {
      targetCode = targetFrameworkId === 'ohada_syscohada' ? '101' : targetFrameworkId === 'uk_gaap' ? '3000' : '3100';
      targetCategory = 'Share Capital';
      quality = 'exact';
      note = 'Direct equity instrument mapping.';
      stdRef = 'IAS 32';
    } else if (/vente|turnover|revenue|service/.test(t) && acc.classification === 'revenue') {
      targetCode = targetFrameworkId === 'ohada_syscohada' ? '701' : targetFrameworkId === 'uk_gaap' ? '4000' : '4100';
      targetCategory = 'Revenue from Contracts';
      quality = 'partial';
      note = 'Confirm performance obligations and transfer-of-control timing.';
      stdRef = 'IFRS 15';
    } else if (/amort|deprec|dotation/.test(t)) {
      targetCode = targetFrameworkId === 'ohada_syscohada' ? '681' : targetFrameworkId === 'uk_gaap' ? '8000' : '5300';
      targetCategory = 'Depreciation & Amortization';
      quality = 'partial';
      note = 'Align statutory fiscal vs economic useful-life charges.';
      stdRef = 'IAS 16';
    } else if (/salaire|wage|personnel|rémunér|cnps|paye/.test(t) && acc.classification === 'expense') {
      targetCode = targetFrameworkId === 'ohada_syscohada' ? '661' : targetFrameworkId === 'uk_gaap' ? '7000' : '5200';
      targetCategory = 'Employee Benefit Expense';
      quality = 'partial';
      note = 'Verify defined benefit & end-of-service indemnity accrual obligations (IAS 19).';
      stdRef = 'IAS 19';
    } else if (/deferred tax|impôt/.test(t)) {
      targetCode = targetFrameworkId === 'ohada_syscohada' ? '891' : targetFrameworkId === 'uk_gaap' ? '2400' : '2300';
      targetCategory = 'Income / Deferred Taxation';
      quality = 'recognition_difference';
      note = 'Deferred tax prohibited under FRS 105; temporary vs timing-difference-plus check required.';
      stdRef = 'IAS 12';
    }

    if (targetCategory) {
      suggestions.push({
        sourceAccountCode: acc.code,
        sourceAccountName: acc.name,
        targetFrameworkId,
        targetAccountCode: targetCode,
        targetCategory,
        mappingQuality: quality,
        treatmentNote: note,
        standardRef: stdRef,
      });
    }
  }
  return suggestions;
}

export function runComplianceValidation(
  org: Organization,
  accounts: ChartOfAccount[],
  mappings: AccountMapping[],
  policies: AccountingPolicySetting[],
  journals: JournalEntry[],
  adjustments: GaapAdjustmentEntry[]
): ComplianceCheckItem[] {
  const checks: ComplianceCheckItem[] = [];

  const activeAccounts = accounts.filter((a) => a.isActive && a.frameworkId === org.primaryFrameworkId);
  const missingReq = accounts.filter((a) => a.isRequired && !a.isActive && a.frameworkId === org.primaryFrameworkId);
  checks.push({
    id: 'req_accounts',
    category: 'Chart of Accounts',
    label: 'Required framework accounts active',
    status: activeAccounts.length === 0 ? 'issue' : missingReq.length > 0 ? 'warning' : 'pass',
    detail:
      activeAccounts.length === 0
        ? 'No active accounts loaded for the selected framework.'
        : missingReq.length > 0
        ? `${missingReq.length} required account(s) deactivated: ${missingReq.map((m) => m.code).join(', ')}`
        : `All required ${activeAccounts.length} active framework accounts configured.`,
  });

  const unbalanced = journals.filter((j) => Math.abs(j.totalDebit - j.totalCredit) >= 0.01);
  checks.push({
    id: 'journal_balance',
    category: 'Ledger Integrity',
    label: 'Double-entry journal balance verification',
    status: unbalanced.length > 0 ? 'issue' : 'pass',
    detail:
      unbalanced.length > 0
        ? `${unbalanced.length} unbalanced journal entry(ies) detected.`
        : journals.length > 0
        ? `All ${journals.length} journal entries balance strictly (debits equal credits).`
        : 'No journal entries posted yet for this period.',
  });

  const mappedCodes = new Set(mappings.filter((m) => m.sourceFrameworkId === org.primaryFrameworkId).map((m) => m.sourceAccountCode));
  const unmappedCount = activeAccounts.filter((a) => !mappedCodes.has(a.code)).length;
  checks.push({
    id: 'account_mapping',
    category: 'Multi-GAAP Mapping',
    label: 'Cross-framework account mapping coverage',
    status: mappedCodes.size === 0 ? 'warning' : unmappedCount > 0 ? 'warning' : 'pass',
    detail:
      mappedCodes.size === 0
        ? 'No cross-framework account mappings configured yet.'
        : `${mappedCodes.size} mapped · ${unmappedCount} active accounts remain unmapped for external GAAP reporting.`,
  });

  if (org.primaryFrameworkId === 'uk_gaap' && org.frameworkVariant === 'FRS_105') {
    const dtPostings = journals.filter((j) => j.lines.some((l) => l.accountCode === '2400' || /deferred tax/i.test(l.accountName)));
    const dtOpening = accounts.filter(
      (a) =>
        a.frameworkId === org.primaryFrameworkId &&
        (a.code === '2400' || /deferred tax/i.test(a.name)) &&
        Math.abs(a.openingBalance || 0) >= 0.01
    );
    const totalViolations = dtPostings.length + dtOpening.length;
    checks.push({
      id: 'frs105_deferred_tax',
      category: 'Framework Rules',
      label: 'FRS 105 prohibition on deferred tax',
      status: totalViolations > 0 ? 'issue' : 'pass',
      detail:
        totalViolations > 0
          ? `${dtPostings.length} journal(s) and ${dtOpening.length} opening balance account(s) reference deferred tax, which is prohibited under FRS 105.`
          : 'No prohibited deferred tax or revaluation entries detected under FRS 105.',
    });
  }

  checks.push({
    id: 'policy_disclosures',
    category: 'Disclosures',
    label: 'Accounting policy disclosures documented',
    status: policies.length >= 2 ? 'pass' : 'warning',
    detail:
      policies.length >= 2
        ? `${policies.length} documented policies separating official standards from internal policies.`
        : 'Add key accounting policy disclosures (depreciation, revenue, inventory) before statement sign-off.',
  });

  const draftAdj = adjustments.filter((a) => a.status !== 'approved');
  checks.push({
    id: 'gaap_adjustments',
    category: 'Reconciliation',
    label: 'Multi-GAAP adjustment layer approvals',
    status: draftAdj.length > 0 ? 'warning' : 'pass',
    detail:
      draftAdj.length > 0
        ? `${draftAdj.length} adjustment entry(ies) awaiting final reviewer approval.`
        : adjustments.length > 0
        ? 'All recorded Multi-GAAP adjustment entries are approved.'
        : 'No pending adjustment entries outstanding.',
  });

  const upcoming = STANDARDS_EFFECTIVE_DATES_SEED.filter(
    (d) =>
      d.effectiveFrom >= '2026-01-01' &&
      (d.frameworkId === org.primaryFrameworkId ||
        (org.primaryFrameworkId === 'ias_component' && d.frameworkId === 'ifrs'))
  );
  if (upcoming.length > 0) {
    checks.push({
      id: 'upcoming_standards',
      category: 'Effective Dates',
      label: 'Upcoming or recent standard transition readiness',
      status: 'warning',
      detail: upcoming.map((u) => `${u.standardReference} (effective ${u.effectiveFrom})`).join(' · '),
    });
  }

  return checks;
}

export function exportRowsToCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (/[",\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
    return str;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Parses a single RFC 4180 CSV row, preserving commas inside quoted fields and unescaping doubled quotes. */
export function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}
