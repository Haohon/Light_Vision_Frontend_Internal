import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';

const storage = () => {
  const values = new Map();
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
};

beforeEach(() => {
  globalThis.window = globalThis;
  globalThis.sessionStorage = storage();
  globalThis.localStorage = storage();
});

const {
  readAccountOwner,
  readCachedAccountSession,
  writeAccountOwner,
  writeCachedAccountSession,
} = await import('../src/features/account/accountSessionCache.js');

const admin = { id: 1, username: 'admin', role: 'admin' };
const dbkl = { id: 7, username: 'dbkl', display_name: 'DBKL Viewer', role: 'dbkl' };

test("this tab's saved account is used while it is still the browser's account", () => {
  writeCachedAccountSession({ user: admin });
  writeAccountOwner(admin);
  assert.equal(readCachedAccountSession()?.user.id, 1);
});

test('a saved account from before the owner record existed is still used', () => {
  writeCachedAccountSession({ user: admin });
  assert.equal(readCachedAccountSession()?.user.id, 1);
});

test('another tab signed in as someone else: the saved account is dropped', () => {
  // This tab was the admin; the DBKL account then signed in in another tab,
  // which replaced the browser's one session cookie.
  writeCachedAccountSession({ user: admin });
  writeAccountOwner(admin);
  writeAccountOwner(dbkl);
  assert.equal(readCachedAccountSession(), null);
  assert.equal(sessionStorage.getItem('account_session_snapshot'), null);
});

test('another tab signed out: the saved account is dropped', () => {
  writeCachedAccountSession({ user: admin });
  writeAccountOwner(admin);
  writeAccountOwner(null);
  assert.equal(readCachedAccountSession(), null);
});

test('the owner is written only when it changes, so other tabs hear only changes', () => {
  writeAccountOwner(dbkl);
  const first = readAccountOwner();
  assert.deepEqual({ id: first.id, name: first.name }, { id: '7', name: 'DBKL Viewer' });
  localStorage.setItem = () => assert.fail('the same account must not be re-announced');
  writeAccountOwner({ ...dbkl });
});
