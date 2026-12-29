export type FrameworkId =
  | 'ohada_syscohada'
  | 'uk_gaap'
  | 'uk_adopted_ifrs'
  | 'ifrs'
  | 'ias_component'
  | 'custom';

export type AccountClassification =
  | 'asset'
  | 'liability'
  | 'equity'
  | 'revenue'
  | 'expense'
  | 'off_balance'
  | 'analytical';

export type NormalBalance = 'debit' | 'credit';

export type MappingQuality =
  | 'exact'
  | 'partial'
  | 'reclassification'
  | 'recognition_difference'
  | 'unmapped';

export type SourceType = 'official_standard' | 'internal_policy';

export type StatementType =
  | 'balance_sheet'
  | 'income_statement'
  | 'cash_flow'
  | 'changes_in_equity'
  | 'notes'
  | 'trial_balance';

export type CashFlowCategory =
  | 'operating'
  | 'investing'
  | 'financing'
  | 'cash'
  | 'none';

export type PeriodStatus = 'open' | 'soft_closed' | 'locked';

export type MemberRole = 'admin' | 'preparer' | 'reviewer' | 'auditor';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  professionalTitle?: string;
  activeOrgId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AccountingFramework {
  id: FrameworkId;
  code: string;
  name: string;
  shortName: string;
  description: string;
  jurisdictionScope: string;
  issuingBody: string;
  isParentFramework: boolean;
  parentFrameworkId?: FrameworkId;
  currentVersion: string;
  variants: {
    id: string;
    label: string;
    description: string;
  }[];
  defaultCurrency: string;
  defaultTaxRegime: string;
  defaultStatementFormat: string;
  defaultCoaTemplate: string;
  defaultCountry: string;
  defaultJurisdiction: string;
  numberingStructure: string;
  journalCodes: { code: string; name: string }[];
  keyHighlights: string[];
  isCatalog: boolean;
}

export interface AccountingStandard {
  id: string;
  frameworkId: FrameworkId | 'shared_ifrs';
  reference: string;
  name: string;
  description: string;
  effectiveDate: string;
  applicablePeriods: string;
  supersededStatus: 'active' | 'upcoming' | 'superseded' | 'amended';
  accountingTreatment: string;
  recognitionRules: string;
  measurementRules: string;
  disclosureRequirements: string;
  implementationNotes: string;
  version: string;
  sourceType: SourceType;
  isCatalog: boolean;
}

export interface FrameworkVersion {
  id: string;
  frameworkId: FrameworkId;
  versionNumber: string;
  releaseDate: string;
  summary: string;
  status: 'current' | 'upcoming' | 'archived';
  isCatalog: boolean;
}

export interface StandardEffectiveDate {
  id: string;
  standardReference: string;
  frameworkId: FrameworkId | 'shared_ifrs';
  effectiveFrom: string;
  earlyAdoptionAllowed: boolean;
  changeSummary: string;
  impactLevel: 'high' | 'medium' | 'low';
  isCatalog: boolean;
}

