# FinCore Multi-Framework Security Specification

## Data Invariants
1. **Strict Tenant Isolation**: Every organization record and every organization-scoped subcollection (`organization_frameworks`, `framework_configurations`, `framework_chart_of_accounts`, `framework_account_mappings`, `framework_accounting_rules`, `accounting_policy_settings`, `framework_reporting_templates`, `journal_entries`, `gaap_adjustment_entries`, `gaap_adjustment_lines`, `gaap_reconciliation_records`, `framework_change_history`, `statement_approvals`) belongs to a single `ownerId` verified against the parent `organizations/{orgId}` document.
2. **Identity & Email Verification**: All write operations and tenant reads require `request.auth != null && request.auth.token.email_verified == true`.
3. **Double-Entry Balance Invariant**: Both `journal_entries` and `gaap_adjustment_entries` require `totalDebit >= 0`, `totalCredit >= 0`, `lines.size() >= 2 && lines.size() <= 20`, and `|totalDebit - totalCredit| < 0.01`.
4. **Non-Destructive Multi-GAAP Layer**: Multi-GAAP adjustments reside strictly in `gaap_adjustment_entries` and `gaap_adjustment_lines`, never modifying primary `journal_entries`.
5. **Immutable Audit Trail**: `createdAt` and `ownerId` are immutable on updates; `updatedAt` must equal `request.time`. Approved records (`status == 'approved'` or `status == 'approved_active'`) are terminal-state locked for non-admin users.
6. **Master Catalog Integrity**: Global catalogs (`accounting_frameworks`, `accounting_standards`, `framework_versions`, `standards_effective_dates`) are readable only via scoped `isCatalog == true` queries and writable strictly by verified admins (`admins/{uid}` or verified bootstrap admin).
7. **PII Isolation**: User profiles under `/users/{userId}` are readable and writable solely by the owning `userId` (no blanket `list` access).

## The Dirty Dozen Adversarial Payloads
1. **Cross-Tenant Org Read**: User B attempts `get /organizations/org_a`. Expected: `PERMISSION_DENIED`.
2. **Shadow Field Injection**: User A creates `/organizations/org_a` with `{ ..., isSuperAdmin: true }`. Expected: `PERMISSION_DENIED` (rejected by `keys().hasOnly(...)`).
3. **Owner Spoofing**: User A creates `/organizations/org_a` with `{ ..., ownerId: "user_b" }`. Expected: `PERMISSION_DENIED`.
4. **Unverified Admin Spoof**: Attacker signs in with `email: "santinoweb06@gmail.com"` and `email_verified: false` and tries to write `/accounting_standards/ifrs_18`. Expected: `PERMISSION_DENIED`.
5. **Unbalanced Journal Posting**: User A creates `/organizations/org_a/journal_entries/je_bad` with `totalDebit: 5000, totalCredit: 4200`. Expected: `PERMISSION_DENIED`.
6. **ID Poisoning**: User A writes to `/organizations/` + 500-char string with spaces/slashes. Expected: `PERMISSION_DENIED`.
7. **Orphan Subcollection Write**: User A creates `/organizations/nonexistent_org/framework_chart_of_accounts/acc_1`. Expected: `PERMISSION_DENIED` (Master Gate parent check).
8. **Blanket List Scraping**: User B runs `list /organizations` without `where('ownerId', '==', 'user_b')`. Expected: `PERMISSION_DENIED`.
9. **Terminal State Mutation**: User A attempts to alter an already `approved` `gaap_reconciliation_records` document back to `draft`. Expected: `PERMISSION_DENIED`.
10. **Client Timestamp Forgery**: User A creates `journal_entries/je_1` with `createdAt: "2020-01-01T00:00:00Z"`. Expected: `PERMISSION_DENIED` (`createdAt == request.time`).
11. **Oversized Array Attack**: User A creates `journal_entries/je_big` with `lines` containing 50 elements. Expected: `PERMISSION_DENIED` (`lines.size() <= 20`).
12. **PII Leak Attempt**: User B runs `get /users/user_a` or `list /users`. Expected: `PERMISSION_DENIED`.
