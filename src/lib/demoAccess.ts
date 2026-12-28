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
import type { OrganizationBundle } from './firestoreService';
import type { Organization } from '../types/accounting';

// Created 2026-12-28T03:44:13-08:00 (UTC: 2026-12-28T11:44:13Z)
// Strictly expires exactly 14 days (2 weeks) later on 2027-01-11T11:44:13Z (03:44:13 PST).
export const DEMO_CREATED_AT_ISO = '2026-12-28T11:44:13Z';
export const DEMO_EXPIRES_AT_ISO = '2027-01-11T11:44:13Z';
export const DEMO_EXPIRES_AT_MS = Date.parse(DEMO_EXPIRES_AT_ISO);
export const DEMO_EXPIRY_LABEL = 'January 11, 2027 (11:44 UTC)';

// Sandboxed evaluation credentials — grants read/explore access strictly to local sample data only.
// Never grants access to Firebase Auth, Firestore, or any real organization records.
export const DEMO_LOGIN_EMAIL = 'demo@fincore-trial.local';
export const DEMO_LOGIN_CODE = 'FC-DEMO-14D';

const DEMO_SESSION_KEY = 'fincore_demo_session_v1';

export function isDemoExpired(nowMs: number = Date.now()): boolean {
  return !Number.isFinite(nowMs) || nowMs >= DEMO_EXPIRES_AT_MS;
}

export function getDemoTimeRemaining(nowMs: number = Date.now()): {
  expired: boolean;
  days: number;
  hours: number;
  label: string;
} {
  const diff = DEMO_EXPIRES_AT_MS - nowMs;
  if (diff <= 0) {
    return { expired: true, days: 0, hours: 0, label: 'Expired' };
  }
  const totalHours = Math.floor(diff / (1000 * 60 * 60));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days >= 1) {
    return {
      expired: false,
      days,
      hours,
      label: `${days}d ${hours}h remaining`,
    };
  }
  const mins = Math.max(1, Math.floor(diff / (1000 * 60)));
  return {
    expired: false,
    days: 0,
    hours,
    label: hours > 0 ? `${hours}h remaining` : `${mins}m remaining`,
  };
}

export function validateDemoCredentials(
  email: string,
  code: string,
  nowMs: number = Date.now()
): { ok: true } | { ok: false; reason: 'expired' | 'invalid' } {
  if (isDemoExpired(nowMs)) {
    return { ok: false, reason: 'expired' };
  }
  const normEmail = email.trim().toLowerCase();
  const normCode = code.trim().toUpperCase();
  if (normEmail === DEMO_LOGIN_EMAIL && normCode === DEMO_LOGIN_CODE) {
    return { ok: true };
  }
  return { ok: false, reason: 'invalid' };
}

export function validateDemoToken(
  token: string,
  nowMs: number = Date.now()
): { ok: true } | { ok: false; reason: 'expired' | 'invalid' } {
  if (isDemoExpired(nowMs)) {
    return { ok: false, reason: 'expired' };
  }
  if (token.trim().toUpperCase() === DEMO_LOGIN_CODE) {
    return { ok: true };
  }
  return { ok: false, reason: 'invalid' };
}

export function saveDemoSession(): void {
  try {
    sessionStorage.setItem(
      DEMO_SESSION_KEY,
      JSON.stringify({ active: true, expiresAt: DEMO_EXPIRES_AT_MS })
    );
  } catch {
    // Ignore storage restrictions
  }
}