export interface Organization {
  id: string;
  ownerId: string;
  name: string;
  legalForm?: string;
  registrationNumber?: string;
  country: string;
  regulatoryJurisdiction: string;
  functionalCurrency: string;
  presentationCurrency: string;
  fiscalYear: string;
  fiscalYearStart?: string;
  fiscalYearEnd?: string;
  reportingPeriod?: string;
  taxRegime?: string;
  statementFormat?: string;
  coaTemplate?: string;
  primaryFrameworkId: FrameworkId;
  frameworkVariant: string;
  earlyAdoptIfrs18?: boolean;
  hasSampleData?: boolean;
  parentOrgId?: string;
  ownershipPct?: number;
  onboardingComplete: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrganizationFramework {
  id: string;
  ownerId: string;
  frameworkId: FrameworkId;
  variant: string;
  isPrimary: boolean;
  status: 'active' | 'secondary_reporting' | 'historical' | 'pending_activation';
  effectiveFrom: string;
  effectiveTo?: string;
  fiscalYear?: string;
  version?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FrameworkConfiguration {
  id: string;
  ownerId: string;
  frameworkId: FrameworkId;
  variant: string;
  numberingStructure?: string;
  statementFormat: string;
  journalConfiguration?: string;
  recognitionRules?: string;
  measurementRules?: string;
  depreciationPolicy?: string;
  inventoryRules?: string;
  revenueRecognition?: string;
  leaseAccounting?: string;
  provisionAccounting?: string;
  impairmentRules?: string;
  consolidationRules?: string;
  disclosureRequirements?: string;
  deferredTaxPolicy?: string;
  employeeBenefitsPolicy?: string;
  financialInstrumentsPolicy?: string;
  updatedAt?: unknown;
}

export interface ChartOfAccount {
  id: string;
  ownerId: string;
  frameworkId: string;
  code: string;
  name: string;
  classification: AccountClassification;
  classLabel?: string;
  statementCategory?: string;
  cashFlowCategory?: CashFlowCategory;
  parentCode?: string;
  normalBalance: NormalBalance;
  isActive: boolean;
  isRequired: boolean;
  isCustom?: boolean;
  historical?: boolean;
  openingBalance?: number;
  priorPeriodBalance?: number;
  currency?: string;
  description?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AccountMapping {
  id: string;
  ownerId: string;
  sourceFrameworkId: string;
  sourceAccountCode: string;
  sourceAccountName?: string;
  targetFrameworkId: string;
  targetAccountCode?: string;
  targetCategory: string;
  mappingQuality: MappingQuality;
  treatmentNote?: string;
  standardRef?: string;
  updatedAt?: unknown;
}

export interface AccountingRule {
  id: string;
  ownerId: string;
  frameworkId: string;
  topic: string;
  standardRef?: string;
  ruleSummary: string;
  postingBehavior?: string;
  measurementBasis?: string;
  sourceType: SourceType;
  isActive: boolean;
  updatedAt?: unknown;
}

export interface AccountingPolicySetting {
  id: string;
  ownerId: string;
  frameworkId: string;
  policyArea: string;
  selectedTreatment: string;
  standardRef?: string;
  sourceType: SourceType;
  disclosureText?: string;
  effectiveFrom?: string;
  version?: string;
  updatedAt?: unknown;
}

export interface ReportingTemplate {
  id: string;
  ownerId: string;
  frameworkId: string;
  statementType: StatementType;
  title: string;
  formatCode?: string;
  requiredByStandard: boolean;
  notesDisclosureCount?: number;
  updatedAt?: unknown;
}

export interface JournalLine {
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  memo?: string;
  dimensionTag?: string;
}

export interface JournalEntry {
  id: string;
  ownerId: string;
  frameworkId: string;
  entryNumber: string;
  date: string;
  period: string;
  journalCode: string;
  description: string;
  reference?: string;
  treatmentTopic?: string;
  status: 'draft' | 'posted' | 'approved';
  totalDebit: number;
  totalCredit: number;
  lines: JournalLine[];
  preparedBy: string;
  preparedByUid?: string;
  approvedBy?: string;
  approvedByUid?: string;
  reversedByEntryId?: string;
  reversalOfEntryId?: string;
  attachmentName?: string;
  attachmentUrl?: string;
  isClosingEntry?: boolean;
  isSample?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GaapAdjustmentLine {
  accountCode: string;
  targetCategory: string;
  statementClass?: AccountClassification;
  debit: number;
  credit: number;
  narrative?: string;
}

export interface GaapAdjustmentEntry {
  id: string;
  ownerId: string;
  entryNumber: string;
  sourceFrameworkId: string;
  targetFrameworkId: string;
  period: string;
  date: string;
  differenceCategory?: string;
  standardRef?: string;
  explanation: string;
  supportingDocRef?: string;
  status: 'draft' | 'reviewed' | 'approved';
  totalDebit: number;
  totalCredit: number;
  lines: GaapAdjustmentLine[];
  preparedBy: string;
  preparedByUid?: string;
  approvedBy?: string;
  approvedByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FiscalPeriod {
  id: string;
  ownerId: string;
  period: string;
  fiscalYear: string;
  status: PeriodStatus;
  totalAssets?: number;
  totalLiabilities?: number;
  totalEquity?: number;
  netIncome?: number;
  closedBy?: string;
  notes?: string;
  updatedAt?: unknown;
}

export interface FxRate {
  id: string;
  ownerId: string;
  period: string;
  fromCurrency: string;
  toCurrency: string;
  closingRate: number;
  averageRate: number;
  equityRate: number;
  source?: string;
  updatedAt?: unknown;
}

export interface AuditLogEntry {
  id: string;
  ownerId: string;
  actorName: string;
  actorUid: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt?: unknown;
}

export interface OrgMember {
  id: string;
  ownerId: string;
  memberUid?: string;
  email: string;
  displayName: string;
  role: MemberRole;
  status: 'active' | 'invited' | 'revoked';
  updatedAt?: unknown;
}

export interface GaapReconciliationRecord {
  id: string;
  ownerId: string;
  sourceFrameworkId: string;
  targetFrameworkId: string;
  period: string;
  sourceEquity: number;
  equityAdjustments?: number;
  targetEquity: number;
  sourceNetIncome: number;
  incomeAdjustments?: number;
  targetNetIncome: number;
  summaryExplanation?: string;
  supportingDocRef?: string;
  status: 'draft' | 'approved';
  preparedBy: string;
  approvedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FrameworkChangeHistory {
  id: string;
  ownerId: string;
  fromFrameworkId: string;
  fromVariant?: string;
  toFrameworkId: FrameworkId;
  toVariant?: string;
  effectiveDate: string;
  warningAcknowledged: boolean;
  backupSnapshotRef: string;
  backupAccountCount?: number;
  backupEntryCount?: number;
  incompatibleTreatments?: string[];
  outstandingAdjustmentsCount?: number;
  openingBalanceReconciled: boolean;
  status: 'pending_approval' | 'approved_active' | 'cancelled';
  reason?: string;
  requestedBy: string;
  approvedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StatementApproval {
  id: string;
  ownerId: string;
  frameworkId: string;
  period: string;
  statementTitle: string;
  reviewNotes?: string;
  validationPassed: boolean;
  approvedBy: string;
  createdAt?: unknown;
}

export interface Contact {
  id: string;
  ownerId: string;
  type: 'customer' | 'vendor' | 'both';
  name: string;
  email?: string;
  phone?: string;
  taxId?: string;
  country?: string;
  paymentTermsDays: number;
  defaultAccountCode?: string;
  currency: string;
  isActive: boolean;
  updatedAt?: unknown;
}

export interface CommercialDocLine {
  description: string;
  accountCode: string;
  quantity: number;
  unitPrice: number;
  taxRatePct: number;
  lineTotal: number;
  dimensionTag?: string;
}

export interface CommercialDocument {
  id: string;
  ownerId: string;
  docType: 'invoice' | 'bill';
  docNumber: string;
  contactId: string;
  contactName: string;
  issueDate: string;
  dueDate: string;
  currency: string;
  subtotal: number;
  taxTotal: number;
  total: number;
  paidAmount: number;
  status: 'draft' | 'issued' | 'partially_paid' | 'paid' | 'void';
  lines: CommercialDocLine[];
  notes?: string;
  linkedJournalId?: string;
  attachmentName?: string;
  attachmentUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BankStatementLine {
  id: string;
  ownerId: string;
  bankAccountCode: string;
  date: string;
  description: string;
  reference?: string;
  amount: number; // positive = inflow, negative = outflow
  status: 'unmatched' | 'matched' | 'excluded';
  matchedJournalId?: string;
  suggestedAccountCode?: string;
  ruleId?: string;
  updatedAt?: unknown;
}

export interface BankMatchRule {
  id: string;
  ownerId: string;
  name: string;
  keyword: string;
  direction: 'any' | 'inflow' | 'outflow';
  targetAccountCode: string;
  targetAccountName?: string;
  dimensionTag?: string;
  isActive: boolean;
  updatedAt?: unknown;
}

export interface FixedAssetRecord {
  id: string;
  ownerId: string;
  assetKind: 'ppe' | 'intangible' | 'lease_rou';
  tag: string;
  name: string;
  category: string;
  acquisitionDate: string;
  cost: number;
  residualValue: number;
  usefulLifeYears: number;
  method: 'straight_line' | 'declining_balance';
  accumulatedDepreciation: number;
  status: 'active' | 'disposed';
  assetAccountCode: string;
  accumDepAccountCode: string;
  depExpenseAccountCode: string;
  leaseLiabilityAccountCode?: string;
  interestExpenseAccountCode?: string;
  annualLeasePayment?: number;
  discountRatePct?: number;
  location?: string;
  updatedAt?: unknown;
}

export interface BudgetLine {
  id: string;
  ownerId: string;
  fiscalYear: string;
  period: string; // e.g., '2026' or '2026-Q1' or '2026-03'
  accountCode: string;
  accountName: string;
  budgetAmount: number;
  dimensionTag?: string;
  notes?: string;
  updatedAt?: unknown;
}

export interface DimensionTag {
  id: string;
  ownerId: string;
  type: 'department' | 'branch' | 'project' | 'grant';
  code: string;
  name: string;
  isActive: boolean;
  updatedAt?: unknown;
}

export interface RecurringTemplate {
  id: string;
  ownerId: string;
  name: string;
  frequency: 'monthly' | 'quarterly' | 'annual';
  nextRunDate: string;
  journalCode: string;
  description: string;
  lines: JournalLine[];
  isActive: boolean;
  lastRunDate?: string;
  updatedAt?: unknown;
}

export interface InventoryItem {
  id: string;
  ownerId: string;
  sku: string;
  name: string;
  unit: string;
  quantityOnHand: number;
  averageUnitCost: number;
  inventoryAccountCode: string;
  cogsAccountCode: string;
  reorderLevel: number;
  isActive: boolean;
  updatedAt?: unknown;
}

export type AppSection =
  | 'dashboard'
  | 'frameworks'
  | 'coa'
  | 'journals'
  | 'subledger'
  | 'banking'
  | 'assets'
  | 'inventory'
  | 'planning'
  | 'tax'
  | 'reports'
  | 'multi_gaap'
  | 'consolidation'
  | 'standards'
  | 'switching'
  | 'compliance'
  | 'settings';

