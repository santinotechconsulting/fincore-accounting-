import {
  BankMatchRule,
  BankStatementLine,
  BudgetLine,
  ChartOfAccount,
  CommercialDocument,
  FixedAssetRecord,
  FxRate,
  InventoryItem,
  JournalEntry,
  JournalLine,
  Organization,
  RecurringTemplate,
} from '../types/accounting';
import {
  buildFinancialStatements,
  calculateDepreciationSchedule,
  FinancialStatementsResult,
  parseCsvLine,
  translateFinancialStatements,
} from './accountingEngine';

// ---------- 1. AR / AP Aging Engine ----------
export interface AgingBucketSummary {
  docType: 'invoice' | 'bill';
  current: number;
  days1to30: number;
  days31to60: number;
  days61to90: number;
  over90: number;
  totalOpen: number;
  openCount: number;
  byContact: {
    contactId: string;
    contactName: string;
    current: number;
    days1to30: number;
    days31to60: number;
    days61to90: number;
    over90: number;
    total: number;
  }[];
}

export function computeAgingSummary(
  docs: CommercialDocument[],
  docType: 'invoice' | 'bill',
  asOfDate: string
): AgingBucketSummary {
  const asOfMs = Date.parse(asOfDate) || Date.now();
  const byContactMap = new Map<
    string,
    {
      contactId: string;
      contactName: string;
      current: number;
      days1to30: number;
      days31to60: number;
      days61to90: number;
      over90: number;
      total: number;
    }
  >();

  let current = 0;
  let days1to30 = 0;
  let days31to60 = 0;
  let days61to90 = 0;
  let over90 = 0;
  let openCount = 0;

  for (const d of docs) {
    if (d.docType !== docType) continue;
    if (d.status === 'draft' || d.status === 'paid' || d.status === 'void') continue;
    const balance = Math.max(0, d.total - d.paidAmount);
    if (balance < 0.01) continue;
    openCount += 1;

    const dueMs = Date.parse(d.dueDate) || asOfMs;
    const daysPastDue = Math.floor((asOfMs - dueMs) / (1000 * 60 * 60 * 24));

    const entry = byContactMap.get(d.contactId) || {
      contactId: d.contactId,
      contactName: d.contactName,
      current: 0,
      days1to30: 0,
      days31to60: 0,
      days61to90: 0,
      over90: 0,
      total: 0,
    };

    if (daysPastDue <= 0) {
      current += balance;
      entry.current += balance;
    } else if (daysPastDue <= 30) {
      days1to30 += balance;
      entry.days1to30 += balance;
    } else if (daysPastDue <= 60) {
      days31to60 += balance;
      entry.days31to60 += balance;
    } else if (daysPastDue <= 90) {
      days61to90 += balance;
      entry.days61to90 += balance;
    } else {
      over90 += balance;
      entry.over90 += balance;
    }
    entry.total += balance;
    byContactMap.set(d.contactId, entry);
  }

  return {
    docType,
    current,
    days1to30,
    days31to60,
    days61to90,
    over90,
    totalOpen: current + days1to30 + days31to60 + days61to90 + over90,
    openCount,
    byContact: Array.from(byContactMap.values()).sort((a, b) => b.total - a.total),
  };
}

// ---------- 2. Bank Statement Parsing (CSV / OFX / MT940) & Auto-Matching ----------
export interface ParsedBankRow {
  date: string;
  description: string;
  reference?: string;
  amount: number;
}

