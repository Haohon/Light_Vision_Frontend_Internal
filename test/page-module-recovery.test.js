import assert from 'node:assert/strict';
import test from 'node:test';

import { loadPageModule, PAGE_DOWNLOAD_FAILED_MESSAGE } from '../src/utils/pageModules.js';
import { reloadForFailedChunk } from '../src/utils/chunkRecovery.js';

const page = { default: () => null };

test('a page that downloads is handed to React as it is', async () => {
  assert.equal(await loadPageModule(() => Promise.resolve(page), { reloading: () => false }), page);
});

test('an undefined page module is a clear error, never a crash on .default', async () => {
  // Vite's preload helper resolves undefined when its error was cancelled.
  await assert.rejects(
    loadPageModule(() => Promise.resolve(undefined), { reloading: () => false }),
    { message: PAGE_DOWNLOAD_FAILED_MESSAGE },
  );
});

test('while the page reloads to recover, the loading screen stays up', async () => {
  const outcome = await Promise.race([
    loadPageModule(() => Promise.resolve(undefined), { reloading: () => true }).then(
      () => 'settled',
      () => 'rejected',
    ),
    new Promise((resolve) => setTimeout(() => resolve('pending'), 50)),
  ]);
  assert.equal(outcome, 'pending');
});

test('a failed download reloads once, then not again within 30 s', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  let reloads = 0;
  const location = {
    reload: () => {
      reloads += 1;
    },
  };
  assert.equal(reloadForFailedChunk({ storage, location, now: 1_000_000 }), true);
  assert.equal(reloads, 1);
});

test('no session storage means no reload, so no loop', async () => {
  const { reloadForFailedChunk: fresh } = await import(
    `../src/utils/chunkRecovery.js?fresh=${Date.now()}`
  );
  const storage = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {},
  };
  let reloads = 0;
  assert.equal(
    fresh({
      storage,
      location: {
        reload: () => {
          reloads += 1;
        },
      },
      now: 1,
    }),
    false,
  );
  assert.equal(reloads, 0);
});

test('a second failure inside 30 s does not reload again', async () => {
  const { reloadForFailedChunk: fresh } = await import(
    `../src/utils/chunkRecovery.js?second=${Date.now()}`
  );
  const store = new Map([['s5_vite_chunk_recovery', String(1_000_000)]]);
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  let reloads = 0;
  assert.equal(
    fresh({
      storage,
      location: {
        reload: () => {
          reloads += 1;
        },
      },
      now: 1_010_000,
    }),
    false,
  );
  assert.equal(reloads, 0);
});

test('a chunk that did not arrive reads in plain words; a bug in the page passes through', async () => {
  await assert.rejects(
    loadPageModule(
      () =>
        Promise.reject(
          new TypeError(
            'Failed to fetch dynamically imported module: http://x/v2/assets/ReportsPage-abc.js',
          ),
        ),
      { reloading: () => false },
    ),
    { message: PAGE_DOWNLOAD_FAILED_MESSAGE },
  );
  await assert.rejects(
    loadPageModule(
      () => Promise.reject(new ReferenceError("Cannot access 'x' before initialization")),
      { reloading: () => false },
    ),
    { message: "Cannot access 'x' before initialization" },
  );
});
