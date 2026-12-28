import { useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { AccountingStandard } from '../types/accounting';
import {
  ACCOUNTING_STANDARDS_SEED,
  FRAMEWORK_VERSIONS_SEED,
  STANDARDS_EFFECTIVE_DATES_SEED,
} from '../data/standardsLibrary';
import { syncMasterStandardsCatalogToFirestore } from '../lib/firestoreService';

interface Props {
  userEmail: string;
}

export function StandardsLibraryView({ userEmail }: Props) {
  const [tab, setTab] = useState<'standards' | 'dates' | 'versions'>('standards');
  const [search, setSearch] = useState('');
  const [fwFilter, setFwFilter] = useState('all');
  const [selected, setSelected] = useState<AccountingStandard | null>(ACCOUNTING_STANDARDS_SEED[0]);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  const isAdminEmail = userEmail === 'santinoweb06@gmail.com';

  const filtered = ACCOUNTING_STANDARDS_SEED.filter((s) => {
    const matchFw = fwFilter === 'all' || s.frameworkId === fwFilter;
    const q = search.trim().toLowerCase();
    const matchQ =
      !q ||
      s.reference.toLowerCase().includes(q) ||
      s.name.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q);
    return matchFw && matchQ;
  });

  const handleSyncCatalog = async () => {
    setSyncing(true);
    setSyncMsg(null);
    try {
      const count = await syncMasterStandardsCatalogToFirestore();
      setSyncMsg(`Synchronized ${count} catalog records to Firestore master collections.`);
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : 'Unable to sync catalog (admin access required).');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500">
            Effective-Dated Standards Library · Official standards distinguished from internal policies
          </p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-900">Accounting Standards Library</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70">
            <button onClick={() => setTab('standards')} className={`px-3 py-1.5 text-xs font-medium cursor-pointer ${tab === 'standards' ? 'bg-white text-slate-900' : 'text-slate-600'}`}>
              Standards ({ACCOUNTING_STANDARDS_SEED.length})
            </button>
            <button onClick={() => setTab('dates')} className={`px-3 py-1.5 text-xs font-medium cursor-pointer ${tab === 'dates' ? 'bg-white text-slate-900' : 'text-slate-600'}`}>
              Effective Dates
            </button>
            <button onClick={() => setTab('versions')} className={`px-3 py-1.5 text-xs font-medium cursor-pointer ${tab === 'versions' ? 'bg-white text-slate-900' : 'text-slate-600'}`}>
              Version History
            </button>
          </div>
          {isAdminEmail && (
            <button
              onClick={handleSyncCatalog}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} /> Sync Master Catalog
            </button>
          )}
        </div>
      </div>

      {syncMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
          {syncMsg}
        </div>
      )}

      {tab === 'standards' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search IAS 16, IFRS 18, FRS 105…"
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 bg-white w-64"
              />
            </div>
            <select
              value={fwFilter}
              onChange={(e) => setFwFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 bg-white"
            >
              <option value="all">All Frameworks</option>
              <option value="ohada_syscohada">OHADA / SYSCOHADA</option>
              <option value="uk_gaap">UK GAAP (FRS 102 / 105)</option>
              <option value="uk_adopted_ifrs">UK-adopted IFRS</option>
              <option value="ifrs">IFRS Standards</option>
              <option value="ias_component">IAS Standards (under IFRS)</option>
            </select>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white border border-slate-200 divide-y divide-slate-200 max-h-[640px] overflow-y-auto">
              {filtered.map((std) => {
                const isSel = selected?.id === std.id;
                return (
                  <button
                    key={std.id}
                    onClick={() => setSelected(std)}
                    className={`w-full text-left p-4 transition-colors cursor-pointer ${
                      isSel ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-emerald-900">{std.reference}</span>
                      <span
                        className={`text-xs ${
                          std.supersededStatus === 'upcoming'
                            ? 'text-amber-700 font-medium'
                            : std.supersededStatus === 'amended'
                            ? 'text-slate-600'
                            : 'text-slate-500'
                        }`}
                      >
                        {std.supersededStatus} · {std.effectiveDate}
                      </span>
                    </div>
                    <div className="mt-1 text-sm font-medium text-slate-900">{std.name}</div>
                  </button>
                );
              })}
            </div>

            <div className="lg:col-span-7 bg-white border border-slate-200 p-6">
              {selected ? (
                <div className="space-y-5">
                  <div className="pb-4 border-b border-slate-200">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 font-mono">
                      <span>{selected.reference} · Version {selected.version}</span>
                      <span>Official Standard · Effective {selected.effectiveDate}</span>
                    </div>
                    <h3 className="mt-1.5 text-xl font-semibold text-slate-900">{selected.name}</h3>
                    <p className="mt-2 text-sm text-slate-700 leading-relaxed">{selected.description}</p>
                  </div>

                  <dl className="divide-y divide-slate-200 text-sm">
                    <div className="py-3">
                      <dt className="text-xs font-medium text-slate-500">Applicable Reporting Periods</dt>
                      <dd className="mt-1 text-slate-900">{selected.applicablePeriods}</dd>
                    </div>
                    <div className="py-3">
                      <dt className="text-xs font-medium text-slate-500">Accounting Treatment</dt>
                      <dd className="mt-1 text-slate-900 leading-relaxed">{selected.accountingTreatment}</dd>
                    </div>
                    <div className="py-3">
                      <dt className="text-xs font-medium text-slate-500">Recognition Rules</dt>
                      <dd className="mt-1 text-slate-900 leading-relaxed">{selected.recognitionRules}</dd>
                    </div>
                    <div className="py-3">
                      <dt className="text-xs font-medium text-slate-500">Measurement Rules</dt>
                      <dd className="mt-1 text-slate-900 leading-relaxed">{selected.measurementRules}</dd>
                    </div>
                    <div className="py-3">
                      <dt className="text-xs font-medium text-slate-500">Disclosure Requirements</dt>
                      <dd className="mt-1 text-slate-900 leading-relaxed">{selected.disclosureRequirements}</dd>
                    </div>
                    <div className="py-3">
                      <dt className="text-xs font-medium text-slate-500">Implementation Notes</dt>
                      <dd className="mt-1 text-slate-700 leading-relaxed">{selected.implementationNotes}</dd>
                    </div>
                  </dl>
                </div>
              ) : (
                <p className="text-sm text-slate-500">Select a standard from the list to inspect its effective dates and accounting rules.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'dates' && (
        <div className="bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Standard</th>
                <th className="py-3 px-4">Effective From</th>
                <th className="py-3 px-4">Early Adoption</th>
                <th className="py-3 px-4">Impact</th>
                <th className="py-3 px-4">Change Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {STANDARDS_EFFECTIVE_DATES_SEED.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">{d.standardReference}</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">{d.effectiveFrom}</td>
                  <td className="py-3 px-4 text-slate-700">{d.earlyAdoptionAllowed ? 'Permitted' : 'Not applicable'}</td>
                  <td className={`py-3 px-4 capitalize font-medium ${d.impactLevel === 'high' ? 'text-amber-700' : 'text-slate-600'}`}>{d.impactLevel}</td>
                  <td className="py-3 px-4 text-slate-700 max-w-lg">{d.changeSummary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'versions' && (
        <div className="bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Framework</th>
                <th className="py-3 px-4">Version</th>
                <th className="py-3 px-4">Release Date</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {FRAMEWORK_VERSIONS_SEED.map((v) => (
                <tr key={v.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">{v.frameworkId}</td>
                  <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">{v.versionNumber}</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-600">{v.releaseDate}</td>
                  <td className={`py-3 px-4 capitalize font-medium ${v.status === 'upcoming' ? 'text-amber-700' : 'text-emerald-800'}`}>{v.status}</td>
                  <td className="py-3 px-4 text-slate-700 max-w-lg">{v.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
