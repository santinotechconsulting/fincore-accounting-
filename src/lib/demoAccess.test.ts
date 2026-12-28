import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDemoBundle,
  buildDemoOrganizations,
  DEMO_EXPIRES_AT_MS,
  DEMO_LOGIN_CODE,
  DEMO_LOGIN_EMAIL,
  isDemoExpired,
  validateDemoCredentials,
  validateDemoToken,
} from './demoAccess';
import { buildFinancialStatements } from './accountingEngine';

test('demo login accepts valid credentials before expiry and rejects at/after 14 days', () => {
  const beforeExpiry = DEMO_EXPIRES_AT_MS - 1000;
  const atExpiry = DEMO_EXPIRES_AT_MS;
  const afterExpiry = DEMO_EXPIRES_AT_MS + 86_400_000;

  assert.equal(isDemoExpired(beforeExpiry), false);
  assert.deepEqual(validateDemoCredentials(DEMO_LOGIN_EMAIL, DEMO_LOGIN_CODE, beforeExpiry), { ok: true });
  assert.deepEqual(validateDemoToken(DEMO_LOGIN_CODE, beforeExpiry), { ok: true });

  assert.equal(isDemoExpired(atExpiry), true);
  assert.deepEqual(validateDemoCredentials(DEMO_LOGIN_EMAIL, DEMO_LOGIN_CODE, atExpiry), {
    ok: false,
    reason: 'expired',
  });
  assert.deepEqual(validateDemoToken(DEMO_LOGIN_CODE, afterExpiry), {
    ok: false,
    reason: 'expired',
  });
  assert.deepEqual(validateDemoCredentials(DEMO_LOGIN_EMAIL, 'WRONG-CODE', beforeExpiry), {
    ok: false,
    reason: 'invalid',
  });
});

test('demo organizations produce balanced financial statements and reconciled cash flows', () => {
  const orgs = buildDemoOrganizations();
  assert.equal(orgs.length, 2);
  for (const org of orgs) {
    const bundle = buildDemoBundle(org);
    const st = buildFinancialStatements(org, bundle.accounts, bundle.journals, false);
    assert.equal(st.isBalanced, true, `${org.name} trial balance must balance`);
    assert.equal(st.cashFlowReconciles, true, `${org.name} cash flow must reconcile`);
  }
});
