import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/*
 * 4 Nov: a tab left open overnight kept showing its admin account while
 * /field-reports and /selmos/stored-raw-telemetry answered 403 "Authentication
 * required" -- the 12 h session had expired and the page checked it only on
 * load and focus. A refused request now has the session checked at once.
 */
const events = [];
globalThis.window = {
  dispatchEvent: (event) => events.push(event.type),
  setTimeout,
  clearTimeout,
};
const reply = (status, body) => async () => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { get: () => 'application/json' },
  json: async () => body,
});

const { apiGet, SESSION_EXPIRED_EVENT } = await import('../src/api/client.js');

test('a request refused for want of a session raises the session-expired event', async () => {
  events.length = 0;
  globalThis.fetch = reply(403, { error: 'Authentication required' });
  await assert.rejects(apiGet('/field-reports?status=open'), { status: 403 });
  assert.deepEqual(events, [SESSION_EXPIRED_EVENT]);
});

test('a refusal for a missing permission, or any other error, does not', async () => {
  events.length = 0;
  globalThis.fetch = reply(403, { error: 'Permission denied', required_permission: 'x' });
  await assert.rejects(apiGet('/account/users'), { status: 403 });
  globalThis.fetch = reply(500, { error: 'boom' });
  await assert.rejects(apiGet('/analytics/x'), { status: 500 });
  assert.deepEqual(events, []);
});

test('the account check listens for it and runs every 5 minutes for every account', () => {
  const hook = readFileSync(
    new URL('../src/features/account/hooks/useAccountSession.js', import.meta.url),
    'utf8',
  );
  assert.match(hook, /window\.addEventListener\(SESSION_EXPIRED_EVENT, onExpired\)/);
  assert.match(hook, /const SESSION_CHECK_EVERY_MS = 5 \* 60 \* 1_000;/);
  assert.match(hook, /: SESSION_CHECK_EVERY_MS,/);
});
