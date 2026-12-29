import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  ArrowLeftRight,
  BarChart3,
  BookMarked,
  BookOpen,
  Boxes,
  Building2,
  ClipboardCheck,
  FileSpreadsheet,
  GitCompare,
  Landmark,
  Layers,
  LayoutDashboard,
  ListTree,
  LogOut,
  Menu,
  Network,
  Package,
  Plus,
  ReceiptText,
  Scale,
  X,
} from 'lucide-react';
import { auth, googleProvider } from './lib/firebase';
import {
  EMPTY_ERP_BUNDLE,
  ErpBundle,
  loadErpBundle,
} from './lib/erpService';
import {
  ensureUserProfile,
  loadMoreJournalEntries,
  loadOrganizationBundle,
  loadOrganizations,
  OrganizationBundle,
  updateActiveOrg,
} from './lib/firestoreService';
import {
  buildFinancialStatements,
  runComplianceValidation,
} from './lib/accountingEngine';
import { getFrameworkDisplayName } from './data/frameworksCatalog';
import {
  buildDemoBundle,
  buildDemoErpBundle,
  buildDemoOrganizations,
  clearDemoSession,
  DEMO_EXPIRY_LABEL,
  DEMO_LOGIN_EMAIL,
  getDemoTimeRemaining,
  hasActiveDemoSession,
  isDemoExpired,
  saveDemoSession,
  validateDemoCredentials,
  validateDemoToken,
} from './lib/demoAccess';
import { AppSection, Organization } from './types/accounting';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthLanding } from './components/AuthLanding';
import { OnboardingWizard } from './components/OnboardingWizard';
import { FrameworkDashboard } from './components/FrameworkDashboard';
import { FrameworkConfigView } from './components/FrameworkConfigView';
import { ChartOfAccountsView } from './components/ChartOfAccountsView';
import { JournalLedgerView } from './components/JournalLedgerView';
import { FinancialReportsView } from './components/FinancialReportsView';
import { MultiGaapView } from './components/MultiGaapView';
import { StandardsLibraryView } from './components/StandardsLibraryView';
import { FrameworkSwitchingView } from './components/FrameworkSwitchingView';
import { ComplianceValidationView } from './components/ComplianceValidationView';
import { OrganizationSettingsView } from './components/OrganizationSettingsView';
import { SubLedgerView } from './components/SubLedgerView';
import { BankReconView } from './components/BankReconView';
import { AssetsLeasesView } from './components/AssetsLeasesView';
import { InventoryView } from './components/InventoryView';
import { PlanningAnalyticsView } from './components/PlanningAnalyticsView';
import { TaxFilingView } from './components/TaxFilingView';
import { ConsolidationView } from './components/ConsolidationView';

interface NavItem {
  id: AppSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'Core Ledger' | 'Operations' | 'Planning & Tax' | 'Group & Governance';
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Core Ledger' },
  { id: 'coa', label: 'Chart of Accounts', icon: ListTree, group: 'Core Ledger' },
  { id: 'journals', label: 'Journals & Ledger', icon: BookOpen, group: 'Core Ledger' },
  { id: 'reports', label: 'Financial Reports', icon: FileSpreadsheet, group: 'Core Ledger' },
  { id: 'subledger', label: 'AR / AP & Invoicing', icon: ReceiptText, group: 'Operations' },
  { id: 'banking', label: 'Bank Reconciliation', icon: Landmark, group: 'Operations' },
  { id: 'assets', label: 'Fixed Assets & Leases', icon: Boxes, group: 'Operations' },
  { id: 'inventory', label: 'Inventory & Payroll', icon: Package, group: 'Operations' },
  { id: 'planning', label: 'Budgets & Forecasting', icon: BarChart3, group: 'Planning & Tax' },
  { id: 'tax', label: 'Tax Filing & E-Invoice', icon: Scale, group: 'Planning & Tax' },
  { id: 'multi_gaap', label: 'Multi-GAAP Bridge', icon: GitCompare, group: 'Group & Governance' },
  { id: 'consolidation', label: 'Group Consolidation', icon: Network, group: 'Group & Governance' },
  { id: 'frameworks', label: 'Framework Config', icon: Layers, group: 'Group & Governance' },
  { id: 'switching', label: 'Framework Switch', icon: ArrowLeftRight, group: 'Group & Governance' },
  { id: 'standards', label: 'Standards Library', icon: BookMarked, group: 'Group & Governance' },
  { id: 'compliance', label: 'Compliance Check', icon: ClipboardCheck, group: 'Group & Governance' },
  { id: 'settings', label: 'Organizations', icon: Building2, group: 'Group & Governance' },
];

