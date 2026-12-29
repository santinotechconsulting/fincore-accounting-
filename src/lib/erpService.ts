import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BankMatchRule,
  BankStatementLine,
  BudgetLine,
  CommercialDocument,
  Contact,
  DimensionTag,
  FixedAssetRecord,
  InventoryItem,
  RecurringTemplate,
} from '../types/accounting';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
}

function getUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in with Google to save changes to the live database.');
  return uid;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export interface ErpBundle {
  contacts: Contact[];
  commercialDocs: CommercialDocument[];
  bankLines: BankStatementLine[];
  bankRules: BankMatchRule[];
  fixedAssets: FixedAssetRecord[];
  budgets: BudgetLine[];
  dimensions: DimensionTag[];
  recurringTemplates: RecurringTemplate[];
  inventoryItems: InventoryItem[];
}

export const EMPTY_ERP_BUNDLE: ErpBundle = {
  contacts: [],
  commercialDocs: [],
  bankLines: [],
  bankRules: [],
  fixedAssets: [],
  budgets: [],
  dimensions: [],
  recurringTemplates: [],
  inventoryItems: [],
};

async function loadSub<T>(orgId: string, sub: string, maxDocs = 300): Promise<T[]> {
  const uid = getUid();
  const path = `organizations/${orgId}/${sub}`;
  try {
    const q = query(
      collection(db, 'organizations', orgId, sub),
      where('ownerId', '==', uid),
      limit(maxDocs)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as T);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadErpBundle(orgId: string): Promise<ErpBundle> {
  const [
    contacts,
    commercialDocs,
    bankLines,
    bankRules,
    fixedAssets,
    budgets,
    dimensions,
    recurringTemplates,
    inventoryItems,
  ] = await Promise.all([
    loadSub<Contact>(orgId, 'contacts'),
    loadSub<CommercialDocument>(orgId, 'commercial_documents'),
    loadSub<BankStatementLine>(orgId, 'bank_lines'),
    loadSub<BankMatchRule>(orgId, 'bank_rules'),
    loadSub<FixedAssetRecord>(orgId, 'fixed_assets'),
    loadSub<BudgetLine>(orgId, 'budgets'),
    loadSub<DimensionTag>(orgId, 'dimensions'),
    loadSub<RecurringTemplate>(orgId, 'recurring_templates'),
    loadSub<InventoryItem>(orgId, 'inventory_items'),
  ]);
  return {
    contacts: contacts.sort((a, b) => a.name.localeCompare(b.name)),
    commercialDocs: commercialDocs.sort((a, b) => b.issueDate.localeCompare(a.issueDate)),
    bankLines: bankLines.sort((a, b) => b.date.localeCompare(a.date)),
    bankRules,
    fixedAssets,
    budgets,
    dimensions,
    recurringTemplates,
    inventoryItems: inventoryItems.sort((a, b) => a.sku.localeCompare(b.sku)),
  };
}

// Contacts
export async function saveContact(
  orgId: string,
  input: Omit<Contact, 'id' | 'ownerId' | 'updatedAt'>
): Promise<Contact> {
  const uid = getUid();
  const id = makeId('cnt');
  const path = `organizations/${orgId}/contacts/${id}`;
  const data = {
    id,
    ownerId: uid,
    type: input.type,
    name: input.name.trim().slice(0, 160),
    email: (input.email || '').trim().slice(0, 200),
    phone: (input.phone || '').trim().slice(0, 40),
    taxId: (input.taxId || '').trim().slice(0, 64),
    country: (input.country || '').trim().slice(0, 100),
    paymentTermsDays: Math.min(365, Math.max(0, Number(input.paymentTermsDays) || 30)),
    defaultAccountCode: (input.defaultAccountCode || '').trim().slice(0, 24),
    currency: (input.currency || 'USD').trim().toUpperCase().slice(0, 8),
    isActive: true,
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'organizations', orgId, 'contacts', id), data);
    return data as Contact;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteContact(orgId: string, id: string): Promise<void> {
  const path = `organizations/${orgId}/contacts/${id}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'contacts', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Commercial Documents (Invoices & Bills)
export async function saveCommercialDocument(
  orgId: string,
  input: Omit<CommercialDocument, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<CommercialDocument> {
  const uid = getUid();
  const id = makeId(input.docType === 'invoice' ? 'inv' : 'bil');
  const path = `organizations/${orgId}/commercial_documents/${id}`;
  const data = stripUndefined({
    ...input,
    id,
    ownerId: uid,
    docNumber: input.docNumber.trim().slice(0, 40),
    contactName: input.contactName.trim().slice(0, 160),
    notes: (input.notes || '').trim().slice(0, 500),
    attachmentName: (input.attachmentName || '').trim().slice(0, 160),
    attachmentUrl: (input.attachmentUrl || '').trim().slice(0, 500),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'organizations', orgId, 'commercial_documents', id), data);
    return data as unknown as CommercialDocument;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCommercialDocument(
  orgId: string,
  id: string,
  updates: Partial<CommercialDocument>
): Promise<void> {
  const path = `organizations/${orgId}/commercial_documents/${id}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId, 'commercial_documents', id), {
      ...stripUndefined(updates as Record<string, unknown>),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDraftCommercialDocument(orgId: string, id: string): Promise<void> {
  const path = `organizations/${orgId}/commercial_documents/${id}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'commercial_documents', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Bank Lines & Rules
export async function bulkSaveBankLines(
  orgId: string,
  lines: Omit<BankStatementLine, 'id' | 'ownerId' | 'updatedAt'>[]
): Promise<number> {
  const uid = getUid();
  const path = `organizations/${orgId}/bank_lines`;
  try {
    const batch = writeBatch(db);
    let count = 0;
    for (const l of lines.slice(0, 200)) {
      const id = makeId('bnk');
      batch.set(doc(db, 'organizations', orgId, 'bank_lines', id), {
        id,
        ownerId: uid,
        bankAccountCode: l.bankAccountCode.slice(0, 24),
        date: l.date.slice(0, 16),
        description: l.description.slice(0, 300),
        reference: (l.reference || '').slice(0, 80),
        amount: Number(l.amount) || 0,
        status: l.status,
        matchedJournalId: l.matchedJournalId || '',
        suggestedAccountCode: (l.suggestedAccountCode || '').slice(0, 24),
        ruleId: l.ruleId || '',
        updatedAt: serverTimestamp(),
      });
      count += 1;
    }
    await batch.commit();
    return count;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateBankLine(
  orgId: string,
  id: string,
  updates: Partial<BankStatementLine>
): Promise<void> {
  const path = `organizations/${orgId}/bank_lines/${id}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId, 'bank_lines', id), {
      ...stripUndefined(updates as Record<string, unknown>),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveBankRule(
  orgId: string,
  input: Omit<BankMatchRule, 'id' | 'ownerId' | 'updatedAt'>
): Promise<BankMatchRule> {
  const uid = getUid();
  const id = makeId('brl');
  const path = `organizations/${orgId}/bank_rules/${id}`;
  const data = {
    id,
    ownerId: uid,
    name: input.name.trim().slice(0, 120),
    keyword: input.keyword.trim().slice(0, 120),
    direction: input.direction,
    targetAccountCode: input.targetAccountCode.trim().slice(0, 24),
    targetAccountName: (input.targetAccountName || '').trim().slice(0, 160),
    dimensionTag: (input.dimensionTag || '').trim().slice(0, 64),
    isActive: true,
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'organizations', orgId, 'bank_rules', id), data);
    return data as BankMatchRule;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteBankRule(orgId: string, id: string): Promise<void> {
  const path = `organizations/${orgId}/bank_rules/${id}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'bank_rules', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Fixed Assets & Leases
export async function saveFixedAsset(
  orgId: string,
  input: Omit<FixedAssetRecord, 'id' | 'ownerId' | 'updatedAt'>
): Promise<FixedAssetRecord> {
  const uid = getUid();
  const id = makeId('ast');
  const path = `organizations/${orgId}/fixed_assets/${id}`;
  const data = stripUndefined({
    ...input,
    id,
    ownerId: uid,
    tag: input.tag.trim().slice(0, 40),
    name: input.name.trim().slice(0, 160),
    category: input.category.trim().slice(0, 80),
    location: (input.location || '').trim().slice(0, 120),
    updatedAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'organizations', orgId, 'fixed_assets', id), data);
    return data as unknown as FixedAssetRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateFixedAsset(
  orgId: string,
  id: string,
  updates: Partial<FixedAssetRecord>
): Promise<void> {
  const path = `organizations/${orgId}/fixed_assets/${id}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId, 'fixed_assets', id), {
      ...stripUndefined(updates as Record<string, unknown>),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteFixedAsset(orgId: string, id: string): Promise<void> {
  const path = `organizations/${orgId}/fixed_assets/${id}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'fixed_assets', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Budgets
export async function saveBudgetLine(
  orgId: string,
  input: Omit<BudgetLine, 'id' | 'ownerId' | 'updatedAt'>
): Promise<BudgetLine> {
  const uid = getUid();
  const id = makeId('bdg');
  const path = `organizations/${orgId}/budgets/${id}`;
  const data = {
    id,
    ownerId: uid,
    fiscalYear: input.fiscalYear.slice(0, 16),
    period: input.period.slice(0, 24),
    accountCode: input.accountCode.slice(0, 24),
    accountName: input.accountName.slice(0, 180),
    budgetAmount: Number(input.budgetAmount) || 0,
    dimensionTag: (input.dimensionTag || '').slice(0, 64),
    notes: (input.notes || '').slice(0, 300),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'organizations', orgId, 'budgets', id), data);
    return data as BudgetLine;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteBudgetLine(orgId: string, id: string): Promise<void> {
  const path = `organizations/${orgId}/budgets/${id}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'budgets', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Dimensions
export async function saveDimensionTag(
  orgId: string,
  input: Omit<DimensionTag, 'id' | 'ownerId' | 'updatedAt'>
): Promise<DimensionTag> {
  const uid = getUid();
  const id = makeId('dim');
  const path = `organizations/${orgId}/dimensions/${id}`;
  const data = {
    id,
    ownerId: uid,
    type: input.type,
    code: input.code.trim().toUpperCase().slice(0, 32),
    name: input.name.trim().slice(0, 120),
    isActive: true,
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'organizations', orgId, 'dimensions', id), data);
    return data as DimensionTag;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteDimensionTag(orgId: string, id: string): Promise<void> {
  const path = `organizations/${orgId}/dimensions/${id}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'dimensions', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Recurring Templates
export async function saveRecurringTemplate(
  orgId: string,
  input: Omit<RecurringTemplate, 'id' | 'ownerId' | 'updatedAt'>
): Promise<RecurringTemplate> {
  const uid = getUid();
  const id = makeId('rec');
  const path = `organizations/${orgId}/recurring_templates/${id}`;
  const data = stripUndefined({
    ...input,
    id,
    ownerId: uid,
    name: input.name.trim().slice(0, 140),
    description: input.description.trim().slice(0, 300),
    updatedAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'organizations', orgId, 'recurring_templates', id), data);
    return data as unknown as RecurringTemplate;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateRecurringTemplate(
  orgId: string,
  id: string,
  updates: Partial<RecurringTemplate>
): Promise<void> {
  const path = `organizations/${orgId}/recurring_templates/${id}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId, 'recurring_templates', id), {
      ...stripUndefined(updates as Record<string, unknown>),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteRecurringTemplate(orgId: string, id: string): Promise<void> {
  const path = `organizations/${orgId}/recurring_templates/${id}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'recurring_templates', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Inventory Items
export async function saveInventoryItem(
  orgId: string,
  input: Omit<InventoryItem, 'id' | 'ownerId' | 'updatedAt'>
): Promise<InventoryItem> {
  const uid = getUid();
  const id = makeId('sku');
  const path = `organizations/${orgId}/inventory_items/${id}`;
  const data = {
    ...input,
    id,
    ownerId: uid,
    sku: input.sku.trim().toUpperCase().slice(0, 40),
    name: input.name.trim().slice(0, 160),
    unit: input.unit.trim().slice(0, 24),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'organizations', orgId, 'inventory_items', id), data);
    return data as InventoryItem;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateInventoryItem(
  orgId: string,
  id: string,
  updates: Partial<InventoryItem>
): Promise<void> {
  const path = `organizations/${orgId}/inventory_items/${id}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId, 'inventory_items', id), {
      ...stripUndefined(updates as Record<string, unknown>),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteInventoryItem(orgId: string, id: string): Promise<void> {
  const path = `organizations/${orgId}/inventory_items/${id}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'inventory_items', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
