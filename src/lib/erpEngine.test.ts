import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEInvoiceUblJson,
  buildMonthlyDepreciationBatch,
  compute13WeekCashForecast,
  computeAgingSummary,
  computeBudgetVsActual,
  computeDimensionalPnl,
  computeGroupConsolidation,
  computeOhadaTaxSummary,
  computeUkMtdVatBoxes,
  computeWeightedAveragePurchase,
  matchBankLineToJournal,
  matchBankLineToRule,
  parseBankStatementFile,
} from './erpEngine.ts';
import type {
  BankMatchRule,
  ChartOfAccount,
  CommercialDocument,
  FixedAssetRecord,
  InventoryItem,
  JournalEntry,
  Organization,
} from '../types/accounting.ts';

const baseOrg: Organization = {
  id: 'org_cm',
  ownerId: 'u1',
  name: 'Douala Test SA',
  country: 'Cameroon',
  regulatoryJurisdiction: 'OHADA',
  functionalCurrency: 'XAF',
  presentationCurrency: 'XAF',
  fiscalYear: '2026',
  primaryFrameworkId: 'ohada_syscohada',
  frameworkVariant: 'normal',
  onboardingComplete: true,
};

const sampleAccounts: ChartOfAccount[] = [
  { id: 'a1', ownerId: 'u1', frameworkId: 'ohada_syscohada', code: '521', name: 'Banque', classification: 'asset', normalBalance: 'debit', isActive: true, isRequired: true, cashFlowCategory: 'cash' },
  { id: 'a2', ownerId: 'u1', frameworkId: 'ohada_syscohada', code: '411', name: 'Clients', classification: 'asset', normalBalance: 'debit', isActive: true, isRequired: true, cashFlowCategory: 'operating' },
  { id: 'a3', ownerId: 'u1', frameworkId: 'ohada_syscohada', code: '101', name: 'Capital', classification: 'equity', normalBalance: 'credit', isActive: true, isRequired: true, cashFlowCategory: 'financing' },
  { id: 'a4', ownerId: 'u1', frameworkId: 'ohada_syscohada', code: '701', name: 'Ventes', classification: 'revenue', normalBalance: 'credit', isActive: true, isRequired: true, cashFlowCategory: 'none' },
  { id: 'a5', ownerId: 'u1', frameworkId: 'ohada_syscohada', code: '601', name: 'Achats', classification: 'expense', normalBalance: 'debit', isActive: true, isRequired: true, cashFlowCategory: 'none' },
];

const sampleDocs: CommercialDocument[] = [
  {
    id: 'inv1', ownerId: 'u1', docType: 'invoice', docNumber: 'INV-1', contactId: 'c1', contactName: 'Alpha',
    issueDate: '2026-01-01', dueDate: '2026-01-15', currency: 'XAF',
    subtotal: 1000, taxTotal: 192.5, total: 1192.5, paidAmount: 0, status: 'issued',
    lines: [{ description: 'Item', accountCode: '701', quantity: 1, unitPrice: 1000, taxRatePct: 19.25, lineTotal: 1000 }],
  },
  {
    id: 'inv2', ownerId: 'u1', docType: 'invoice', docNumber: 'INV-2', contactId: 'c2', contactName: 'Beta',
    issueDate: '2026-02-01', dueDate: '2026-03-30', currency: 'XAF',
    subtotal: 500, taxTotal: 96.25, total: 596.25, paidAmount: 96.25, status: 'partially_paid',
    lines: [{ description: 'Svc', accountCode: '701', quantity: 1, unitPrice: 500, taxRatePct: 19.25, lineTotal: 500 }],
  },
  {
    id: 'bil1', ownerId: 'u1', docType: 'bill', docNumber: 'BILL-1', contactId: 'v1', contactName: 'Vendor',
    issueDate: '2026-01-10', dueDate: '2026-02-10', currency: 'XAF',
    subtotal: 200, taxTotal: 38.5, total: 238.5, paidAmount: 0, status: 'issued',
    lines: [{ description: 'Supply', accountCode: '601', quantity: 1, unitPrice: 200, taxRatePct: 19.25, lineTotal: 200 }],
  },
];

const sampleJournals: JournalEntry[] = [
  {
    id: 'j1', ownerId: 'u1', frameworkId: 'ohada_syscohada', entryNumber: 'VT-1', date: '2026-01-05', period: '2026-01',
    journalCode: 'VT', description: 'Sales', status: 'posted', totalDebit: 1000, totalCredit: 1000, preparedBy: 'Alice',
    lines: [
      { accountCode: '521', accountName: 'Banque', debit: 1000, credit: 0 },
      { accountCode: '701', accountName: 'Ventes', debit: 0, credit: 1000, dimensionTag: 'DLA' },
    ],
  },
  {
    id: 'j2', ownerId: 'u1', frameworkId: 'ohada_syscohada', entryNumber: 'AC-1', date: '2026-01-12', period: '2026-01',
    journalCode: 'AC', description: 'Purchases', status: 'posted', totalDebit: 400, totalCredit: 400, preparedBy: 'Alice',
    lines: [
      { accountCode: '601', accountName: 'Achats', debit: 400, credit: 0, dimensionTag: 'DLA' },
      { accountCode: '521', accountName: 'Banque', debit: 0, credit: 400 },
    ],
  },
];

