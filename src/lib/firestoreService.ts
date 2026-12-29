import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  AccountMapping,
  AccountingPolicySetting,
  AccountingRule,
  AuditLogEntry,
  ChartOfAccount,
  FiscalPeriod,
  FrameworkChangeHistory,
  FrameworkConfiguration,
  FrameworkId,
  FxRate,
  GaapAdjustmentEntry,
  GaapReconciliationRecord,
  JournalEntry,
  OrgMember,
  Organization,
  OrganizationFramework,
  ReportingTemplate,
  StatementApproval,
  UserProfile,
} from '../types/accounting';
import { ACCOUNTING_FRAMEWORKS } from '../data/frameworksCatalog';
import {
  ACCOUNTING_STANDARDS_SEED,
  FRAMEWORK_VERSIONS_SEED,
  STANDARDS_EFFECTIVE_DATES_SEED,
} from '../data/standardsLibrary';
import {
  getFrameworkConfigProfile,
  getSampleGaapAdjustments,
  getSampleJournals,
  getSeedCoa,
  getSeedMappings,
  getSeedPolicies,
  getSeedRules,
  getSeedTemplates,
  inferCashFlowCategory,
} from '../data/frameworkTemplates';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
}

function safeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
}

function getUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('User must be authenticated');
  return uid;
}