const NAV_GROUPS: NavItem['group'][] = [
  'Core Ledger',
  'Operations',
  'Planning & Tax',
  'Group & Governance',
];

const EMPTY_BUNDLE: OrganizationBundle = {
  orgFrameworks: [],
  configurations: [],
  accounts: [],
  mappings: [],
  rules: [],
  policies: [],
  templates: [],
  journals: [],
  journalsTruncated: false,
  adjustments: [],
  reconciliations: [],
  changeHistory: [],
  approvals: [],
  fiscalPeriods: [],
  fxRates: [],
  auditLogs: [],
  members: [],
};

function FinCoreApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [demoMode, setDemoMode] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);
  const [demoOpenFromUrl, setDemoOpenFromUrl] = useState(false);

  const [loadingOrgs, setLoadingOrgs] = useState(false);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);

  const [loadingBundle, setLoadingBundle] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [bundle, setBundle] = useState<OrganizationBundle>(EMPTY_BUNDLE);
  const [erpBundle, setErpBundle] = useState<ErpBundle>(EMPTY_ERP_BUNDLE);
  const [section, setSection] = useState<AppSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeOrg = useMemo(
    () => organizations.find((o) => o.id === activeOrgId) || organizations[0] || null,
    [organizations, activeOrgId]
  );

  const enterDemoSandbox = useCallback(() => {
    const demoOrgs = buildDemoOrganizations();
    saveDemoSession();
    setDemoMode(true);
    setDemoError(null);
    setDataError(null);
    setOrganizations(demoOrgs);
    setActiveOrgId(demoOrgs[0].id);
    setBundle(buildDemoBundle(demoOrgs[0]));
    setErpBundle(buildDemoErpBundle(demoOrgs[0]));
    setShowOnboarding(false);
    setSection('dashboard');
  }, []);

  const exitDemoSandbox = useCallback((message?: string) => {
    clearDemoSession();
    setDemoMode(false);
    setOrganizations([]);
    setActiveOrgId(null);
    setBundle(EMPTY_BUNDLE);
    setErpBundle(EMPTY_ERP_BUNDLE);
    setShowOnboarding(false);
    setSection('dashboard');
    if (message) setDemoError(message);
  }, []);

  const refreshOrgs = useCallback(async (preferredOrgId?: string) => {
    if (demoMode) {
      const demoOrgs = buildDemoOrganizations();
      setOrganizations(demoOrgs);
      const next = preferredOrgId && demoOrgs.some((o) => o.id === preferredOrgId) ? preferredOrgId : demoOrgs[0].id;
      setActiveOrgId(next);
      return;
    }
    setLoadingOrgs(true);
    setDataError(null);
    try {
      const list = await loadOrganizations();
      setOrganizations(list);
      if (list.length === 0) {
        setActiveOrgId(null);
      } else if (preferredOrgId && list.some((o) => o.id === preferredOrgId)) {
        setActiveOrgId(preferredOrgId);
      } else {
        setActiveOrgId((prev) => (prev && list.some((o) => o.id === prev) ? prev : list[0].id));
      }
    } catch (err) {
      setDataError(
        err instanceof Error
          ? err.message
          : 'Unable to reach the accounting database. Please check your connection and retry.'
      );
    } finally {
      setLoadingOrgs(false);
    }
  }, [demoMode]);

  const refreshBundle = useCallback(async (orgId?: string) => {
    const targetId = orgId || activeOrg?.id;
    if (!targetId) return;
    if (demoMode) {
      const targetOrg = buildDemoOrganizations().find((o) => o.id === targetId);
      if (targetOrg) {
        setBundle(buildDemoBundle(targetOrg));
        setErpBundle(buildDemoErpBundle(targetOrg));
      }
      return;
    }
    setLoadingBundle(true);
    setDataError(null);
    try {
      const [data, erp] = await Promise.all([
        loadOrganizationBundle(targetId),
        loadErpBundle(targetId),
      ]);
      setBundle(data);
      setErpBundle(erp);
    } catch (err) {
      setDataError(
        err instanceof Error
          ? err.message
          : 'Unable to load organization accounting records. Please retry.'
      );
    } finally {
      setLoadingBundle(false);
    }
  }, [activeOrg?.id, demoMode]);

  const refreshAll = useCallback(async () => {
    await refreshOrgs(activeOrg?.id);
    if (activeOrg?.id) {
      await refreshBundle(activeOrg.id);
    }
  }, [activeOrg?.id, refreshBundle, refreshOrgs]);

  // Check ?demo= URL link or existing valid demo session on initial mount.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlDemoToken = params.get('demo');
    if (urlDemoToken !== null) {
      params.delete('demo');
      const nextSearch = params.toString();
      const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
      const res = validateDemoToken(urlDemoToken);
      if (res.ok) {
        enterDemoSandbox();
      } else {
        setDemoOpenFromUrl(true);
        setDemoError(
          res.reason === 'expired'
            ? `This 14-day demo link expired on ${DEMO_EXPIRY_LABEL} and is no longer usable.`
            : 'Invalid demo access link. Please check your credentials.'
        );
      }
      return;
    }
    if (hasActiveDemoSession()) {
      enterDemoSandbox();
    }
  }, [enterDemoSandbox]);

  // Enforce expiration even if a demo session stays open in a browser tab.
  useEffect(() => {
    if (!demoMode) return;
    const timer = window.setInterval(() => {
      if (isDemoExpired()) {
        exitDemoSandbox(
          `Your 14-day demo access expired on ${DEMO_EXPIRY_LABEL} and is no longer usable.`
        );
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [demoMode, exitDemoSandbox]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      setAuthReady(true);
      if (fbUser) {
        clearDemoSession();
        setDemoMode(false);
        setDemoError(null);
        try {
          const profile = await ensureUserProfile(fbUser);
          await refreshOrgs(profile.activeOrgId);
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Unable to initialize profile.');
        }
      } else if (!hasActiveDemoSession()) {
        setOrganizations([]);
        setActiveOrgId(null);
        setBundle(EMPTY_BUNDLE);
        setErpBundle(EMPTY_ERP_BUNDLE);
      }
    });
    return unsub;
  }, [refreshOrgs]);

  useEffect(() => {
    if (authReady && (user || demoMode) && activeOrg?.id) {
      refreshBundle(activeOrg.id);
    }
  }, [authReady, user, demoMode, activeOrg?.id, refreshBundle]);

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleDemoSignIn = (email: string, code: string) => {
    const res = validateDemoCredentials(email, code);
    if (!res.ok) {
      setDemoError(
        res.reason === 'expired'
          ? `This 14-day demo login expired on ${DEMO_EXPIRY_LABEL} and is no longer usable.`
          : 'Invalid demo email or access code.'
      );
      return;
    }
    enterDemoSandbox();
  };

  const handleSignOut = async () => {
    if (demoMode) {
      exitDemoSandbox();
      return;
    }
    await signOut(auth);
    setShowOnboarding(false);
    setSection('dashboard');
  };

  const handleSwitchOrg = async (orgId: string) => {
    setActiveOrgId(orgId);
    setSection('dashboard');
    setMobileMenuOpen(false);
    if (user && !demoMode) {
      await updateActiveOrg(user.uid, orgId);
    }
  };

  const handleOrgCreated = async (org: Organization) => {
    setShowOnboarding(false);
    await refreshOrgs(org.id);
    setSection('dashboard');
  };

  const handleLoadMoreJournals = async () => {
    if (!activeOrg?.id || !bundle.lastJournalCursor) return;
    try {
      const next = await loadMoreJournalEntries(activeOrg.id, bundle.lastJournalCursor);
      setBundle((prev) => ({
        ...prev,
        journals: [...prev.journals, ...next.items].sort((a, b) => b.date.localeCompare(a.date)),
        journalsTruncated: next.truncated,
        lastJournalCursor: next.cursor,
      }));
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to load older journal entries.');
    }
  };

  const statements = useMemo(() => {
    if (!activeOrg) return null;
    const fwAccounts = bundle.accounts.filter((a) => a.frameworkId === activeOrg.primaryFrameworkId);
    return buildFinancialStatements(activeOrg, fwAccounts, bundle.journals, false);
  }, [activeOrg, bundle.accounts, bundle.journals]);

  const complianceChecks = useMemo(() => {
    if (!activeOrg) return [];
    return runComplianceValidation(
      activeOrg,
      bundle.accounts,
      bundle.mappings,
      bundle.policies,
      bundle.journals,
      bundle.adjustments
    );
  }, [activeOrg, bundle.accounts, bundle.mappings, bundle.policies, bundle.journals, bundle.adjustments]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-600 font-mono">Loading FinCore workspace…</div>
      </div>
    );
  }

  if (!user && !demoMode) {
    return (
      <AuthLanding
        onSignIn={handleSignIn}
        onDemoSignIn={handleDemoSignIn}
        signingIn={signingIn}
        error={authError}
        demoError={demoError}
        initialShowDemo={demoOpenFromUrl}
      />
    );
  }

  if (loadingOrgs && organizations.length === 0) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-600 font-mono">Loading organization environments…</div>
      </div>
    );
  }

  if (!demoMode && (organizations.length === 0 || showOnboarding)) {
    return (
      <OnboardingWizard
        isFirstOrg={organizations.length === 0}
        onCreated={handleOrgCreated}
        onCancel={organizations.length > 0 ? () => setShowOnboarding(false) : undefined}
      />
    );
  }

  if (!activeOrg || !statements) {
    return null;
  }

  const userName = demoMode
    ? 'Demo Evaluator'
    : user?.displayName || user?.email?.split('@')[0] || 'Accountant';
  const userEmailDisplay = demoMode ? DEMO_LOGIN_EMAIL : user?.email || '';
  const demoRemaining = demoMode ? getDemoTimeRemaining() : null;
  const currentNavLabel = NAV_ITEMS.find((n) => n.id === section)?.label || 'Dashboard';

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-slate-900 text-slate-200 border-r border-slate-800 no-print">
        <div className="h-16 px-6 flex items-center justify-between border-b border-slate-800">
          <span className="font-display text-lg font-bold tracking-tight text-white">FinCore</span>
        </div>

        {/* Active Organization Switcher */}
        <div className="px-4 py-4 border-b border-slate-800">
          <label className="block text-[11px] font-medium text-slate-400 mb-1.5">Organization</label>
          <select
            value={activeOrg.id}
            onChange={(e) => handleSwitchOrg(e.target.value)}
            className="w-full px-2.5 py-2 text-xs bg-slate-800 text-white border border-slate-700 focus:outline-none focus:border-emerald-500"
          >
            {organizations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <div className="mt-2 text-[11px] text-slate-400 truncate">
            {getFrameworkDisplayName(activeOrg.primaryFrameworkId, activeOrg.frameworkVariant)} · {activeOrg.presentationCurrency}
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3 py-3 space-y-4 overflow-y-auto">
          {NAV_GROUPS.map((group) => (
            <div key={group}>
              <div className="px-3 mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {group}
              </div>
              <div className="space-y-0.5">
                {NAV_ITEMS.filter((i) => i.group === group).map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setSection(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-emerald-900 text-white'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* User Footer */}
        <div className="p-4 border-t border-slate-800 text-xs">
          <div className="text-slate-200 font-medium truncate">{userName}</div>
          <div className="text-slate-400 truncate mt-0.5">{userEmailDisplay}</div>
          <button
            onClick={handleSignOut}
            className="mt-3 inline-flex items-center gap-1.5 text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" /> {demoMode ? 'Exit Demo' : 'Sign out'}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-64 bg-slate-900 text-slate-200 flex flex-col h-full">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-800">
              <span className="font-display font-bold text-white">FinCore</span>
              <button onClick={() => setMobileMenuOpen(false)} className="text-slate-300 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-medium ${
                      section === item.id ? 'bg-emerald-900 text-white' : 'text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800">
              <button onClick={handleSignOut} className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                <LogOut className="w-3.5 h-3.5" /> Sign out
              </button>
            </div>
          </div>
          <div className="flex-1 bg-black/40" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Breadcrumb Bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-20 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-700 border border-slate-200"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs sm:text-sm text-slate-500 truncate">
              <span className="text-slate-900 font-medium">{activeOrg.name}</span>
              <span className="mx-2 text-slate-300">/</span>
              <span>{currentNavLabel}</span>
            </div>
          </div>
          {!demoMode && (
            <button
              onClick={() => setShowOnboarding(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> New Organization
            </button>
          )}
        </header>

        {demoMode && demoRemaining && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 no-print">
            <span>
              <strong>Demo Evaluation Sandbox (View-Only)</strong> — Expires {DEMO_EXPIRY_LABEL} ({demoRemaining.label}). Sign in with Google to save live records.
            </span>
            <button
              onClick={handleSignOut}
              className="font-semibold underline hover:text-amber-900 cursor-pointer whitespace-nowrap"
            >
              Exit Demo
            </button>
          </div>
        )}

        <main className="flex-1 px-4 py-6 lg:px-8 lg:py-8 max-w-7xl w-full mx-auto">
          {dataError && (
            <div className="mb-6 p-4 bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
              <span>Connection issue while synchronizing accounting records. Your saved data is safe.</span>
              <button
                onClick={() => refreshAll()}
                className="px-3 py-1.5 font-semibold bg-amber-900 text-white hover:bg-amber-800 cursor-pointer whitespace-nowrap"
              >
                Retry Sync
              </button>
            </div>
          )}
          {loadingBundle ? (
            <div className="bg-white border border-slate-200 p-8 text-sm text-slate-500 font-mono">
              Loading {activeOrg.name} accounting records…
            </div>
          ) : (
            <>
              {section === 'dashboard' && (
                <FrameworkDashboard
                  key={activeOrg.id}
                  org={activeOrg}
                  statements={statements}
                  accounts={bundle.accounts}
                  mappings={bundle.mappings}
                  journals={bundle.journals}
                  adjustments={bundle.adjustments}
                  complianceChecks={complianceChecks}
                  onNavigate={setSection}
                />
              )}
              {section === 'frameworks' && (
                <FrameworkConfigView
                  key={activeOrg.id}
                  org={activeOrg}
                  configurations={bundle.configurations}
                  rules={bundle.rules}
                  policies={bundle.policies}
                  templates={bundle.templates}
                  onRefresh={() => refreshBundle(activeOrg.id)}
                />
              )}
              {section === 'coa' && (
                <ChartOfAccountsView
                  key={activeOrg.id}
                  org={activeOrg}
                  accounts={bundle.accounts}
                  mappings={bundle.mappings}
                  onRefresh={() => refreshBundle(activeOrg.id)}
                />
              )}
              {section === 'journals' && (
                <JournalLedgerView
                  key={activeOrg.id}
                  org={activeOrg}
                  accounts={bundle.accounts}
                  journals={bundle.journals}
                  fiscalPeriods={bundle.fiscalPeriods}
                  dimensions={erpBundle.dimensions}
                  journalsTruncated={bundle.journalsTruncated}
                  onLoadMoreJournals={handleLoadMoreJournals}
                  userName={userName}
                  onRefresh={() => refreshBundle(activeOrg.id)}
                />
              )}
              {section === 'subledger' && (
                <SubLedgerView
                  key={activeOrg.id}
                  org={activeOrg}
                  accounts={bundle.accounts}
                  contacts={erpBundle.contacts}
                  documents={erpBundle.commercialDocs}
                  dimensions={erpBundle.dimensions}
                  userName={userName}
                  onRefresh={() => refreshBundle(activeOrg.id)}
                />
              )}
              {section === 'banking' && (
                <BankReconView
                  key={activeOrg.id}
                  org={activeOrg}
                  accounts={bundle.accounts}
                  journals={bundle.journals}
                  bankLines={erpBundle.bankLines}
                  bankRules={erpBundle.bankRules}
                  userName={userName}
                  onRefresh={() => refreshBundle(activeOrg.id)}
                />
              )}
              {section === 'assets' && (
                <AssetsLeasesView
                  key={activeOrg.id}
                  org={activeOrg}
                  accounts={bundle.accounts}
                  assets={erpBundle.fixedAssets}
                  userName={userName}
                  onRefresh={() => refreshBundle(activeOrg.id)}
                />
              )}
              {section === 'inventory' && (
                <InventoryView
                  key={activeOrg.id}
                  org={activeOrg}
                  accounts={bundle.accounts}
                  items={erpBundle.inventoryItems}
                  userName={userName}
                  onRefresh={() => refreshBundle(activeOrg.id)}
                />
              )}
              {section === 'planning' && (
                <PlanningAnalyticsView
                  key={activeOrg.id}
                  org={activeOrg}
                  accounts={bundle.accounts}
                  journals={bundle.journals}
                  documents={erpBundle.commercialDocs}
                  openingCash={statements.endingCash}
                  budgets={erpBundle.budgets}
                  dimensions={erpBundle.dimensions}
                  recurringTemplates={erpBundle.recurringTemplates}
                  userName={userName}
                  onRefresh={() => refreshBundle(activeOrg.id)}
                />
              )}
              {section === 'tax' && (
                <TaxFilingView
                  key={activeOrg.id}
                  org={activeOrg}
                  accounts={bundle.accounts}
                  journals={bundle.journals}
                  documents={erpBundle.commercialDocs}
                />
              )}
              {section === 'consolidation' && (
                <ConsolidationView
                  key={activeOrg.id}
                  activeOrg={activeOrg}
                  organizations={organizations}
                  activeAccounts={bundle.accounts}
                  activeJournals={bundle.journals}
                  fxRates={bundle.fxRates}
                  demoMode={demoMode}
                />
              )}
              {section === 'reports' && (
                <FinancialReportsView
                  key={activeOrg.id}
                  org={activeOrg}
                  statements={statements}
                  policies={bundle.policies}
                  approvals={bundle.approvals}
                  fxRates={bundle.fxRates}
                  complianceChecks={complianceChecks}
                  userName={userName}
                  onRefresh={() => refreshBundle(activeOrg.id)}
                />
              )}
              {section === 'multi_gaap' && (
                <MultiGaapView
                  key={activeOrg.id}
                  org={activeOrg}
                  statements={statements}
                  adjustments={bundle.adjustments}
                  reconciliations={bundle.reconciliations}
                  userName={userName}
                  onRefresh={() => refreshBundle(activeOrg.id)}
                />
              )}
              {section === 'standards' && (
                <StandardsLibraryView userEmail={userEmailDisplay} />
              )}
              {section === 'switching' && (
                <FrameworkSwitchingView
                  key={activeOrg.id}
                  org={activeOrg}
                  orgFrameworks={bundle.orgFrameworks}
                  accounts={bundle.accounts}
                  mappings={bundle.mappings}
                  journals={bundle.journals}
                  adjustments={bundle.adjustments}
                  changeHistory={bundle.changeHistory}
                  userName={userName}
                  onRefreshAll={refreshAll}
                />
              )}
              {section === 'compliance' && (
                <ComplianceValidationView
                  key={activeOrg.id}
                  org={activeOrg}
                  accounts={bundle.accounts}
                  mappings={bundle.mappings}
                  complianceChecks={complianceChecks}
                  approvals={bundle.approvals}
                />
              )}
              {section === 'settings' && (
                <OrganizationSettingsView
                  key={activeOrg.id}
                  org={activeOrg}
                  organizations={organizations}
                  statements={statements}
                  fiscalPeriods={bundle.fiscalPeriods}
                  fxRates={bundle.fxRates}
                  members={bundle.members}
                  auditLogs={bundle.auditLogs}
                  userName={userName}
                  onSwitchOrg={handleSwitchOrg}
                  onCreateNewOrg={() => setShowOnboarding(true)}
                  onRefreshAll={refreshAll}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FinCoreApp />
    </ErrorBoundary>
  );
}