describe('ERP Engine', () => {
  it('computes AR aging buckets accurately', () => {
    const aging = computeAgingSummary(sampleDocs, 'invoice', '2026-03-01');
    assert.equal(aging.openCount, 2);
    assert.equal(aging.days31to60, 1192.5);
    assert.equal(aging.current, 500);
    assert.equal(aging.totalOpen, 1692.5);
  });

  it('parses CSV, OFX, and MT940 bank statements', () => {
    const csv = 'Date,Description,Reference,Amount\n2026-03-01,"Bank Fee",REF1,-150.50\n2026-03-02,Client Receipt,REF2,1000';
    const csvRows = parseBankStatementFile(csv);
    assert.equal(csvRows.length, 2);
    assert.equal(csvRows[0].amount, -150.5);
    assert.equal(csvRows[1].reference, 'REF2');

    const ofx = '<STMTTRN><DTPOSTED>20260301<TRNAMT>-45.00<FITID>FIT9<NAME>Charges</STMTTRN>';
    const ofxRows = parseBankStatementFile(ofx);
    assert.equal(ofxRows.length, 1);
    assert.equal(ofxRows[0].date, '2026-03-01');
    assert.equal(ofxRows[0].amount, -45);

    const mt940 = ':61:2603050305C1250,50\n:86:Wire Transfer Alpha';
    const mtRows = parseBankStatementFile(mt940);
    assert.equal(mtRows.length, 1);
    assert.equal(mtRows[0].amount, 1250.5);
    assert.equal(mtRows[0].description, 'Wire Transfer Alpha');
  });

  it('matches bank lines to rules and posted GL entries', () => {
    const rules: BankMatchRule[] = [
      { id: 'r1', ownerId: 'u1', name: 'Fees', keyword: 'bank fee', direction: 'outflow', targetAccountCode: '631', isActive: true },
    ];
    assert.equal(matchBankLineToRule({ description: 'Monthly BANK FEE', amount: -50 }, rules)?.id, 'r1');
    assert.equal(matchBankLineToRule({ description: 'Monthly BANK FEE', amount: 50 }, rules), undefined);

    const matched = matchBankLineToJournal(
      { id: 'b1', ownerId: 'u1', bankAccountCode: '521', date: '2026-01-05', description: 'Receipt', amount: 1000, status: 'unmatched' },
      sampleJournals,
      '521'
    );
    assert.equal(matched?.id, 'j1');
  });

  it('computes OHADA TVA/IS, UK MTD VAT boxes, and PEPPOL UBL JSON', () => {
    const ohada = computeOhadaTaxSummary(sampleAccounts, sampleJournals, sampleDocs);
    assert.equal(ohada.tvaCollected, 288.75);
    assert.equal(ohada.tvaDeductible, 38.5);
    assert.equal(ohada.tvaNetPayable, 250.25);
    assert.equal(ohada.isStandard33, 600 * 0.33);
    assert.equal(ohada.minimumPerception, 1000 * 0.022);
    assert.equal(ohada.estimatedIsDue, 198);

    const ukVat = computeUkMtdVatBoxes(sampleDocs, []);
    assert.equal(ukVat.box1VatOnSales, 288.75);
    assert.equal(ukVat.box4VatReclaimed, 38.5);
    assert.equal(ukVat.box5NetVat, 250.25);
    assert.equal(ukVat.box6TotalSalesExVat, 1500);
    assert.equal(ukVat.box7TotalPurchasesExVat, 200);

    const ubl = JSON.parse(buildEInvoiceUblJson(baseOrg, sampleDocs[0]));
    assert.equal(ubl.profile, 'PEPPOL-BIS-3.0 / UBL-2.1');
    assert.equal(ubl.legalMonetaryTotal.taxInclusiveAmount, 1192.5);
  });

  it('computes budget variance, 13-week cash forecast, and dimensional P&L', () => {
    const rows = computeBudgetVsActual(
      sampleAccounts,
      sampleJournals,
      [{ id: 'b1', ownerId: 'u1', fiscalYear: '2026', period: '2026', accountCode: '701', accountName: 'Ventes', budgetAmount: 800, dimensionTag: 'DLA' }],
      '2026',
      'DLA'
    );
    const revRow = rows.find((r) => r.accountCode === '701');
    assert.equal(revRow?.variance, 200);

    const forecast = compute13WeekCashForecast(5000, sampleDocs, [], '2026-03-01');
    assert.equal(forecast.length, 13);
    assert.equal(forecast[0].inflows, 1192.5);
    assert.equal(forecast[0].outflows, 238.5);

    const dimPnl = computeDimensionalPnl(sampleAccounts, sampleJournals);
    assert.equal(dimPnl[0].dimensionTag, 'DLA');
    assert.equal(dimPnl[0].netResult, 600);
  });

  it('builds balanced monthly depreciation batch and weighted-average inventory cost', () => {
    const assets: FixedAssetRecord[] = [
      {
        id: 'ast1', ownerId: 'u1', assetKind: 'ppe', tag: 'FA-1', name: 'Press', category: 'Machinery',
        acquisitionDate: '2026-01-01', cost: 12000, residualValue: 0, usefulLifeYears: 5,
        method: 'straight_line', accumulatedDepreciation: 0, status: 'active',
        assetAccountCode: '241', accumDepAccountCode: '284', depExpenseAccountCode: '681',
      },
    ];
    const batch = buildMonthlyDepreciationBatch(assets, '2026-03');
    assert.equal(batch.totalCharge, 200);
    assert.equal(batch.lines.reduce((s, l) => s + l.debit, 0), batch.lines.reduce((s, l) => s + l.credit, 0));

    const item: InventoryItem = {
      id: 'sku1', ownerId: 'u1', sku: 'A', name: 'Beans', unit: 'kg',
      quantityOnHand: 10, averageUnitCost: 100, inventoryAccountCode: '311', cogsAccountCode: '601',
      reorderLevel: 5, isActive: true,
    };
    const wac = computeWeightedAveragePurchase(item, 10, 140);
    assert.equal(wac.newQty, 20);
    assert.equal(wac.newAvgCost, 120);
    assert.equal(wac.totalPurchaseCost, 1400);
  });

  it('consolidates multiple entities with NCI ownership and IC eliminations', () => {
    const subOrg: Organization = { ...baseOrg, id: 'org_sub', name: 'Sub Ltd', functionalCurrency: 'GBP' };
    const result = computeGroupConsolidation(
      [
        { org: baseOrg, accounts: sampleAccounts, journals: sampleJournals, ownershipPct: 100 },
        {
          org: subOrg,
          accounts: sampleAccounts,
          journals: sampleJournals,
          ownershipPct: 80,
          fxToGroup: { id: 'fx', ownerId: 'u1', period: '2026', fromCurrency: 'GBP', toCurrency: 'XAF', closingRate: 2, averageRate: 2, equityRate: 2 },
        },
      ],
      'XAF',
      { icAssetsEliminated: 300, icLiabEliminated: 300, icRevenueEliminated: 100, icExpenseEliminated: 100 }
    );
    assert.equal(result.consolidatedAssets, 1500);
    assert.equal(result.consolidatedNetIncome, 1800);
    assert.equal(result.totalNciIncome, 240);
  });

  it('does not double-count TVA/VAT on linked commercial document journals and parses swapped CSV headers', () => {
    const swappedCsv = 'Description,Date,Amount\n"Client Wire",2026-03-10,750.25';
    const parsed = parseBankStatementFile(swappedCsv);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].description, 'Client Wire');
    assert.equal(parsed[0].date, '2026-03-10');
    assert.equal(parsed[0].amount, 750.25);

    const linkedDoc: CommercialDocument = {
      ...sampleDocs[0],
      linkedJournalId: 'je_linked_1',
    };
    const linkedJe: JournalEntry = {
      id: 'je_linked_1', ownerId: 'u1', frameworkId: 'ohada_syscohada', entryNumber: 'VT-L1', date: '2026-01-01',
      period: '2026-01', journalCode: 'VT', description: 'Auto-posted invoice', status: 'posted',
      totalDebit: 1192.5, totalCredit: 1192.5, preparedBy: 'Alice',
      lines: [
        { accountCode: '411', accountName: 'Clients', debit: 1192.5, credit: 0 },
        { accountCode: '701', accountName: 'Ventes', debit: 0, credit: 1000 },
        { accountCode: '4431', accountName: 'TVA facturée', debit: 0, credit: 192.5 },
      ],
    };
    const standaloneJe: JournalEntry = {
      id: 'je_standalone', ownerId: 'u1', frameworkId: 'ohada_syscohada', entryNumber: 'OD-1', date: '2026-01-02',
      period: '2026-01', journalCode: 'OD', description: 'Manual VAT adj', status: 'posted',
      totalDebit: 50, totalCredit: 50, preparedBy: 'Alice',
      lines: [
        { accountCode: '4451', accountName: 'TVA récupérable', debit: 50, credit: 0 },
        { accountCode: '521', accountName: 'Banque', debit: 0, credit: 50 },
      ],
    };

    const ohada = computeOhadaTaxSummary(sampleAccounts, [linkedJe, standaloneJe], [linkedDoc]);
    assert.equal(ohada.tvaCollected, 192.5);
    assert.equal(ohada.tvaDeductible, 50);

    const ukVat = computeUkMtdVatBoxes([linkedDoc], [linkedJe, standaloneJe]);
    assert.equal(ukVat.box1VatOnSales, 192.5);
    assert.equal(ukVat.box4VatReclaimed, 50);
  });
});