export async function ensureUserProfile(user: {
  uid: string;
  displayName: string | null;
  email: string | null;
}): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const profile: UserProfile = {
      uid: user.uid,
      displayName: (user.displayName || user.email?.split('@')[0] || 'Accountant').slice(0, 120),
      email: (user.email || 'unknown@fincore.local').slice(0, 200),
      professionalTitle: 'Chartered Accountant / Administrator',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profile);
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateActiveOrg(uid: string, activeOrgId: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      activeOrgId,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function loadOrganizations(): Promise<Organization[]> {
  const uid = getUid();
  const path = 'organizations';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Organization);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface CreateOrgInput {
  name: string;
  legalForm?: string;
  registrationNumber?: string;
  country: string;
  regulatoryJurisdiction: string;
  functionalCurrency: string;
  presentationCurrency: string;
  fiscalYear: string;
  fiscalYearStart: string;
  fiscalYearEnd: string;
  reportingPeriod: string;
  taxRegime: string;
  statementFormat: string;
  coaTemplate: string;
  primaryFrameworkId: FrameworkId;
  frameworkVariant: string;
  earlyAdoptIfrs18: boolean;
  includeSampleData: boolean;
}

export async function createOrganizationWithFramework(input: CreateOrgInput): Promise<Organization> {
  const uid = getUid();
  const orgId = makeId('org');
  const orgPath = `organizations/${orgId}`;
  let currentPath = orgPath;

  try {
    const orgData: Organization = {
      id: orgId,
      ownerId: uid,
      name: input.name.trim().slice(0, 160),
      legalForm: (input.legalForm || '').trim().slice(0, 80),
      registrationNumber: (input.registrationNumber || '').trim().slice(0, 80),
      country: input.country.trim().slice(0, 100),
      regulatoryJurisdiction: input.regulatoryJurisdiction.trim().slice(0, 120),
      functionalCurrency: input.functionalCurrency.trim().slice(0, 8),
      presentationCurrency: input.presentationCurrency.trim().slice(0, 8),
      fiscalYear: input.fiscalYear.trim().slice(0, 16),
      fiscalYearStart: input.fiscalYearStart.slice(0, 16),
      fiscalYearEnd: input.fiscalYearEnd.slice(0, 16),
      reportingPeriod: input.reportingPeriod.slice(0, 64),
      taxRegime: input.taxRegime.slice(0, 120),
      statementFormat: input.statementFormat.slice(0, 120),
      coaTemplate: input.coaTemplate.slice(0, 120),
      primaryFrameworkId: input.primaryFrameworkId,
      frameworkVariant: input.frameworkVariant.slice(0, 64),
      earlyAdoptIfrs18: input.earlyAdoptIfrs18,
      hasSampleData: input.includeSampleData,
      onboardingComplete: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    // Commit parent org first so Master Gate `exists()/get()` on `/organizations/{orgId}` succeeds for all subcollections
    const orgRef = doc(db, 'organizations', orgId);
    await setDoc(orgRef, orgData);

    // Subcollection provisioning batch (runs after parent organization doc is committed)
    currentPath = `${orgPath}/subcollections`;
    const subBatch = writeBatch(db);

    // 1. organization_frameworks assignment
    const fwAssignId = safeId(`fw_${input.primaryFrameworkId}_${input.fiscalYear}`);
    subBatch.set(doc(db, 'organizations', orgId, 'organization_frameworks', fwAssignId), {
      id: fwAssignId,
      ownerId: uid,
      frameworkId: input.primaryFrameworkId,
      variant: input.frameworkVariant.slice(0, 64),
      isPrimary: true,
      status: 'active',
      effectiveFrom: input.fiscalYearStart,
      fiscalYear: input.fiscalYear,
      version: ACCOUNTING_FRAMEWORKS.find((f) => f.id === input.primaryFrameworkId)?.currentVersion.slice(0, 40) || '1.0',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 2. framework_configurations
    const profile = getFrameworkConfigProfile(input.primaryFrameworkId, input.frameworkVariant);
    const configId = safeId(`cfg_${input.primaryFrameworkId}`);
    subBatch.set(doc(db, 'organizations', orgId, 'framework_configurations', configId), {
      id: configId,
      ownerId: uid,
      frameworkId: input.primaryFrameworkId,
      variant: input.frameworkVariant.slice(0, 64),
      ...profile,
      statementFormat: input.statementFormat.slice(0, 160) || profile.statementFormat,
      updatedAt: serverTimestamp(),
    });

    // 3. framework_chart_of_accounts
    const seedCoa = getSeedCoa(input.primaryFrameworkId, input.functionalCurrency);
    for (const acc of seedCoa) {
      const accId = safeId(`${input.primaryFrameworkId}_${acc.code}`);
      const payload: Record<string, unknown> = {
        id: accId,
        ownerId: uid,
        frameworkId: input.primaryFrameworkId,
        code: acc.code,
        name: acc.name.slice(0, 180),
        classification: acc.classification,
        classLabel: acc.classLabel.slice(0, 100),
        statementCategory: acc.statementCategory.slice(0, 120),
        cashFlowCategory: inferCashFlowCategory(acc),
        normalBalance: acc.normalBalance,
        isActive: true,
        isRequired: acc.isRequired,
        isCustom: false,
        historical: false,
        openingBalance: acc.openingBalance ?? 0,
        priorPeriodBalance: 0,
        currency: input.functionalCurrency.slice(0, 8),
        description: (acc.description || '').slice(0, 400),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (acc.parentCode) payload.parentCode = acc.parentCode;
      subBatch.set(doc(db, 'organizations', orgId, 'framework_chart_of_accounts', accId), payload);
    }

    // 4. framework_account_mappings
    const seedMappings = getSeedMappings(input.primaryFrameworkId);
    for (const m of seedMappings) {
      const mapId = safeId(`map_${m.sourceAccountCode}_${m.targetFrameworkId}`);
      subBatch.set(doc(db, 'organizations', orgId, 'framework_account_mappings', mapId), {
        id: mapId,
        ownerId: uid,
        sourceFrameworkId: input.primaryFrameworkId,
        sourceAccountCode: m.sourceAccountCode,
        sourceAccountName: m.sourceAccountName.slice(0, 180),
        targetFrameworkId: m.targetFrameworkId,
        targetAccountCode: m.targetAccountCode,
        targetCategory: m.targetCategory.slice(0, 160),
        mappingQuality: m.mappingQuality,
        treatmentNote: m.treatmentNote.slice(0, 600),
        standardRef: m.standardRef.slice(0, 64),
        updatedAt: serverTimestamp(),
      });
    }

    // 5. framework_accounting_rules
    const seedRules = getSeedRules(input.primaryFrameworkId, input.frameworkVariant);
    seedRules.forEach((r, idx) => {
      const ruleId = safeId(`rule_${input.primaryFrameworkId}_${idx + 1}`);
      subBatch.set(doc(db, 'organizations', orgId, 'framework_accounting_rules', ruleId), {
        id: ruleId,
        ownerId: uid,
        frameworkId: input.primaryFrameworkId,
        topic: r.topic.slice(0, 100),
        standardRef: r.standardRef.slice(0, 64),
        ruleSummary: r.ruleSummary.slice(0, 800),
        postingBehavior: r.postingBehavior.slice(0, 500),
        measurementBasis: r.measurementBasis.slice(0, 200),
        sourceType: r.sourceType,
        isActive: true,
        updatedAt: serverTimestamp(),
      });
    });

    // 6. accounting_policy_settings
    const seedPolicies = getSeedPolicies(input.primaryFrameworkId, input.frameworkVariant);
    seedPolicies.forEach((p, idx) => {
      const polId = safeId(`pol_${input.primaryFrameworkId}_${idx + 1}`);
      subBatch.set(doc(db, 'organizations', orgId, 'accounting_policy_settings', polId), {
        id: polId,
        ownerId: uid,
        frameworkId: input.primaryFrameworkId,
        policyArea: p.policyArea.slice(0, 120),
        selectedTreatment: p.selectedTreatment.slice(0, 400),
        standardRef: p.standardRef.slice(0, 64),
        sourceType: p.sourceType,
        disclosureText: p.disclosureText.slice(0, 1000),
        effectiveFrom: p.effectiveFrom,
        version: p.version,
        updatedAt: serverTimestamp(),
      });
    });

    // 7. framework_reporting_templates
    const seedTemplates = getSeedTemplates(input.primaryFrameworkId, input.frameworkVariant);
    seedTemplates.forEach((t) => {
      const tmplId = safeId(`tmpl_${input.primaryFrameworkId}_${t.statementType}`);
      subBatch.set(doc(db, 'organizations', orgId, 'framework_reporting_templates', tmplId), {
        id: tmplId,
        ownerId: uid,
        frameworkId: input.primaryFrameworkId,
        statementType: t.statementType,
        title: t.title.slice(0, 160),
        formatCode: t.formatCode.slice(0, 64),
        requiredByStandard: t.requiredByStandard,
        notesDisclosureCount: t.notesDisclosureCount,
        updatedAt: serverTimestamp(),
      });
    });

    // 8. Optional sample opening & operational journal entries + Multi-GAAP adjustments
    if (input.includeSampleData) {
      const sampleJournals = getSampleJournals(input.primaryFrameworkId, input.fiscalYear);
      const preparedBy = (auth.currentUser?.displayName || auth.currentUser?.email || 'Accountant').slice(0, 120);
      sampleJournals.forEach((je, idx) => {
        const jeId = safeId(`je_${idx + 1}_${je.entryNumber}`);
        const totalDebit = je.lines.reduce((s, l) => s + l.debit, 0);
        const totalCredit = je.lines.reduce((s, l) => s + l.credit, 0);
        subBatch.set(doc(db, 'organizations', orgId, 'journal_entries', jeId), {
          id: jeId,
          ownerId: uid,
          frameworkId: input.primaryFrameworkId,
          entryNumber: je.entryNumber,
          date: je.date,
          period: je.period,
          journalCode: je.journalCode,
          description: je.description.slice(0, 300),
          reference: je.reference.slice(0, 80),
          treatmentTopic: je.treatmentTopic.slice(0, 80),
          status: je.status,
          totalDebit,
          totalCredit,
          lines: je.lines,
          preparedBy,
          preparedByUid: uid,
          approvedBy: je.status === 'approved' ? preparedBy : '',
          approvedByUid: je.status === 'approved' ? uid : '',
          isSample: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });

      const sampleAdjustments = getSampleGaapAdjustments(input.primaryFrameworkId, input.fiscalYear);
      sampleAdjustments.forEach((adj, idx) => {
        const adjId = safeId(`adj_${idx + 1}_${adj.entryNumber}`);
        const totalDebit = adj.lines.reduce((s, l) => s + l.debit, 0);
        const totalCredit = adj.lines.reduce((s, l) => s + l.credit, 0);
        subBatch.set(doc(db, 'organizations', orgId, 'gaap_adjustment_entries', adjId), {
          id: adjId,
          ownerId: uid,
          entryNumber: adj.entryNumber,
          sourceFrameworkId: input.primaryFrameworkId,
          targetFrameworkId: adj.targetFrameworkId,
          period: adj.period,
          date: adj.date,
          differenceCategory: adj.differenceCategory.slice(0, 100),
          standardRef: adj.standardRef.slice(0, 64),
          explanation: adj.explanation.slice(0, 800),
          supportingDocRef: adj.supportingDocRef.slice(0, 160),
          status: adj.status,
          totalDebit,
          totalCredit,
          lines: adj.lines,
          preparedBy,
          preparedByUid: uid,
          approvedBy: adj.status === 'approved' ? preparedBy : '',
          approvedByUid: adj.status === 'approved' ? uid : '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        adj.lines.forEach((line, lIdx) => {
          const lineId = safeId(`${adjId}_l${lIdx + 1}`);
          const linePayload: Record<string, unknown> = {
            id: lineId,
            ownerId: uid,
            adjustmentEntryId: adjId,
            sourceAccountCode: line.accountCode.slice(0, 24),
            targetCategory: line.targetCategory.slice(0, 160),
            debit: line.debit,
            credit: line.credit,
            narrative: line.narrative.slice(0, 300),
            createdAt: serverTimestamp(),
          };
          if (line.statementClass) linePayload.statementClass = line.statementClass;
          subBatch.set(doc(db, 'organizations', orgId, 'gaap_adjustment_lines', lineId), linePayload);
        });
      });
    }

    await subBatch.commit();
    currentPath = `users/${uid}`;
    await updateActiveOrg(uid, orgId);
    return orgData;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, currentPath);
  }
}

export interface OrganizationBundle {
  orgFrameworks: OrganizationFramework[];
  configurations: FrameworkConfiguration[];
  accounts: ChartOfAccount[];
  mappings: AccountMapping[];
  rules: AccountingRule[];
  policies: AccountingPolicySetting[];
  templates: ReportingTemplate[];
  journals: JournalEntry[];
  journalsTruncated: boolean;
  lastJournalCursor?: QueryDocumentSnapshot;
  adjustments: GaapAdjustmentEntry[];
  reconciliations: GaapReconciliationRecord[];
  changeHistory: FrameworkChangeHistory[];
  approvals: StatementApproval[];
  fiscalPeriods: FiscalPeriod[];
  fxRates: FxRate[];
  auditLogs: AuditLogEntry[];
  members: OrgMember[];
}

export async function logAuditEvent(
  orgId: string,
  action: string,
  entityType: string,
  entityId: string,
  summary: string
): Promise<void> {
  try {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const logId = makeId('log');
    const actorName = (auth.currentUser?.displayName || auth.currentUser?.email || 'Accountant').slice(0, 120);
    await setDoc(doc(db, 'organizations', orgId, 'audit_log', logId), {
      id: logId,
      ownerId: uid,
      actorName,
      actorUid: uid,
      action: action.slice(0, 80),
      entityType: entityType.slice(0, 64),
      entityId: safeId(entityId),
      summary: summary.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    // Non-fatal so primary accounting writes still complete cleanly
    console.warn('Audit log write skipped:', err);
  }
}

export async function loadOrganizationBundle(orgId: string): Promise<OrganizationBundle> {
  const uid = getUid();
  const base = `organizations/${orgId}`;
  const loadCol = async <T,>(sub: string, maxItems = 120): Promise<T[]> => {
    const path = `${base}/${sub}`;
    try {
      const q = query(collection(db, 'organizations', orgId, sub), where('ownerId', '==', uid), limit(maxItems));
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as T);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  };

  const loadJournalPage = async (pageSize = 200) => {
    const path = `${base}/journal_entries`;
    try {
      const q = query(
        collection(db, 'organizations', orgId, 'journal_entries'),
        where('ownerId', '==', uid),
        limit(pageSize + 1)
      );
      const snap = await getDocs(q);
      const truncated = snap.docs.length > pageSize;
      const docs = truncated ? snap.docs.slice(0, pageSize) : snap.docs;
      return {
        items: docs.map((d) => d.data() as JournalEntry),
        truncated,
        cursor: docs.length > 0 ? docs[docs.length - 1] : undefined,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  };

  const [
    orgFrameworks,
    configurations,
    accounts,
    mappings,
    rules,
    policies,
    templates,
    journalPage,
    adjustments,
    reconciliations,
    changeHistory,
    approvals,
    fiscalPeriods,
    fxRates,
    auditLogs,
    members,
  ] = await Promise.all([
    loadCol<OrganizationFramework>('organization_frameworks', 30),
    loadCol<FrameworkConfiguration>('framework_configurations', 20),
    loadCol<ChartOfAccount>('framework_chart_of_accounts', 250),
    loadCol<AccountMapping>('framework_account_mappings', 160),
    loadCol<AccountingRule>('framework_accounting_rules', 100),
    loadCol<AccountingPolicySetting>('accounting_policy_settings', 100),
    loadCol<ReportingTemplate>('framework_reporting_templates', 30),
    loadJournalPage(200),
    loadCol<GaapAdjustmentEntry>('gaap_adjustment_entries', 120),
    loadCol<GaapReconciliationRecord>('gaap_reconciliation_records', 60),
    loadCol<FrameworkChangeHistory>('framework_change_history', 40),
    loadCol<StatementApproval>('statement_approvals', 40),
    loadCol<FiscalPeriod>('fiscal_periods', 48),
    loadCol<FxRate>('fx_rates', 60),
    loadCol<AuditLogEntry>('audit_log', 120),
    loadCol<OrgMember>('members', 50),
  ]);

  return {
    orgFrameworks,
    configurations,
    accounts: accounts.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })),
    mappings,
    rules,
    policies,
    templates,
    journals: journalPage.items.sort((a, b) => b.date.localeCompare(a.date)),
    journalsTruncated: journalPage.truncated,
    lastJournalCursor: journalPage.cursor,
    adjustments: adjustments.sort((a, b) => b.date.localeCompare(a.date)),
    reconciliations,
    changeHistory,
    approvals,
    fiscalPeriods: fiscalPeriods.sort((a, b) => b.period.localeCompare(a.period)),
    fxRates: fxRates.sort((a, b) => b.period.localeCompare(a.period)),
    auditLogs: auditLogs.sort((a, b) => {
      const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
      const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
      return tb - ta;
    }),
    members,
  };
}

export async function loadMoreJournalEntries(
  orgId: string,
  cursor: QueryDocumentSnapshot,
  pageSize = 200
): Promise<{ items: JournalEntry[]; truncated: boolean; cursor?: QueryDocumentSnapshot }> {
  const uid = getUid();
  const path = `organizations/${orgId}/journal_entries`;
  try {
    const q = query(
      collection(db, 'organizations', orgId, 'journal_entries'),
      where('ownerId', '==', uid),
      startAfter(cursor),
      limit(pageSize + 1)
    );
    const snap = await getDocs(q);
    const truncated = snap.docs.length > pageSize;
    const docs = truncated ? snap.docs.slice(0, pageSize) : snap.docs;
    return {
      items: docs.map((d) => d.data() as JournalEntry),
      truncated,
      cursor: docs.length > 0 ? docs[docs.length - 1] : undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateOrganizationSettings(
  orgId: string,
  updates: Partial<Organization>
): Promise<void> {
  const path = `organizations/${orgId}`;
  const sanitized: Record<string, unknown> = { ...updates };
  if (typeof sanitized.name === 'string') sanitized.name = sanitized.name.trim().slice(0, 160);
  if (typeof sanitized.country === 'string') sanitized.country = sanitized.country.trim().slice(0, 100);
  if (typeof sanitized.regulatoryJurisdiction === 'string') {
    sanitized.regulatoryJurisdiction = sanitized.regulatoryJurisdiction.trim().slice(0, 120);
  }
  if (typeof sanitized.functionalCurrency === 'string') {
    sanitized.functionalCurrency = sanitized.functionalCurrency.trim().toUpperCase().slice(0, 8);
  }
  if (typeof sanitized.presentationCurrency === 'string') {
    sanitized.presentationCurrency = sanitized.presentationCurrency.trim().toUpperCase().slice(0, 8);
  }
  if (typeof sanitized.fiscalYear === 'string') sanitized.fiscalYear = sanitized.fiscalYear.trim().slice(0, 16);
  if (typeof sanitized.reportingPeriod === 'string') {
    sanitized.reportingPeriod = sanitized.reportingPeriod.trim().slice(0, 64);
  }
  if (typeof sanitized.taxRegime === 'string') sanitized.taxRegime = sanitized.taxRegime.trim().slice(0, 120);
  try {
    await updateDoc(doc(db, 'organizations', orgId), {
      ...sanitized,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateFrameworkConfiguration(
  orgId: string,
  configId: string,
  updates: Partial<FrameworkConfiguration>
): Promise<void> {
  const path = `organizations/${orgId}/framework_configurations/${configId}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId, 'framework_configurations', configId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveChartOfAccount(
  orgId: string,
  input: Omit<ChartOfAccount, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<ChartOfAccount> {
  const uid = getUid();
  const accId = safeId(`${input.frameworkId}_${input.code}_${Date.now().toString(36).slice(-3)}`);
  const path = `organizations/${orgId}/framework_chart_of_accounts/${accId}`;
  try {
    const data: Record<string, unknown> = {
      id: accId,
      ownerId: uid,
      frameworkId: input.frameworkId,
      code: input.code.trim().slice(0, 24),
      name: input.name.trim().slice(0, 180),
      classification: input.classification,
      classLabel: (input.classLabel || input.classification).slice(0, 100),
      statementCategory: (input.statementCategory || input.classification).slice(0, 120),
      cashFlowCategory: input.cashFlowCategory || inferCashFlowCategory(input),
      normalBalance: input.normalBalance,
      isActive: input.isActive,
      isRequired: input.isRequired,
      isCustom: true,
      historical: false,
      openingBalance: Number(input.openingBalance) || 0,
      priorPeriodBalance: Number(input.priorPeriodBalance) || 0,
      currency: (input.currency || 'USD').slice(0, 8),
      description: (input.description || '').slice(0, 400),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (input.parentCode?.trim()) data.parentCode = input.parentCode.trim().slice(0, 24);
    await setDoc(doc(db, 'organizations', orgId, 'framework_chart_of_accounts', accId), data);
    await logAuditEvent(orgId, 'create_account', 'chart_of_account', accId, `Created account ${input.code} — ${input.name}`);
    return { ...data, id: accId, ownerId: uid } as ChartOfAccount;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateChartOfAccount(
  orgId: string,
  accountId: string,
  updates: Partial<ChartOfAccount>
): Promise<void> {
  const path = `organizations/${orgId}/framework_chart_of_accounts/${accountId}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.name !== undefined) payload.name = updates.name.slice(0, 180);
    if (updates.classification !== undefined) payload.classification = updates.classification;
    if (updates.classLabel !== undefined) payload.classLabel = updates.classLabel.slice(0, 100);
    if (updates.statementCategory !== undefined) payload.statementCategory = updates.statementCategory.slice(0, 120);
    if (updates.cashFlowCategory !== undefined) payload.cashFlowCategory = updates.cashFlowCategory;
    if (updates.normalBalance !== undefined) payload.normalBalance = updates.normalBalance;
    if (updates.openingBalance !== undefined) payload.openingBalance = Number(updates.openingBalance) || 0;
    if (updates.priorPeriodBalance !== undefined) payload.priorPeriodBalance = Number(updates.priorPeriodBalance) || 0;
    if (updates.description !== undefined) payload.description = updates.description.slice(0, 400);
    await updateDoc(doc(db, 'organizations', orgId, 'framework_chart_of_accounts', accountId), payload);
    await logAuditEvent(orgId, 'update_account', 'chart_of_account', accountId, `Updated account metadata (${updates.name || accountId})`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function bulkSaveChartOfAccounts(
  orgId: string,
  items: Omit<ChartOfAccount, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>[]
): Promise<number> {
  const uid = getUid();
  const path = `organizations/${orgId}/framework_chart_of_accounts`;
  try {
    const batch = writeBatch(db);
    items.forEach((input, idx) => {
      const accId = safeId(`${input.frameworkId}_${input.code}_${idx}_${Date.now().toString(36).slice(-3)}`);
      batch.set(doc(db, 'organizations', orgId, 'framework_chart_of_accounts', accId), {
        id: accId,
        ownerId: uid,
        frameworkId: input.frameworkId,
        code: input.code.trim().slice(0, 24),
        name: input.name.trim().slice(0, 180),
        classification: input.classification,
        classLabel: (input.classLabel || input.classification).slice(0, 100),
        statementCategory: (input.statementCategory || input.classification).slice(0, 120),
        cashFlowCategory: input.cashFlowCategory || inferCashFlowCategory(input),
        normalBalance: input.normalBalance,
        isActive: true,
        isRequired: Boolean(input.isRequired),
        isCustom: true,
        historical: false,
        openingBalance: Number(input.openingBalance) || 0,
        priorPeriodBalance: Number(input.priorPeriodBalance) || 0,
        currency: (input.currency || 'USD').slice(0, 8),
        description: (input.description || '').slice(0, 400),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
    await logAuditEvent(orgId, 'import_coa_csv', 'chart_of_account', orgId, `Imported ${items.length} accounts from CSV`);
    return items.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function toggleAccountActive(
  orgId: string,
  accountId: string,
  isActive: boolean
): Promise<void> {
  const path = `organizations/${orgId}/framework_chart_of_accounts/${accountId}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId, 'framework_chart_of_accounts', accountId), {
      isActive,
      historical: !isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveAccountMapping(
  orgId: string,
  input: Omit<AccountMapping, 'id' | 'ownerId' | 'updatedAt'>
): Promise<AccountMapping> {
  const uid = getUid();
  const mapId = safeId(`map_${input.sourceAccountCode}_${input.targetFrameworkId}`);
  const path = `organizations/${orgId}/framework_account_mappings/${mapId}`;
  try {
    const data = {
      id: mapId,
      ownerId: uid,
      sourceFrameworkId: input.sourceFrameworkId,
      sourceAccountCode: input.sourceAccountCode.trim().slice(0, 24),
      sourceAccountName: (input.sourceAccountName || '').slice(0, 180),
      targetFrameworkId: input.targetFrameworkId,
      targetAccountCode: (input.targetAccountCode || '').slice(0, 24),
      targetCategory: input.targetCategory.trim().slice(0, 160),
      mappingQuality: input.mappingQuality,
      treatmentNote: (input.treatmentNote || '').slice(0, 600),
      standardRef: (input.standardRef || '').slice(0, 64),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'organizations', orgId, 'framework_account_mappings', mapId), data);
    return data as AccountMapping;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAccountMapping(orgId: string, mappingId: string): Promise<void> {
  const path = `organizations/${orgId}/framework_account_mappings/${mappingId}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'framework_account_mappings', mappingId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function savePolicySetting(
  orgId: string,
  input: Omit<AccountingPolicySetting, 'id' | 'ownerId' | 'updatedAt'>
): Promise<AccountingPolicySetting> {
  const uid = getUid();
  const polId = makeId('pol');
  const path = `organizations/${orgId}/accounting_policy_settings/${polId}`;
  try {
    const data = {
      id: polId,
      ownerId: uid,
      frameworkId: input.frameworkId,
      policyArea: input.policyArea.trim().slice(0, 120),
      selectedTreatment: input.selectedTreatment.trim().slice(0, 400),
      standardRef: (input.standardRef || '').slice(0, 64),
      sourceType: input.sourceType,
      disclosureText: (input.disclosureText || '').slice(0, 1000),
      effectiveFrom: (input.effectiveFrom || new Date().toISOString().slice(0, 10)).slice(0, 32),
      version: (input.version || '1.0').slice(0, 24),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'organizations', orgId, 'accounting_policy_settings', polId), data);
    await logAuditEvent(orgId, 'create_policy', 'accounting_policy', polId, `Added policy for ${input.policyArea} (v${data.version})`);
    return data as AccountingPolicySetting;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePolicySetting(
  orgId: string,
  policyId: string,
  updates: Partial<AccountingPolicySetting>
): Promise<void> {
  const path = `organizations/${orgId}/accounting_policy_settings/${policyId}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.selectedTreatment !== undefined) payload.selectedTreatment = updates.selectedTreatment.trim().slice(0, 400);
    if (updates.standardRef !== undefined) payload.standardRef = updates.standardRef.slice(0, 64);
    if (updates.sourceType !== undefined) payload.sourceType = updates.sourceType;
    if (updates.disclosureText !== undefined) payload.disclosureText = updates.disclosureText.slice(0, 1000);
    if (updates.effectiveFrom !== undefined) payload.effectiveFrom = updates.effectiveFrom.slice(0, 32);
    if (updates.version !== undefined) payload.version = updates.version.slice(0, 24);
    await updateDoc(doc(db, 'organizations', orgId, 'accounting_policy_settings', policyId), payload);
    await logAuditEvent(orgId, 'update_policy', 'accounting_policy', policyId, `Updated policy ${policyId} (v${updates.version || 'revised'})`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePolicySetting(orgId: string, policyId: string): Promise<void> {
  const path = `organizations/${orgId}/accounting_policy_settings/${policyId}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'accounting_policy_settings', policyId));
    await logAuditEvent(orgId, 'delete_policy', 'accounting_policy', policyId, `Deleted policy ${policyId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveAccountingRule(
  orgId: string,
  input: Omit<AccountingRule, 'id' | 'ownerId' | 'updatedAt'>
): Promise<AccountingRule> {
  const uid = getUid();
  const ruleId = makeId('rule');
  const path = `organizations/${orgId}/framework_accounting_rules/${ruleId}`;
  try {
    const data = {
      id: ruleId,
      ownerId: uid,
      frameworkId: input.frameworkId,
      topic: input.topic.trim().slice(0, 100),
      standardRef: (input.standardRef || '').slice(0, 64),
      ruleSummary: input.ruleSummary.trim().slice(0, 800),
      postingBehavior: (input.postingBehavior || '').slice(0, 500),
      measurementBasis: (input.measurementBasis || '').slice(0, 200),
      sourceType: input.sourceType,
      isActive: input.isActive,
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'organizations', orgId, 'framework_accounting_rules', ruleId), data);
    await logAuditEvent(orgId, 'create_rule', 'accounting_rule', ruleId, `Added rule: ${input.topic}`);
    return data as AccountingRule;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAccountingRule(
  orgId: string,
  ruleId: string,
  updates: Partial<AccountingRule>
): Promise<void> {
  const path = `organizations/${orgId}/framework_accounting_rules/${ruleId}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.ruleSummary !== undefined) payload.ruleSummary = updates.ruleSummary.slice(0, 800);
    if (updates.postingBehavior !== undefined) payload.postingBehavior = updates.postingBehavior.slice(0, 500);
    if (updates.measurementBasis !== undefined) payload.measurementBasis = updates.measurementBasis.slice(0, 200);
    if (updates.standardRef !== undefined) payload.standardRef = updates.standardRef.slice(0, 64);
    if (updates.sourceType !== undefined) payload.sourceType = updates.sourceType;
    if (updates.isActive !== undefined) payload.isActive = updates.isActive;
    await updateDoc(doc(db, 'organizations', orgId, 'framework_accounting_rules', ruleId), payload);
    await logAuditEvent(orgId, 'update_rule', 'accounting_rule', ruleId, `Updated accounting rule ${ruleId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAccountingRule(orgId: string, ruleId: string): Promise<void> {
  const path = `organizations/${orgId}/framework_accounting_rules/${ruleId}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'framework_accounting_rules', ruleId));
    await logAuditEvent(orgId, 'delete_rule', 'accounting_rule', ruleId, `Deleted accounting rule ${ruleId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveJournalEntry(
  orgId: string,
  input: Omit<JournalEntry, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<JournalEntry> {
  const uid = getUid();
  const jeId = makeId('je');
  const path = `organizations/${orgId}/journal_entries/${jeId}`;
  try {
    const data: Record<string, unknown> = {
      id: jeId,
      ownerId: uid,
      frameworkId: input.frameworkId,
      entryNumber: input.entryNumber.trim().slice(0, 40),
      date: input.date.slice(0, 16),
      period: input.period.slice(0, 24),
      journalCode: input.journalCode.slice(0, 24),
      description: input.description.trim().slice(0, 300),
      reference: (input.reference || '').slice(0, 80),
      treatmentTopic: (input.treatmentTopic || '').slice(0, 80),
      status: input.status,
      totalDebit: Number(input.totalDebit),
      totalCredit: Number(input.totalCredit),
      lines: input.lines.slice(0, 40),
      preparedBy: input.preparedBy.slice(0, 120),
      preparedByUid: uid,
      approvedBy: (input.approvedBy || '').slice(0, 120),
      approvedByUid: input.status === 'approved' ? uid : '',
      isClosingEntry: Boolean(input.isClosingEntry),
      isSample: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (input.reversalOfEntryId) data.reversalOfEntryId = input.reversalOfEntryId;
    if (input.attachmentName) data.attachmentName = input.attachmentName.trim().slice(0, 160);
    if (input.attachmentUrl) data.attachmentUrl = input.attachmentUrl.trim().slice(0, 500);
    await setDoc(doc(db, 'organizations', orgId, 'journal_entries', jeId), data);
    await logAuditEvent(
      orgId,
      input.isClosingEntry ? 'post_closing_entry' : 'create_journal',
      'journal_entry',
      jeId,
      `${input.entryNumber}: ${input.description} (${input.status})`
    );
    return data as unknown as JournalEntry;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function bulkSaveJournalEntries(
  orgId: string,
  entries: Omit<JournalEntry, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>[]
): Promise<number> {
  const uid = getUid();
  const path = `organizations/${orgId}/journal_entries`;
  try {
    const batch = writeBatch(db);
    entries.forEach((input, idx) => {
      const jeId = safeId(`je_csv_${idx}_${Date.now().toString(36).slice(-4)}`);
      batch.set(doc(db, 'organizations', orgId, 'journal_entries', jeId), {
        id: jeId,
        ownerId: uid,
        frameworkId: input.frameworkId,
        entryNumber: input.entryNumber.trim().slice(0, 40),
        date: input.date.slice(0, 16),
        period: input.period.slice(0, 24),
        journalCode: input.journalCode.slice(0, 24),
        description: input.description.trim().slice(0, 300),
        reference: (input.reference || '').slice(0, 80),
        treatmentTopic: (input.treatmentTopic || '').slice(0, 80),
        status: input.status,
        totalDebit: Number(input.totalDebit),
        totalCredit: Number(input.totalCredit),
        lines: input.lines.slice(0, 40),
        preparedBy: input.preparedBy.slice(0, 120),
        preparedByUid: uid,
        approvedBy: '',
        isClosingEntry: false,
        isSample: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
    await logAuditEvent(orgId, 'import_journals_csv', 'journal_entry', orgId, `Imported ${entries.length} balanced journal entries from CSV`);
    return entries.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateDraftJournalEntry(
  orgId: string,
  entryId: string,
  updates: Pick<JournalEntry, 'date' | 'period' | 'journalCode' | 'description' | 'reference' | 'treatmentTopic' | 'lines' | 'totalDebit' | 'totalCredit' | 'attachmentName' | 'attachmentUrl'>
): Promise<void> {
  const path = `organizations/${orgId}/journal_entries/${entryId}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId, 'journal_entries', entryId), {
      date: updates.date.slice(0, 16),
      period: updates.period.slice(0, 24),
      journalCode: updates.journalCode.slice(0, 24),
      description: updates.description.trim().slice(0, 300),
      reference: (updates.reference || '').slice(0, 80),
      treatmentTopic: (updates.treatmentTopic || '').slice(0, 80),
      lines: updates.lines.slice(0, 40),
      totalDebit: Number(updates.totalDebit),
      totalCredit: Number(updates.totalCredit),
      attachmentName: (updates.attachmentName || '').trim().slice(0, 160),
      attachmentUrl: (updates.attachmentUrl || '').trim().slice(0, 500),
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent(orgId, 'edit_draft_journal', 'journal_entry', entryId, `Edited draft journal: ${updates.description}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDraftJournalEntry(orgId: string, entryId: string): Promise<void> {
  const path = `organizations/${orgId}/journal_entries/${entryId}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'journal_entries', entryId));
    await logAuditEvent(orgId, 'delete_draft_journal', 'journal_entry', entryId, `Deleted draft journal ${entryId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateJournalStatus(
  orgId: string,
  entryId: string,
  status: 'draft' | 'posted' | 'approved',
  approvedBy?: string
): Promise<void> {
  const uid = getUid();
  const path = `organizations/${orgId}/journal_entries/${entryId}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId, 'journal_entries', entryId), {
      status,
      approvedBy: (approvedBy || '').slice(0, 120),
      approvedByUid: status === 'approved' ? uid : '',
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent(orgId, `journal_${status}`, 'journal_entry', entryId, `Transitioned entry ${entryId} to ${status}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function reverseJournalEntry(
  orgId: string,
  original: JournalEntry,
  preparedBy: string
): Promise<JournalEntry> {
  const uid = getUid();
  const revId = makeId('je_rev');
  const path = `organizations/${orgId}/journal_entries/${revId}`;
  try {
    const batch = writeBatch(db);
    const reversedLines = original.lines.map((l) => ({
      accountCode: l.accountCode,
      accountName: l.accountName,
      debit: Number(l.credit) || 0,
      credit: Number(l.debit) || 0,
      memo: `Reversal of ${original.entryNumber}`,
    }));
    const revEntryNumber = `REV-${original.entryNumber}`.slice(0, 40);
    const revData: Record<string, unknown> = {
      id: revId,
      ownerId: uid,
      frameworkId: original.frameworkId,
      entryNumber: revEntryNumber,
      date: new Date().toISOString().slice(0, 10),
      period: original.period,
      journalCode: original.journalCode,
      description: `Reversal of ${original.entryNumber}: ${original.description}`.slice(0, 300),
      reference: original.entryNumber.slice(0, 80),
      treatmentTopic: original.treatmentTopic || 'Reversal',
      status: 'posted',
      totalDebit: Number(original.totalCredit),
      totalCredit: Number(original.totalDebit),
      lines: reversedLines,
      preparedBy: preparedBy.slice(0, 120),
      preparedByUid: uid,
      approvedBy: '',
      reversalOfEntryId: original.id,
      isClosingEntry: false,
      isSample: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    batch.set(doc(db, 'organizations', orgId, 'journal_entries', revId), revData);
    batch.update(doc(db, 'organizations', orgId, 'journal_entries', original.id), {
      reversedByEntryId: revId,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    await logAuditEvent(orgId, 'reverse_journal', 'journal_entry', original.id, `Reversed ${original.entryNumber} via ${revEntryNumber}`);
    return revData as unknown as JournalEntry;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveGaapAdjustmentEntry(
  orgId: string,
  input: Omit<GaapAdjustmentEntry, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<GaapAdjustmentEntry> {
  const uid = getUid();
  const adjId = makeId('adj');
  const path = `organizations/${orgId}/gaap_adjustment_entries/${adjId}`;
  try {
    const batch = writeBatch(db);
    const data = {
      id: adjId,
      ownerId: uid,
      entryNumber: input.entryNumber.trim().slice(0, 40),
      sourceFrameworkId: input.sourceFrameworkId,
      targetFrameworkId: input.targetFrameworkId,
      period: input.period.slice(0, 24),
      date: input.date.slice(0, 16),
      differenceCategory: (input.differenceCategory || '').slice(0, 100),
      standardRef: (input.standardRef || '').slice(0, 64),
      explanation: input.explanation.trim().slice(0, 800),
      supportingDocRef: (input.supportingDocRef || '').slice(0, 160),
      status: input.status,
      totalDebit: Number(input.totalDebit),
      totalCredit: Number(input.totalCredit),
      lines: input.lines.slice(0, 20),
      preparedBy: input.preparedBy.slice(0, 120),
      preparedByUid: uid,
      approvedBy: (input.approvedBy || '').slice(0, 120),
      approvedByUid: input.status === 'approved' ? uid : '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    batch.set(doc(db, 'organizations', orgId, 'gaap_adjustment_entries', adjId), data);

    input.lines.slice(0, 20).forEach((line, idx) => {
      const lineId = safeId(`${adjId}_l${idx + 1}`);
      const linePayload: Record<string, unknown> = {
        id: lineId,
        ownerId: uid,
        adjustmentEntryId: adjId,
        sourceAccountCode: (line.accountCode || '').slice(0, 24),
        targetCategory: line.targetCategory.slice(0, 160),
        debit: Number(line.debit) || 0,
        credit: Number(line.credit) || 0,
        narrative: (line.narrative || '').slice(0, 300),
        createdAt: serverTimestamp(),
      };
      if (line.statementClass) linePayload.statementClass = line.statementClass;
      batch.set(doc(db, 'organizations', orgId, 'gaap_adjustment_lines', lineId), linePayload);
    });

    await batch.commit();
    await logAuditEvent(orgId, 'create_gaap_adjustment', 'gaap_adjustment', adjId, `${input.entryNumber}: ${input.differenceCategory || input.explanation}`);
    return data as GaapAdjustmentEntry;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateDraftGaapAdjustment(
  orgId: string,
  adjId: string,
  updates: Pick<GaapAdjustmentEntry, 'targetFrameworkId' | 'period' | 'date' | 'differenceCategory' | 'standardRef' | 'explanation' | 'supportingDocRef' | 'lines' | 'totalDebit' | 'totalCredit'>
): Promise<void> {
  const path = `organizations/${orgId}/gaap_adjustment_entries/${adjId}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId, 'gaap_adjustment_entries', adjId), {
      targetFrameworkId: updates.targetFrameworkId,
      period: updates.period.slice(0, 24),
      date: updates.date.slice(0, 16),
      differenceCategory: (updates.differenceCategory || '').slice(0, 100),
      standardRef: (updates.standardRef || '').slice(0, 64),
      explanation: updates.explanation.trim().slice(0, 800),
      supportingDocRef: (updates.supportingDocRef || '').slice(0, 160),
      lines: updates.lines.slice(0, 20),
      totalDebit: Number(updates.totalDebit),
      totalCredit: Number(updates.totalCredit),
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent(orgId, 'edit_draft_adjustment', 'gaap_adjustment', adjId, `Edited draft GAAP adjustment ${adjId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDraftGaapAdjustment(orgId: string, adjId: string): Promise<void> {
  const path = `organizations/${orgId}/gaap_adjustment_entries/${adjId}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'gaap_adjustment_entries', adjId));
    await logAuditEvent(orgId, 'delete_draft_adjustment', 'gaap_adjustment', adjId, `Deleted draft GAAP adjustment ${adjId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateGaapAdjustmentStatus(
  orgId: string,
  adjId: string,
  status: 'draft' | 'reviewed' | 'approved',
  approvedBy?: string
): Promise<void> {
  const uid = getUid();
  const path = `organizations/${orgId}/gaap_adjustment_entries/${adjId}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId, 'gaap_adjustment_entries', adjId), {
      status,
      approvedBy: (approvedBy || '').slice(0, 120),
      approvedByUid: status === 'approved' ? uid : '',
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent(orgId, `adjustment_${status}`, 'gaap_adjustment', adjId, `Transitioned adjustment ${adjId} to ${status}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function upsertFiscalPeriod(
  orgId: string,
  input: Omit<FiscalPeriod, 'id' | 'ownerId' | 'updatedAt'>
): Promise<FiscalPeriod> {
  const uid = getUid();
  const periodId = safeId(`per_${input.period}`);
  const path = `organizations/${orgId}/fiscal_periods/${periodId}`;
  try {
    const ref = doc(db, 'organizations', orgId, 'fiscal_periods', periodId);
    const snap = await getDoc(ref);
    const payload: Record<string, unknown> = {
      status: input.status,
      totalAssets: input.totalAssets ?? 0,
      totalLiabilities: input.totalLiabilities ?? 0,
      totalEquity: input.totalEquity ?? 0,
      netIncome: input.netIncome ?? 0,
      closedBy: (input.closedBy || '').slice(0, 120),
      notes: (input.notes || '').slice(0, 400),
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        id: periodId,
        ownerId: uid,
        period: input.period.slice(0, 24),
        fiscalYear: input.fiscalYear.slice(0, 16),
        ...payload,
      });
    }
    await logAuditEvent(orgId, `period_${input.status}`, 'fiscal_period', periodId, `Set period ${input.period} status to ${input.status}`);
    return { id: periodId, ownerId: uid, ...input } as FiscalPeriod;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveFxRate(
  orgId: string,
  input: Omit<FxRate, 'id' | 'ownerId' | 'updatedAt'>
): Promise<FxRate> {
  const uid = getUid();
  const rateId = safeId(`fx_${input.period}_${input.fromCurrency}_${input.toCurrency}`);
  const path = `organizations/${orgId}/fx_rates/${rateId}`;
  try {
    const ref = doc(db, 'organizations', orgId, 'fx_rates', rateId);
    const snap = await getDoc(ref);
    const payload = {
      period: input.period.slice(0, 24),
      fromCurrency: input.fromCurrency.trim().toUpperCase().slice(0, 8),
      toCurrency: input.toCurrency.trim().toUpperCase().slice(0, 8),
      closingRate: Number(input.closingRate),
      averageRate: Number(input.averageRate),
      equityRate: Number(input.equityRate),
      source: (input.source || '').slice(0, 120),
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, { id: rateId, ownerId: uid, ...payload });
    }
    await logAuditEvent(orgId, 'save_fx_rate', 'fx_rate', rateId, `Saved ${payload.fromCurrency}/${payload.toCurrency} rates for ${payload.period}`);
    return { id: rateId, ownerId: uid, ...payload } as FxRate;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteFxRate(orgId: string, rateId: string): Promise<void> {
  const path = `organizations/${orgId}/fx_rates/${rateId}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'fx_rates', rateId));
    await logAuditEvent(orgId, 'delete_fx_rate', 'fx_rate', rateId, `Deleted FX rate ${rateId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveOrgMember(
  orgId: string,
  input: Omit<OrgMember, 'id' | 'ownerId' | 'updatedAt'>
): Promise<OrgMember> {
  const uid = getUid();
  const memberId = input.memberUid?.trim()
    ? safeId(input.memberUid.trim())
    : safeId(`mbr_${input.email.split('@')[0]}_${Date.now().toString(36).slice(-3)}`);
  const path = `organizations/${orgId}/members/${memberId}`;
  try {
    const ref = doc(db, 'organizations', orgId, 'members', memberId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        memberUid: (input.memberUid || '').slice(0, 128),
        displayName: input.displayName.trim().slice(0, 120),
        role: input.role,
        status: input.status,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: memberId,
        ownerId: uid,
        memberUid: (input.memberUid || '').slice(0, 128),
        email: input.email.trim().toLowerCase().slice(0, 200),
        displayName: input.displayName.trim().slice(0, 120),
        role: input.role,
        status: input.status,
        updatedAt: serverTimestamp(),
      });
    }
    await logAuditEvent(orgId, 'upsert_member', 'member', memberId, `Assigned ${input.role} role to ${input.email} (${input.status})`);
    return { id: memberId, ownerId: uid, ...input } as OrgMember;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeOrgMember(orgId: string, memberId: string): Promise<void> {
  const path = `organizations/${orgId}/members/${memberId}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'members', memberId));
    await logAuditEvent(orgId, 'remove_member', 'member', memberId, `Removed member ${memberId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveReconciliationRecord(
  orgId: string,
  input: Omit<GaapReconciliationRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<GaapReconciliationRecord> {
  const uid = getUid();
  const recId = makeId('rec');
  const path = `organizations/${orgId}/gaap_reconciliation_records/${recId}`;
  try {
    const data = {
      id: recId,
      ownerId: uid,
      sourceFrameworkId: input.sourceFrameworkId,
      targetFrameworkId: input.targetFrameworkId,
      period: input.period.slice(0, 24),
      sourceEquity: Number(input.sourceEquity),
      equityAdjustments: Number(input.equityAdjustments) || 0,
      targetEquity: Number(input.targetEquity),
      sourceNetIncome: Number(input.sourceNetIncome),
      incomeAdjustments: Number(input.incomeAdjustments) || 0,
      targetNetIncome: Number(input.targetNetIncome),
      summaryExplanation: (input.summaryExplanation || '').slice(0, 1000),
      supportingDocRef: (input.supportingDocRef || '').slice(0, 160),
      status: input.status,
      preparedBy: input.preparedBy.slice(0, 120),
      approvedBy: (input.approvedBy || '').slice(0, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'organizations', orgId, 'gaap_reconciliation_records', recId), data);
    return data as GaapReconciliationRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function initiateFrameworkSwitch(
  orgId: string,
  org: Organization,
  params: {
    toFrameworkId: FrameworkId;
    toVariant: string;
    effectiveDate: string;
    reason: string;
    backupAccountCount: number;
    backupEntryCount: number;
    incompatibleTreatments: string[];
    outstandingAdjustmentsCount: number;
    openingBalanceReconciled: boolean;
    requestedBy: string;
  }
): Promise<FrameworkChangeHistory> {
  const uid = getUid();
  const changeId = makeId('chg');
  const path = `organizations/${orgId}/framework_change_history/${changeId}`;
  try {
    const backupRef = `BKP-${org.primaryFrameworkId.toUpperCase()}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
    const data: FrameworkChangeHistory = {
      id: changeId,
      ownerId: uid,
      fromFrameworkId: org.primaryFrameworkId,
      fromVariant: org.frameworkVariant,
      toFrameworkId: params.toFrameworkId,
      toVariant: params.toVariant,
      effectiveDate: params.effectiveDate,
      warningAcknowledged: true,
      backupSnapshotRef: backupRef,
      backupAccountCount: params.backupAccountCount,
      backupEntryCount: params.backupEntryCount,
      incompatibleTreatments: params.incompatibleTreatments.slice(0, 20),
      outstandingAdjustmentsCount: params.outstandingAdjustmentsCount,
      openingBalanceReconciled: params.openingBalanceReconciled,
      status: 'pending_approval',
      reason: params.reason.slice(0, 600),
      requestedBy: params.requestedBy.slice(0, 120),
      approvedBy: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'organizations', orgId, 'framework_change_history', changeId), data);
    return data;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function approveAndActivateFrameworkSwitch(
  orgId: string,
  org: Organization,
  change: FrameworkChangeHistory,
  approvedBy: string,
  activeAssignments: OrganizationFramework[] = [],
  existingAccounts: ChartOfAccount[] = []
): Promise<void> {
  const uid = getUid();
  const path = `organizations/${orgId}/framework_change_history/${change.id}`;
  try {
    const batch = writeBatch(db);
    const stamp = Date.now().toString(36).slice(-4);

    // 1. Mark change history approved
    batch.update(doc(db, 'organizations', orgId, 'framework_change_history', change.id), {
      status: 'approved_active',
      openingBalanceReconciled: true,
      approvedBy: approvedBy.slice(0, 120),
      updatedAt: serverTimestamp(),
    });

    // 2. Archive currently active organization_framework assignment(s) without mutating createdAt
    for (const assign of activeAssignments) {
      if (assign.isPrimary || assign.status === 'active') {
        batch.update(doc(db, 'organizations', orgId, 'organization_frameworks', assign.id), {
          isPrimary: false,
          status: 'historical',
          effectiveTo: change.effectiveDate,
          updatedAt: serverTimestamp(),
        });
      }
    }

    // 3. Create new active framework assignment
    const newAssignId = safeId(`fw_${change.toFrameworkId}_${stamp}`);
    batch.set(doc(db, 'organizations', orgId, 'organization_frameworks', newAssignId), {
      id: newAssignId,
      ownerId: uid,
      frameworkId: change.toFrameworkId,
      variant: (change.toVariant || 'standard').slice(0, 64),
      isPrimary: true,
      status: 'active',
      effectiveFrom: change.effectiveDate,
      fiscalYear: org.fiscalYear,
      version: ACCOUNTING_FRAMEWORKS.find((f) => f.id === change.toFrameworkId)?.currentVersion.slice(0, 40) || '1.0',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 4. Create new framework configuration profile (preserves old one untouched!)
    const newProfile = getFrameworkConfigProfile(change.toFrameworkId, change.toVariant || 'standard');
    const newCfgId = safeId(`cfg_${change.toFrameworkId}_${stamp}`);
    batch.set(doc(db, 'organizations', orgId, 'framework_configurations', newCfgId), {
      id: newCfgId,
      ownerId: uid,
      frameworkId: change.toFrameworkId,
      variant: (change.toVariant || 'standard').slice(0, 64),
      ...newProfile,
      updatedAt: serverTimestamp(),
    });

    // 5. Load target CoA accounts if not already present (preserving historical accounts untouched)
    const existingKeys = new Set(existingAccounts.map((a) => `${a.frameworkId}_${a.code}`));
    const newCoa = getSeedCoa(change.toFrameworkId, org.functionalCurrency);
    for (const acc of newCoa) {
      if (existingKeys.has(`${change.toFrameworkId}_${acc.code}`)) continue;
      const accId = safeId(`${change.toFrameworkId}_${acc.code}_${stamp}`);
      const payload: Record<string, unknown> = {
        id: accId,
        ownerId: uid,
        frameworkId: change.toFrameworkId,
        code: acc.code,
        name: acc.name.slice(0, 180),
        classification: acc.classification,
        classLabel: acc.classLabel.slice(0, 100),
        statementCategory: acc.statementCategory.slice(0, 120),
        cashFlowCategory: inferCashFlowCategory(acc),
        normalBalance: acc.normalBalance,
        isActive: true,
        isRequired: acc.isRequired,
        isCustom: false,
        historical: false,
        openingBalance: 0,
        priorPeriodBalance: 0,
        currency: org.functionalCurrency.slice(0, 8),
        description: (acc.description || '').slice(0, 400),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (acc.parentCode) payload.parentCode = acc.parentCode;
      batch.set(doc(db, 'organizations', orgId, 'framework_chart_of_accounts', accId), payload);
    }

    // 6. Update organization's active framework pointer (does NOT touch historical journal_entries!)
    batch.update(doc(db, 'organizations', orgId), {
      primaryFrameworkId: change.toFrameworkId,
      frameworkVariant: (change.toVariant || 'standard').slice(0, 64),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    await logAuditEvent(orgId, 'switch_framework', 'organization', orgId, `Switched primary framework from ${change.fromFrameworkId} to ${change.toFrameworkId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveStatementApproval(
  orgId: string,
  input: Omit<StatementApproval, 'id' | 'ownerId' | 'createdAt'>
): Promise<StatementApproval> {
  const uid = getUid();
  const approvalId = makeId('apr');
  const path = `organizations/${orgId}/statement_approvals/${approvalId}`;
  try {
    const data = {
      id: approvalId,
      ownerId: uid,
      frameworkId: input.frameworkId,
      period: input.period.slice(0, 24),
      statementTitle: input.statementTitle.slice(0, 160),
      reviewNotes: (input.reviewNotes || '').slice(0, 600),
      validationPassed: input.validationPassed,
      approvedBy: input.approvedBy.slice(0, 120),
      createdAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'organizations', orgId, 'statement_approvals', approvalId), data);
    return data as StatementApproval;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function syncMasterStandardsCatalogToFirestore(): Promise<number> {
  const path = 'accounting_standards';
  try {
    const batch = writeBatch(db);
    let count = 0;

    for (const fw of ACCOUNTING_FRAMEWORKS) {
      batch.set(doc(db, 'accounting_frameworks', fw.id), {
        id: fw.id,
        code: fw.code,
        name: fw.name.slice(0, 160),
        shortName: fw.shortName.slice(0, 40),
        description: fw.description.slice(0, 1000),
        jurisdictionScope: fw.jurisdictionScope.slice(0, 240),
        issuingBody: fw.issuingBody.slice(0, 160),
        isParentFramework: fw.isParentFramework,
        ...(fw.parentFrameworkId ? { parentFrameworkId: fw.parentFrameworkId } : {}),
        currentVersion: fw.currentVersion.slice(0, 40),
        isCatalog: true,
        updatedAt: serverTimestamp(),
      });
      count++;
    }

    for (const std of ACCOUNTING_STANDARDS_SEED) {
      batch.set(doc(db, 'accounting_standards', std.id), {
        ...std,
        isCatalog: true,
        updatedAt: serverTimestamp(),
      });
      count++;
    }

    for (const ver of FRAMEWORK_VERSIONS_SEED) {
      batch.set(doc(db, 'framework_versions', ver.id), {
        ...ver,
        isCatalog: true,
        updatedAt: serverTimestamp(),
      });
      count++;
    }

    for (const eff of STANDARDS_EFFECTIVE_DATES_SEED) {
      batch.set(doc(db, 'standards_effective_dates', eff.id), {
        ...eff,
        isCatalog: true,
        updatedAt: serverTimestamp(),
      });
      count++;
    }

    await batch.commit();
    return count;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