export function parseBankStatementFile(content: string): ParsedBankRow[] {
  const trimmed = content.trim();
  if (!trimmed) return [];

  // OFX format (<STMTTRN> blocks)
  if (/<STMTTRN>/i.test(trimmed)) {
    const blocks = trimmed.split(/<STMTTRN>/i).slice(1);
    const out: ParsedBankRow[] = [];
    for (const block of blocks) {
      const dtMatch = block.match(/<DTPOSTED>(\d{8})/i);
      const amtMatch = block.match(/<TRNAMT>([-+]?\d+(?:\.\d+)?)/i);
      const nameMatch = block.match(/<NAME>([^<\r\n]+)/i);
      const memoMatch = block.match(/<MEMO>([^<\r\n]+)/i);
      const fitMatch = block.match(/<FITID>([^<\r\n]+)/i);
      if (!amtMatch) continue;
      const rawDate = dtMatch?.[1];
      const date = rawDate
        ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`
        : new Date().toISOString().slice(0, 10);
      out.push({
        date,
        description: (memoMatch?.[1] || nameMatch?.[1] || 'Bank transaction').trim().slice(0, 300),
        reference: fitMatch?.[1]?.trim().slice(0, 80),
        amount: Number(amtMatch[1]) || 0,
      });
    }
    return out;
  }

  // Basic MT940 format (:61: transaction line + optional :86: narrative)
  if (/:61:/i.test(trimmed)) {
    const lines = trimmed.split(/\r?\n/);
    const out: ParsedBankRow[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      const m = lines[i].match(/^:61:(\d{6})(?:\d{4})?(C|D|CR|DR)(\d+[,.]\d{0,2})/i);
      if (!m) continue;
      const yy = m[1].slice(0, 2);
      const mm = m[1].slice(2, 4);
      const dd = m[1].slice(4, 6);
      const sign = m[2].toUpperCase().startsWith('D') ? -1 : 1;
      const amt = Number(m[3].replace(',', '.')) || 0;
      const next = lines[i + 1] || '';
      const desc = next.startsWith(':86:') ? next.slice(4).trim() : 'MT940 movement';
      out.push({
        date: `20${yy}-${mm}-${dd}`,
        description: desc.slice(0, 300),
        amount: sign * amt,
      });
    }
    return out;
  }

  // CSV format: date, description, reference (opt), amount
  const rows = trimmed.split(/\r?\n/).filter((r) => r.trim().length > 0);
  if (rows.length < 2) return [];
  const header = parseCsvLine(rows[0]).map((h) => h.toLowerCase());
  const rawDateIdx = header.findIndex((h) => h.includes('date'));
  const rawDescIdx = header.findIndex((h) => h.includes('desc') || h.includes('nar') || h.includes('memo') || h.includes('libell'));
  const dateIdx = rawDateIdx >= 0 ? rawDateIdx : 0;
  const descIdx = rawDescIdx >= 0 ? rawDescIdx : (dateIdx === 1 ? 0 : 1);
  const refIdx = header.findIndex((h) => h.includes('ref'));
  const amtIdx = header.findIndex((h) => h.includes('amount') || h.includes('montant'));
  const drIdx = header.findIndex((h) => h.includes('debit') || h.includes('débit'));
  const crIdx = header.findIndex((h) => h.includes('credit') || h.includes('crédit'));

  const out: ParsedBankRow[] = [];
  for (const raw of rows.slice(1)) {
    const cols = parseCsvLine(raw);
    const date = (cols[dateIdx] || '').slice(0, 16) || new Date().toISOString().slice(0, 10);
    const description = (cols[descIdx] || 'Statement line').slice(0, 300);
    let amount = 0;
    if (amtIdx >= 0) {
      amount = Number((cols[amtIdx] || '0').replace(/[^0-9.-]/g, '')) || 0;
    } else if (drIdx >= 0 || crIdx >= 0) {
      const dr = drIdx >= 0 ? Number((cols[drIdx] || '0').replace(/[^0-9.-]/g, '')) || 0 : 0;
      const cr = crIdx >= 0 ? Number((cols[crIdx] || '0').replace(/[^0-9.-]/g, '')) || 0 : 0;
      amount = cr - dr;
    }
    if (amount === 0 && !description) continue;
    out.push({
      date,
      description,
      reference: refIdx >= 0 ? cols[refIdx]?.slice(0, 80) : undefined,
      amount,
    });
  }
  return out;
}

export function matchBankLineToRule(
  line: { description: string; amount: number },
  rules: BankMatchRule[]
): BankMatchRule | undefined {
  const desc = line.description.toLowerCase();
  for (const r of rules) {
    if (!r.isActive) continue;
    if (r.direction === 'inflow' && line.amount < 0) continue;
    if (r.direction === 'outflow' && line.amount > 0) continue;
    if (r.keyword.trim() && desc.includes(r.keyword.trim().toLowerCase())) {
      return r;
    }
  }
  return undefined;
}

export function matchBankLineToJournal(
  line: BankStatementLine,
  journals: JournalEntry[],
  bankAccountCode: string
): JournalEntry | undefined {
  for (const je of journals) {
    if (je.status === 'draft') continue;
    const bankLine = je.lines.find((l) => l.accountCode === bankAccountCode);
    if (!bankLine) continue;
    const netCash = (Number(bankLine.debit) || 0) - (Number(bankLine.credit) || 0);
    if (Math.abs(netCash - line.amount) < 0.01) {
      return je;
    }
  }
  return undefined;
}

// ---------- 3. Tax Filing Engines (Cameroon OHADA TVA/IS/DSF & UK MTD VAT) ----------
export interface OhadaTaxSummary {
  tvaCollected: number;
  tvaDeductible: number;
  tvaNetPayable: number;
  revenueTaxable: number;
  preTaxProfit: number;
  isStandard33: number;
  minimumPerception: number;
  estimatedIsDue: number;
  airWithholding: number;
}

export function computeOhadaTaxSummary(
  accounts: ChartOfAccount[],
  journals: JournalEntry[],
  docs: CommercialDocument[]
): OhadaTaxSummary {
  let tvaCollected = 0;
  let tvaDeductible = 0;
  let airWithholding = 0;

  const linkedJournalIds = new Set(
    docs
      .filter((d) => d.status !== 'draft' && d.status !== 'void' && d.linkedJournalId)
      .map((d) => d.linkedJournalId as string)
  );

  for (const d of docs) {
    if (d.status === 'draft' || d.status === 'void') continue;
    if (d.docType === 'invoice') tvaCollected += d.taxTotal;
    if (d.docType === 'bill') tvaDeductible += d.taxTotal;
  }

  for (const je of journals) {
    if (je.status === 'draft') continue;
    const isLinkedDoc = linkedJournalIds.has(je.id);
    for (const l of je.lines) {
      const code = l.accountCode;
      // Skip 443/445 on journals already accounted for by commercial_documents to prevent double-counting TVA
      if (!isLinkedDoc && code.startsWith('443')) tvaCollected += (Number(l.credit) || 0) - (Number(l.debit) || 0);
      if (!isLinkedDoc && code.startsWith('445')) tvaDeductible += (Number(l.debit) || 0) - (Number(l.credit) || 0);
      if (code.startsWith('447')) airWithholding += (Number(l.credit) || 0) - (Number(l.debit) || 0);
    }
  }

  let revenueTaxable = 0;
  let expenses = 0;
  const classMap = new Map(accounts.map((a) => [a.code, a.classification]));
  for (const je of journals) {
    if (je.status === 'draft') continue;
    for (const l of je.lines) {
      const cls = classMap.get(l.accountCode);
      if (cls === 'revenue') revenueTaxable += (Number(l.credit) || 0) - (Number(l.debit) || 0);
      if (cls === 'expense') expenses += (Number(l.debit) || 0) - (Number(l.credit) || 0);
    }
  }

  const preTaxProfit = revenueTaxable - expenses;
  const isStandard33 = Math.max(0, preTaxProfit * 0.33);
  // Cameroon Regime du Reel minimum de perception: 2.2% of turnover (approx incl. CAC)
  const minimumPerception = Math.max(0, revenueTaxable * 0.022);
  const estimatedIsDue = Math.max(isStandard33, minimumPerception);

  return {
    tvaCollected,
    tvaDeductible,
    tvaNetPayable: tvaCollected - tvaDeductible,
    revenueTaxable,
    preTaxProfit,
    isStandard33,
    minimumPerception,
    estimatedIsDue,
    airWithholding,
  };
}

export interface UkVatBoxSummary {
  box1VatOnSales: number;
  box2VatOnAcquisitions: number;
  box3TotalVatDue: number;
  box4VatReclaimed: number;
  box5NetVat: number;
  box6TotalSalesExVat: number;
  box7TotalPurchasesExVat: number;
  box8TotalSuppliesEuExVat: number;
  box9TotalAcquisitionsEuExVat: number;
}

export function computeUkMtdVatBoxes(
  docs: CommercialDocument[],
  journals: JournalEntry[]
): UkVatBoxSummary {
  let box1 = 0;
  let box4 = 0;
  let box6 = 0;
  let box7 = 0;

  for (const d of docs) {
    if (d.status === 'draft' || d.status === 'void') continue;
    if (d.docType === 'invoice') {
      box1 += d.taxTotal;
      box6 += d.subtotal;
    } else {
      box4 += d.taxTotal;
      box7 += d.subtotal;
    }
  }

  // Fallback/additive capture from standalone VAT journal entries (skip linked invoice/bill journals)
  const linkedJournalIds = new Set(
    docs
      .filter((d) => d.status !== 'draft' && d.status !== 'void' && d.linkedJournalId)
      .map((d) => d.linkedJournalId as string)
  );
  for (const je of journals) {
    if (je.status === 'draft' || linkedJournalIds.has(je.id)) continue;
    for (const l of je.lines) {
      if (!/vat|tva/i.test(l.accountName)) continue;
      if (/input|reclaim|deduct|récup/i.test(l.accountName)) {
        box4 += (Number(l.debit) || 0) - (Number(l.credit) || 0);
      } else if (/output|sales|collect|payable|fact/i.test(l.accountName)) {
        box1 += (Number(l.credit) || 0) - (Number(l.debit) || 0);
      } else {
        box1 += Math.max(0, Number(l.credit) || 0);
        box4 += Math.max(0, Number(l.debit) || 0);
      }
    }
  }

  const box2 = 0;
  const box3 = box1 + box2;
  const box5 = box3 - box4;

  return {
    box1VatOnSales: box1,
    box2VatOnAcquisitions: box2,
    box3TotalVatDue: box3,
    box4VatReclaimed: box4,
    box5NetVat: box5,
    box6TotalSalesExVat: box6,
    box7TotalPurchasesExVat: box7,
    box8TotalSuppliesEuExVat: 0,
    box9TotalAcquisitionsEuExVat: 0,
  };
}

export function buildEInvoiceUblJson(org: Organization, doc: CommercialDocument): string {
  return JSON.stringify(
    {
      profile: 'PEPPOL-BIS-3.0 / UBL-2.1',
      documentType: doc.docType === 'invoice' ? 'CommercialInvoice' : 'SupplierBill',
      id: doc.docNumber,
      issueDate: doc.issueDate,
      dueDate: doc.dueDate,
      currencyCode: doc.currency,
      accountingSupplierParty:
        doc.docType === 'invoice'
          ? { name: org.name, registrationId: org.registrationNumber || '', country: org.country }
          : { name: doc.contactName },
      accountingCustomerParty:
        doc.docType === 'invoice'
          ? { name: doc.contactName }
          : { name: org.name, registrationId: org.registrationNumber || '', country: org.country },
      lines: doc.lines.map((l, i) => ({
        lineId: String(i + 1),
        description: l.description,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        taxPercent: l.taxRatePct,
        lineExtensionAmount: l.lineTotal,
        dimensionTag: l.dimensionTag || undefined,
      })),
      legalMonetaryTotal: {
        taxExclusiveAmount: doc.subtotal,
        taxAmount: doc.taxTotal,
        taxInclusiveAmount: doc.total,
        payableAmount: Math.max(0, doc.total - doc.paidAmount),
      },
    },
    null,
    2
  );
}

// ---------- 4. Budget vs. Actual & 13-Week Cash Flow Forecast ----------
export interface BudgetVarianceRow {
  accountCode: string;
  accountName: string;
  classification: string;
  budget: number;
  actual: number;
  variance: number;
  variancePct: number | null;
}

export function computeBudgetVsActual(
  accounts: ChartOfAccount[],
  journals: JournalEntry[],
  budgets: BudgetLine[],
  fiscalYear: string,
  dimensionFilter = 'all'
): BudgetVarianceRow[] {
  const budgetByCode = new Map<string, number>();
  for (const b of budgets) {
    if (b.fiscalYear !== fiscalYear) continue;
    if (dimensionFilter !== 'all' && b.dimensionTag !== dimensionFilter) continue;
    budgetByCode.set(b.accountCode, (budgetByCode.get(b.accountCode) || 0) + b.budgetAmount);
  }

  const actualByCode = new Map<string, number>();
  const accMap = new Map(accounts.map((a) => [a.code, a]));

  for (const je of journals) {
    if (je.status === 'draft') continue;
    for (const l of je.lines) {
      if (dimensionFilter !== 'all' && l.dimensionTag !== dimensionFilter) continue;
      const acc = accMap.get(l.accountCode);
      const val =
        acc?.normalBalance === 'credit'
          ? (Number(l.credit) || 0) - (Number(l.debit) || 0)
          : (Number(l.debit) || 0) - (Number(l.credit) || 0);
      actualByCode.set(l.accountCode, (actualByCode.get(l.accountCode) || 0) + val);
    }
  }

  const codes = new Set([...budgetByCode.keys(), ...actualByCode.keys()]);
  const rows: BudgetVarianceRow[] = [];
  for (const code of codes) {
    const acc = accMap.get(code);
    if (!acc || (acc.classification !== 'revenue' && acc.classification !== 'expense')) continue;
    const budget = budgetByCode.get(code) || 0;
    const actual = actualByCode.get(code) || 0;
    const variance =
      acc.classification === 'revenue' ? actual - budget : budget - actual; // positive = favorable
    rows.push({
      accountCode: code,
      accountName: acc.name,
      classification: acc.classification,
      budget,
      actual,
      variance,
      variancePct: budget !== 0 ? ((actual - budget) / Math.abs(budget)) * 100 : null,
    });
  }
  return rows.sort((a, b) => a.accountCode.localeCompare(b.accountCode));
}

export interface WeeklyCashForecastPoint {
  weekLabel: string;
  weekStart: string;
  inflows: number;
  outflows: number;
  netFlow: number;
  closingCash: number;
}

export function compute13WeekCashForecast(
  openingCash: number,
  docs: CommercialDocument[],
  recurring: RecurringTemplate[],
  startDate: string
): WeeklyCashForecastPoint[] {
  const startMs = Date.parse(startDate) || Date.now();
  const points: WeeklyCashForecastPoint[] = [];
  let running = openingCash;

  for (let w = 0; w < 13; w += 1) {
    const wStart = startMs + w * 7 * 86_400_000;
    const wEnd = wStart + 7 * 86_400_000;
    let inflows = 0;
    let outflows = 0;

    for (const d of docs) {
      if (d.status === 'draft' || d.status === 'paid' || d.status === 'void') continue;
      const dueMs = Date.parse(d.dueDate) || startMs;
      const openAmt = Math.max(0, d.total - d.paidAmount);
      const inBucket = w === 0 ? dueMs < wEnd : dueMs >= wStart && dueMs < wEnd;
      if (inBucket) {
        if (d.docType === 'invoice') inflows += openAmt;
        else outflows += openAmt;
      }
    }

    for (const tpl of recurring) {
      if (!tpl.isActive) continue;
      const nextMs = Date.parse(tpl.nextRunDate) || startMs;
      const total = tpl.lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
      const stepDays = tpl.frequency === 'monthly' ? 30 : tpl.frequency === 'quarterly' ? 91 : 365;
      for (let k = 0; k < 4; k += 1) {
        const runMs = nextMs + k * stepDays * 86_400_000;
        if (runMs >= wStart && runMs < wEnd) {
          outflows += total;
        }
      }
    }

    const netFlow = inflows - outflows;
    running += netFlow;
    points.push({
      weekLabel: `W${w + 1}`,
      weekStart: new Date(wStart).toISOString().slice(0, 10),
      inflows,
      outflows,
      netFlow,
      closingCash: running,
    });
  }
  return points;
}

// ---------- 5. Dimensional P&L ----------
export interface DimensionPnlRow {
  dimensionTag: string;
  revenue: number;
  expense: number;
  netResult: number;
}

export function computeDimensionalPnl(
  accounts: ChartOfAccount[],
  journals: JournalEntry[]
): DimensionPnlRow[] {
  const accMap = new Map(accounts.map((a) => [a.code, a.classification]));
  const map = new Map<string, DimensionPnlRow>();

  for (const je of journals) {
    if (je.status === 'draft') continue;
    for (const l of je.lines) {
      const cls = accMap.get(l.accountCode);
      if (cls !== 'revenue' && cls !== 'expense') continue;
      const tag = l.dimensionTag?.trim() || 'Untagged';
      const row = map.get(tag) || { dimensionTag: tag, revenue: 0, expense: 0, netResult: 0 };
      if (cls === 'revenue') row.revenue += (Number(l.credit) || 0) - (Number(l.debit) || 0);
      if (cls === 'expense') row.expense += (Number(l.debit) || 0) - (Number(l.credit) || 0);
      row.netResult = row.revenue - row.expense;
      map.set(tag, row);
    }
  }
  return Array.from(map.values()).sort((a, b) => b.netResult - a.netResult);
}

// ---------- 6. Fixed Asset Monthly Depreciation Batch Builder ----------
export function buildMonthlyDepreciationBatch(
  assets: FixedAssetRecord[],
  period: string
): { lines: JournalLine[]; updates: { assetId: string; addAmount: number }[]; totalCharge: number } {
  const lines: JournalLine[] = [];
  const updates: { assetId: string; addAmount: number }[] = [];
  let totalCharge = 0;

  for (const a of assets) {
    if (a.status !== 'active') continue;
    const remaining = Math.max(0, a.cost - a.residualValue - a.accumulatedDepreciation);
    if (remaining < 0.01) continue;
    const sched = calculateDepreciationSchedule({
      cost: a.cost,
      residualValue: a.residualValue,
      usefulLifeYears: a.usefulLifeYears,
      method: a.method,
      periodMonths: 1,
    });
    const charge = Math.min(remaining, Math.round(sched.periodCharge * 100) / 100);
    if (charge <= 0) continue;

    lines.push({
      accountCode: a.depExpenseAccountCode,
      accountName: `Depreciation — ${a.name}`,
      debit: charge,
      credit: 0,
      memo: `${period} ${a.tag}`,
    });
    lines.push({
      accountCode: a.accumDepAccountCode,
      accountName: `Accum. Depr. — ${a.name}`,
      debit: 0,
      credit: charge,
      memo: `${period} ${a.tag}`,
    });
    updates.push({ assetId: a.id, addAmount: charge });
    totalCharge += charge;
  }

  return { lines, updates, totalCharge: Math.round(totalCharge * 100) / 100 };
}

// ---------- 7. Inventory Weighted-Average Costing (IAS 2 / OHADA Class 3) ----------
export function computeWeightedAveragePurchase(
  item: InventoryItem,
  addQty: number,
  unitCost: number
): { newQty: number; newAvgCost: number; totalPurchaseCost: number } {
  const totalPurchaseCost = addQty * unitCost;
  const oldVal = item.quantityOnHand * item.averageUnitCost;
  const newQty = item.quantityOnHand + addQty;
  const newAvgCost = newQty > 0 ? (oldVal + totalPurchaseCost) / newQty : unitCost;
  return {
    newQty,
    newAvgCost: Math.round(newAvgCost * 100) / 100,
    totalPurchaseCost: Math.round(totalPurchaseCost * 100) / 100,
  };
}

// ---------- 8. Group Consolidation & Intercompany Elimination ----------
export interface ConsolidationEntityInput {
  org: Organization;
  accounts: ChartOfAccount[];
  journals: JournalEntry[];
  ownershipPct: number;
  fxToGroup?: FxRate;
}

export interface ConsolidationResult {
  groupCurrency: string;
  entities: {
    orgId: string;
    name: string;
    framework: string;
    ownershipPct: number;
    fxRate: number;
    totalAssets: number;
    totalLiabilities: number;
    totalEquity: number;
    netIncome: number;
    nciShareEquity: number;
    nciShareIncome: number;
  }[];
  eliminations: {
    icAssetsEliminated: number;
    icLiabEliminated: number;
    icRevenueEliminated: number;
    icExpenseEliminated: number;
  };
  consolidatedAssets: number;
  consolidatedLiabilities: number;
  consolidatedEquity: number;
  consolidatedNetIncome: number;
  totalNciEquity: number;
  totalNciIncome: number;
}

export function computeGroupConsolidation(
  inputs: ConsolidationEntityInput[],
  groupCurrency: string,
  elim: {
    icAssetsEliminated: number;
    icLiabEliminated: number;
    icRevenueEliminated: number;
    icExpenseEliminated: number;
  }
): ConsolidationResult {
  const entities = inputs.map((item) => {
    const fwAccounts = item.accounts.filter((a) => a.frameworkId === item.org.primaryFrameworkId);
    let st: FinancialStatementsResult = buildFinancialStatements(
      item.org,
      fwAccounts,
      item.journals,
      false
    );
    let fxRate = 1;
    if (item.org.functionalCurrency !== groupCurrency && item.fxToGroup) {
      st = translateFinancialStatements(st, item.fxToGroup);
      fxRate = item.fxToGroup.closingRate;
    }
    const pct = Math.min(100, Math.max(0, item.ownershipPct));
    const nciPct = (100 - pct) / 100;
    return {
      orgId: item.org.id,
      name: item.org.name,
      framework: item.org.primaryFrameworkId,
      ownershipPct: pct,
      fxRate,
      totalAssets: st.totalAssets,
      totalLiabilities: st.totalLiabilities,
      totalEquity: st.totalEquity,
      netIncome: st.netIncome,
      nciShareEquity: st.totalEquity * nciPct,
      nciShareIncome: st.netIncome * nciPct,
    };
  });

  const sumAssets = entities.reduce((s, e) => s + e.totalAssets, 0) - elim.icAssetsEliminated;
  const sumLiab = entities.reduce((s, e) => s + e.totalLiabilities, 0) - elim.icLiabEliminated;
  const totalNciEquity = entities.reduce((s, e) => s + e.nciShareEquity, 0);
  const totalNciIncome = entities.reduce((s, e) => s + e.nciShareIncome, 0);
  const sumEquity = entities.reduce((s, e) => s + e.totalEquity, 0) - (elim.icAssetsEliminated - elim.icLiabEliminated);
  const sumIncome =
    entities.reduce((s, e) => s + e.netIncome, 0) -
    elim.icRevenueEliminated +
    elim.icExpenseEliminated;

  return {
    groupCurrency,
    entities,
    eliminations: elim,
    consolidatedAssets: sumAssets,
    consolidatedLiabilities: sumLiab,
    consolidatedEquity: sumEquity,
    consolidatedNetIncome: sumIncome,
    totalNciEquity,
    totalNciIncome,
  };
}
