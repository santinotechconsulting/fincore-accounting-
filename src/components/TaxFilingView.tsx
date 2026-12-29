import { useMemo, useState } from 'react';
import { Download, FileCheck2, ReceiptText } from 'lucide-react';
import {
  ChartOfAccount,
  CommercialDocument,
  JournalEntry,
  Organization,
} from '../types/accounting';
import { formatMoney } from '../data/frameworksCatalog';
import {
  buildEInvoiceUblJson,
  computeOhadaTaxSummary,
  computeUkMtdVatBoxes,
} from '../lib/erpEngine';

interface Props {
  org: Organization;
  accounts: ChartOfAccount[];
  journals: JournalEntry[];
  documents: CommercialDocument[];
}

type Tab = 'ohada' | 'uk_mtd' | 'einvoice';

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: `${mime};charset=utf-8;` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function TaxFilingView({ org, accounts, journals, documents }: Props) {
  const defaultTab: Tab =
    org.primaryFrameworkId === 'uk_gaap' || org.primaryFrameworkId === 'uk_adopted_ifrs'
      ? 'uk_mtd'
      : 'ohada';
  const [tab, setTab] = useState<Tab>(defaultTab);
  const [previewDocId, setPreviewDocId] = useState<string | null>(null);

  const currency = org.functionalCurrency;
  const fwAccounts = useMemo(
    () => accounts.filter((a) => a.frameworkId === org.primaryFrameworkId),
    [accounts, org.primaryFrameworkId]
  );

  const ohadaTax = useMemo(
    () => computeOhadaTaxSummary(fwAccounts, journals, documents),
    [fwAccounts, journals, documents]
  );

  const ukVat = useMemo(
    () => computeUkMtdVatBoxes(documents, journals),
    [documents, journals]
  );

  const previewDoc = documents.find((d) => d.id === previewDocId) || null;
  const previewJson = useMemo(
    () => (previewDoc ? buildEInvoiceUblJson(org, previewDoc) : ''),
    [org, previewDoc]
  );

  const exportOhadaDsfJson = () => {
    const payload = {
      standard: 'OHADA SYSCOHADA — DGI Cameroun (DSF / TVA / IS)',
      entity: org.name,
      registrationNumber: org.registrationNumber || '',
      fiscalYear: org.fiscalYear,
      currency,
      tva1925: {
        collected: ohadaTax.tvaCollected,
        deductible: ohadaTax.tvaDeductible,
        netPayable: ohadaTax.tvaNetPayable,
      },
      withholdingAIR: ohadaTax.airWithholding,
      corporateTaxIS: {
        taxableTurnover: ohadaTax.revenueTaxable,
        preTaxProfit: ohadaTax.preTaxProfit,
        standard33Pct: ohadaTax.isStandard33,
        minimumPerception2_2Pct: ohadaTax.minimumPerception,
        estimatedIsDue: ohadaTax.estimatedIsDue,
      },
      generatedAt: new Date().toISOString(),
    };
    downloadFile(
      `${org.name.replace(/\s+/g, '_')}-DSF-${org.fiscalYear}.json`,
      JSON.stringify(payload, null, 2),
      'application/json'
    );
  };

  const exportOhadaCsv = () => {
    const rows = [
      ['Metric', 'Currency', 'Amount'],
      ['TVA Collectée (19.25%)', currency, ohadaTax.tvaCollected.toFixed(2)],
      ['TVA Déductible', currency, ohadaTax.tvaDeductible.toFixed(2)],
      ['TVA Nette à Payer / Crédit', currency, ohadaTax.tvaNetPayable.toFixed(2)],
      ['Retenue AIR / Acompte', currency, ohadaTax.airWithholding.toFixed(2)],
      ['Chiffre d’Affaires Taxable', currency, ohadaTax.revenueTaxable.toFixed(2)],
      ['Résultat avant IS', currency, ohadaTax.preTaxProfit.toFixed(2)],
      ['IS Standard (33%)', currency, ohadaTax.isStandard33.toFixed(2)],
      ['Minimum de Perception (2.2%)', currency, ohadaTax.minimumPerception.toFixed(2)],
      ['IS Estimé Dû', currency, ohadaTax.estimatedIsDue.toFixed(2)],
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadFile(`${org.name.replace(/\s+/g, '_')}-TVA-IS-${org.fiscalYear}.csv`, csv, 'text/csv');
  };

  const exportUkVatCsv = () => {
    const rows = [
      ['Box', 'Description', 'Currency', 'Amount'],
      ['Box 1', 'VAT due on sales and other outputs', currency, ukVat.box1VatOnSales.toFixed(2)],
      ['Box 2', 'VAT due on acquisitions from EU member states', currency, ukVat.box2VatOnAcquisitions.toFixed(2)],
      ['Box 3', 'Total VAT due (Box 1 + Box 2)', currency, ukVat.box3TotalVatDue.toFixed(2)],
      ['Box 4', 'VAT reclaimed on purchases and other inputs', currency, ukVat.box4VatReclaimed.toFixed(2)],
      ['Box 5', 'Net VAT to pay HMRC or reclaim (Box 3 - Box 4)', currency, ukVat.box5NetVat.toFixed(2)],
      ['Box 6', 'Total value of sales ex VAT', currency, ukVat.box6TotalSalesExVat.toFixed(2)],
      ['Box 7', 'Total value of purchases ex VAT', currency, ukVat.box7TotalPurchasesExVat.toFixed(2)],
      ['Box 8', 'Total value of goods supplied to EU ex VAT', currency, ukVat.box8TotalSuppliesEuExVat.toFixed(2)],
      ['Box 9', 'Total value of goods acquired from EU ex VAT', currency, ukVat.box9TotalAcquisitionsEuExVat.toFixed(2)],
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadFile(`${org.name.replace(/\s+/g, '_')}-MTD-VAT-${org.fiscalYear}.csv`, csv, 'text/csv');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500">Statutory Tax Schedules · TVA, IS, DSF, UK MTD VAT &amp; E-Invoicing</p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-900">Tax Filing &amp; E-Invoicing</h2>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70">
          {([
            ['ohada', 'OHADA TVA / IS / DSF'],
            ['uk_mtd', 'UK MTD VAT (9-Box)'],
            ['einvoice', 'Peppol / UBL E-Invoices'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                tab === key ? 'bg-white text-slate-900' : 'text-slate-600'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'ohada' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-600">
              Computed from issued commercial documents and posted GL accounts (443x TVA Collectée, 445x TVA Déductible, 447x AIR). Regime du Réel minimum de perception calculated at 2.2% of turnover vs. 33% corporate tax (IS).
            </p>
            <div className="flex gap-2">
              <button
                onClick={exportOhadaCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
              <button
                onClick={exportOhadaDsfJson}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 cursor-pointer whitespace-nowrap"
              >
                <FileCheck2 className="w-3.5 h-3.5" /> Export DSF JSON
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="p-4">
              <div className="text-xs text-slate-500">TVA Collectée (19.25%)</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">
                {formatMoney(ohadaTax.tvaCollected, currency)}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">TVA Déductible</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">
                {formatMoney(ohadaTax.tvaDeductible, currency)}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">
                {ohadaTax.tvaNetPayable >= 0 ? 'Net TVA Payable' : 'TVA Credit Carried Forward'}
              </div>
              <div className={`mt-1 text-xl font-semibold font-mono tabular-nums ${ohadaTax.tvaNetPayable >= 0 ? 'text-amber-800' : 'text-emerald-800'}`}>
                {formatMoney(Math.abs(ohadaTax.tvaNetPayable), currency)}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">Estimated IS Due</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">
                {formatMoney(ohadaTax.estimatedIsDue, currency)}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-900">
              Corporate Tax (IS) &amp; Minimum de Perception Worksheet — FY {org.fiscalYear}
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 px-4">Line Item</th>
                  <th className="py-2.5 px-4">Basis / Rule</th>
                  <th className="py-2.5 px-4 text-right">Amount ({currency})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-2.5 px-4 font-medium">Taxable Turnover (Chiffre d’Affaires)</td>
                  <td className="py-2.5 px-4 font-mono text-slate-500">Posted Class 7 revenue</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(ohadaTax.revenueTaxable, currency)}</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium">Pre-Tax Accounting Profit / (Loss)</td>
                  <td className="py-2.5 px-4 font-mono text-slate-500">Revenue − Expenses</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(ohadaTax.preTaxProfit, currency)}</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium">Standard Corporate Tax (IS)</td>
                  <td className="py-2.5 px-4 font-mono text-slate-500">33% × positive pre-tax profit</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(ohadaTax.isStandard33, currency)}</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium">Minimum de Perception (Régime du Réel)</td>
                  <td className="py-2.5 px-4 font-mono text-slate-500">2.2% × turnover (incl. CAC approx.)</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(ohadaTax.minimumPerception, currency)}</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium">AIR / Advance Withholding Credits</td>
                  <td className="py-2.5 px-4 font-mono text-slate-500">Account 447x</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(ohadaTax.airWithholding, currency)}</td>
                </tr>
                <tr className="bg-slate-50 font-semibold">
                  <td className="py-3 px-4">Higher of IS (33%) or Minimum Perception (2.2%)</td>
                  <td className="py-3 px-4 font-mono text-slate-600">
                    {ohadaTax.isStandard33 >= ohadaTax.minimumPerception ? 'Standard IS applies' : 'Minimum de perception applies'}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-900">
                    {formatMoney(ohadaTax.estimatedIsDue, currency)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'uk_mtd' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-600">
              HMRC Making Tax Digital (MTD) 9-box return generated directly from issued invoices, bills, and standalone VAT journal entries (digital links preserved; verify prior to portal submission).
            </p>
            <button
              onClick={exportUkVatCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" /> Export MTD CSV
            </button>
          </div>

          <div className="bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 px-4 w-24">Box</th>
                  <th className="py-2.5 px-4">HMRC Return Description</th>
                  <th className="py-2.5 px-4 text-right">Amount ({currency})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[
                  ['Box 1', 'VAT due on sales and other outputs', ukVat.box1VatOnSales],
                  ['Box 2', 'VAT due on acquisitions from EU member states', ukVat.box2VatOnAcquisitions],
                  ['Box 3', 'Total VAT due (sum of Boxes 1 and 2)', ukVat.box3TotalVatDue],
                  ['Box 4', 'VAT reclaimed on purchases and other inputs', ukVat.box4VatReclaimed],
                  ['Box 5', ukVat.box5NetVat >= 0 ? 'Net VAT to pay HMRC' : 'Net VAT to reclaim from HMRC', ukVat.box5NetVat],
                  ['Box 6', 'Total value of sales and all other outputs excluding VAT', ukVat.box6TotalSalesExVat],
                  ['Box 7', 'Total value of purchases and all other inputs excluding VAT', ukVat.box7TotalPurchasesExVat],
                  ['Box 8', 'Total value of all supplies of goods and related costs ex VAT (NI/EU)', ukVat.box8TotalSuppliesEuExVat],
                  ['Box 9', 'Total value of all acquisitions of goods and related costs ex VAT (NI/EU)', ukVat.box9TotalAcquisitionsEuExVat],
                ].map(([box, desc, val]) => (
                  <tr key={String(box)} className={box === 'Box 5' || box === 'Box 3' ? 'bg-slate-50 font-semibold' : ''}>
                    <td className="py-2.5 px-4 font-mono text-slate-900">{box}</td>
                    <td className="py-2.5 px-4 text-slate-700">{desc}</td>
                    <td className={`py-2.5 px-4 text-right font-mono tabular-nums ${box === 'Box 5' ? 'text-emerald-900' : 'text-slate-900'}`}>
                      {formatMoney(Number(val), currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'einvoice' && (
        <div className="space-y-4">
          <p className="text-xs text-slate-600">
            Structured PEPPOL BIS 3.0 / UBL 2.1 JSON exports generated directly from your issued AR invoices and AP bills.
          </p>
          <div className="bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 px-4">Document</th>
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4">Counterparty</th>
                  <th className="py-2.5 px-4">Issued</th>
                  <th className="py-2.5 px-4 text-right">Total</th>
                  <th className="py-2.5 px-4 text-right">UBL Export</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {documents.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Issue an invoice or bill in AR / AP &amp; Invoicing to generate e-invoices.
                    </td>
                  </tr>
                ) : (
                  documents.map((d) => (
                    <tr key={d.id}>
                      <td className="py-2.5 px-4 font-mono font-medium text-slate-900">{d.docNumber}</td>
                      <td className="py-2.5 px-4 font-mono">{d.docType}</td>
                      <td className="py-2.5 px-4">{d.contactName}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-600">{d.issueDate}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(d.total, currency)}</td>
                      <td className="py-2.5 px-4 text-right space-x-3 whitespace-nowrap">
                        <button
                          onClick={() => setPreviewDocId(previewDocId === d.id ? null : d.id)}
                          className="text-slate-700 hover:text-slate-900 cursor-pointer"
                        >
                          <ReceiptText className="w-3.5 h-3.5 inline mr-1" />
                          {previewDocId === d.id ? 'Hide' : 'Preview'}
                        </button>
                        <button
                          onClick={() =>
                            downloadFile(
                              `${d.docNumber}-peppol-ubl.json`,
                              buildEInvoiceUblJson(org, d),
                              'application/json'
                            )
                          }
                          className="text-emerald-900 font-semibold hover:underline cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 inline mr-1" />
                          JSON
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {previewDoc && (
            <div className="bg-slate-900 text-slate-100 border border-slate-800 p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-mono text-emerald-300">
                  {previewDoc.docNumber} — PEPPOL BIS 3.0 / UBL 2.1 Preview
                </span>
                <button
                  onClick={() => setPreviewDocId(null)}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Close
                </button>
              </div>
              <pre className="text-[11px] font-mono overflow-x-auto max-h-80 leading-relaxed">{previewJson}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