export function hasActiveDemoSession(nowMs: number = Date.now()): boolean {
  if (isDemoExpired(nowMs)) {
    clearDemoSession();
    return false;
  }
  try {
    const raw = sessionStorage.getItem(DEMO_SESSION_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { active?: boolean; expiresAt?: number };
    return Boolean(parsed.active && parsed.expiresAt === DEMO_EXPIRES_AT_MS);
  } catch {
    return false;
  }
}

export function clearDemoSession(): void {
  try {
    sessionStorage.removeItem(DEMO_SESSION_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

const DEMO_OWNER_ID = 'demo_sandbox_user';

export function buildDemoOrganizations(): Organization[] {
  return [
    {
      id: 'demo_ohada_douala',
      ownerId: DEMO_OWNER_ID,
      name: 'Douala Agro-Industries SA (Demo)',
      country: 'Cameroon',
      regulatoryJurisdiction: 'OHADA / DGI Cameroon',
      functionalCurrency: 'XAF',
      presentationCurrency: 'XAF',
      fiscalYear: '2026',
      fiscalYearEnd: '2026-12-31',
      reportingPeriod: 'Annual (12 Months)',
      taxRegime: 'Régime du Réel (IS 33%, TVA 19.25%)',
      registrationNumber: 'RC/DLA/2021/B/0419',
      primaryFrameworkId: 'ohada_syscohada',
      frameworkVariant: 'normal',
      onboardingComplete: true,
    },
    {
      id: 'demo_uk_london',
      ownerId: DEMO_OWNER_ID,
      name: 'Thames Advisory Partners Ltd (Demo)',
      country: 'United Kingdom',
      regulatoryJurisdiction: 'FRC / Companies House',
      functionalCurrency: 'GBP',
      presentationCurrency: 'GBP',
      fiscalYear: '2026',
      fiscalYearEnd: '2026-12-31',
      reportingPeriod: 'Annual (12 Months)',
      taxRegime: 'UK Corporation Tax (25% / VAT 20%)',
      registrationNumber: 'UK-12849012',
      primaryFrameworkId: 'uk_gaap',
      frameworkVariant: 'FRS_102',
      onboardingComplete: true,
    },
  ];
}

export function buildDemoBundle(org: Organization): OrganizationBundle {
  const fw = org.primaryFrameworkId;
  const variant = org.frameworkVariant;
  const currency = org.functionalCurrency;
  const fy = org.fiscalYear;

  const profile = getFrameworkConfigProfile(fw, variant);
  const seedCoa = getSeedCoa(fw, currency);
  const seedMappings = getSeedMappings(fw);
  const seedRules = getSeedRules(fw, variant);
  const seedPolicies = getSeedPolicies(fw, variant);
  const seedTemplates = getSeedTemplates(fw, variant);
  const seedJournals = getSampleJournals(fw, fy);
  const seedAdjustments = getSampleGaapAdjustments(fw, fy);

  return {
    orgFrameworks: [
      {
        id: `of_${org.id}`,
        ownerId: DEMO_OWNER_ID,
        frameworkId: fw,
        variant,
        isPrimary: true,
        status: 'active',
        effectiveFrom: `${fy}-01-01`,
      },
    ],
    configurations: [
      {
        id: `cfg_${org.id}`,
        ownerId: DEMO_OWNER_ID,
        frameworkId: fw,
        variant,
        ...profile,
      },
    ],
    accounts: seedCoa.map((acc, idx) => ({
      id: `acc_${org.id}_${idx}`,
      ownerId: DEMO_OWNER_ID,
      frameworkId: fw,
      code: acc.code,
      name: acc.name,
      classification: acc.classification,
      classLabel: acc.classLabel,
      statementCategory: acc.statementCategory,
      cashFlowCategory: inferCashFlowCategory(acc),
      parentCode: acc.parentCode,
      normalBalance: acc.normalBalance,
      isActive: true,
      isRequired: acc.isRequired,
      openingBalance: acc.openingBalance ?? 0,
      currency: acc.currency || currency,
      description: acc.description,
    })),
    mappings: seedMappings.map((m, idx) => ({
      id: `map_${org.id}_${idx}`,
      ownerId: DEMO_OWNER_ID,
      sourceFrameworkId: fw,
      sourceAccountCode: m.sourceAccountCode,
      sourceAccountName: m.sourceAccountName,
      targetFrameworkId: m.targetFrameworkId,
      targetAccountCode: m.targetAccountCode,
      targetCategory: m.targetCategory,
      mappingQuality: m.mappingQuality,
      treatmentNote: m.treatmentNote,
      standardRef: m.standardRef,
    })),
    rules: seedRules.map((r, idx) => ({
      id: `rul_${org.id}_${idx}`,
      ownerId: DEMO_OWNER_ID,
      frameworkId: fw,
      topic: r.topic,
      standardRef: r.standardRef,
      ruleSummary: r.ruleSummary,
      postingBehavior: r.postingBehavior,
      measurementBasis: r.measurementBasis,
      sourceType: r.sourceType,
      isActive: true,
    })),
    policies: seedPolicies.map((p, idx) => ({
      id: `pol_${org.id}_${idx}`,
      ownerId: DEMO_OWNER_ID,
      frameworkId: fw,
      policyArea: p.policyArea,
      selectedTreatment: p.selectedTreatment,
      standardRef: p.standardRef,
      sourceType: p.sourceType,
      disclosureText: p.disclosureText,
      effectiveFrom: p.effectiveFrom,
      version: p.version,
    })),
    templates: seedTemplates.map((t, idx) => ({
      id: `tpl_${org.id}_${idx}`,
      ownerId: DEMO_OWNER_ID,
      frameworkId: fw,
      statementType: t.statementType,
      title: t.title,
      formatCode: t.formatCode,
      requiredByStandard: t.requiredByStandard,
      notesDisclosureCount: t.notesDisclosureCount,
    })),
    journals: seedJournals
      .map((j, idx) => {
        const totalDebit = j.lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
        const totalCredit = j.lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
        return {
          id: `je_${org.id}_${idx}`,
          ownerId: DEMO_OWNER_ID,
          frameworkId: fw,
          entryNumber: j.entryNumber,
          date: j.date,
          period: j.period,
          journalCode: j.journalCode,
          description: j.description,
          reference: j.reference,
          treatmentTopic: j.treatmentTopic,
          status: j.status,
          totalDebit,
          totalCredit,
          lines: j.lines,
          preparedBy: 'Demo Reviewer',
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date)),
    journalsTruncated: false,
    adjustments: seedAdjustments.map((a, idx) => {
      const totalDebit = a.lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
      const totalCredit = a.lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
      return {
        id: `adj_${org.id}_${idx}`,
        ownerId: DEMO_OWNER_ID,
        entryNumber: a.entryNumber,
        sourceFrameworkId: fw,
        targetFrameworkId: a.targetFrameworkId,
        period: a.period,
        date: a.date,
        differenceCategory: a.differenceCategory,
        standardRef: a.standardRef,
        explanation: a.explanation,
        supportingDocRef: a.supportingDocRef,
        status: a.status,
        totalDebit,
        totalCredit,
        lines: a.lines,
        preparedBy: 'Demo Reviewer',
      };
    }),
    reconciliations: [],
    changeHistory: [],
    approvals: [],
    fiscalPeriods: [
      {
        id: `fp_${org.id}_q1`,
        ownerId: DEMO_OWNER_ID,
        period: `${fy}-03`,
        fiscalYear: fy,
        status: 'open',
        notes: 'Q1 evaluation period (sandbox)',
      },
    ],
    fxRates:
      fw === 'ohada_syscohada'
        ? [
            {
              id: `fx_${org.id}_eur`,
              ownerId: DEMO_OWNER_ID,
              period: `${fy}-12`,
              fromCurrency: 'XAF',
              toCurrency: 'EUR',
              closingRate: 0.001524,
              averageRate: 0.001524,
              equityRate: 0.001524,
              source: 'BEAC Fixed Parity (655.957 XAF/EUR)',
            },
          ]
        : [
            {
              id: `fx_${org.id}_usd`,
              ownerId: DEMO_OWNER_ID,
              period: `${fy}-12`,
              fromCurrency: 'GBP',
              toCurrency: 'USD',
              closingRate: 1.27,
              averageRate: 1.25,
              equityRate: 1.22,
              source: 'Bank of England Reference Rate',
            },
          ],
    auditLogs: [
      {
        id: `aud_${org.id}_init`,
        ownerId: DEMO_OWNER_ID,
        action: 'DEMO_WORKSPACE_LOADED',
        entityType: 'organization',
        entityId: org.id,
        summary: `Initialized 14-day evaluation sandbox for ${org.name}`,
        actorUid: DEMO_OWNER_ID,
        actorName: 'Demo Sandbox',
        createdAt: { seconds: Math.floor(Date.parse(DEMO_CREATED_AT_ISO) / 1000) },
      },
    ],
    members: [],
  };
}
