// v74 — an IndexedDB write must mean a committed write. These checks abort a
// real write transaction at request-success time (the exact point where the
// old wrapper falsely reported success), then verify the promise rejects and
// the database still holds its previous state. Failures are injected in-page
// against window.Store (the same object as DataProvider._impl.store) and every
// patch is restored in `finally`. Nothing leaves the browser.

const { test, expect } = require('@playwright/test');
const {
  attachDiagnostics, createProfile, stubExternal,
} = require('./helpers');

const STORE_NAME = 'accounts';
const SYNTHETIC_PROFILE = 'idb-commit-synthetic-profile';

// The dashboard only decrypts accounts belonging to the unlocked profile, so a
// deliberately foreign profileId keeps these synthetic rows inert. Store does
// no decryption; it only needs a keyPath id.
function syntheticRecord(id) {
  return { id, profileId: SYNTHETIC_PROFILE, iv: [7, 11, 13], ct: [17, 19, 23] };
}

test.beforeEach(async ({ page }) => {
  await stubExternal(page);
});

function watchRequests(page) {
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  return requests;
}

function expectNoExternalRequests(requests, page) {
  const origin = new URL(page.url()).origin;
  const external = requests.filter((url) => (
    !url.startsWith(origin) && !/^(about:|blob:|data:)/.test(url)
  ));
  expect(external, 'no off-origin requests').toEqual([]);
}

async function seed(page, ids) {
  await page.evaluate(async ({ storeName, rows }) => {
    await Store.open();
    for (const row of rows) await Store.put(storeName, row);
  }, { storeName: STORE_NAME, rows: ids.map(syntheticRecord) });
}

// Abort the next targeted write by patching the transaction's objectStore:
// the specific IDBObjectStore method attaches a `success` listener that calls
// tx.abort() before Store assigns its own req.onsuccess. The counter makes sure
// only the intended operation is aborted. Both the transaction wrapper and the
// patched methods are put back before control returns to the test.
async function runAbortedWrite(page, { method, storeName, key, record }) {
  return page.evaluate(async ({ method, storeName, key, record }) => {
    if (DataProvider._impl.store !== Store) throw new Error('Store identity mismatch');
    await Store.open();
    const db = Store.db;
    const originalTransaction = db.transaction;
    let targeted = 0;
    const patches = [];

    db.transaction = function (...txArgs) {
      const tx = originalTransaction.apply(this, txArgs);
      const isTargetTransaction = txArgs[0] === storeName && txArgs[1] === 'readwrite';
      if (!isTargetTransaction || targeted > 0) return tx;

      const originalObjectStore = tx.objectStore;
      tx.objectStore = function (name) {
        const objectStore = originalObjectStore.call(this, name);
        if (name !== storeName) return objectStore;
        const originalMethod = objectStore[method];
        patches.push({ tx, objectStore, originalMethod, originalObjectStore });
        objectStore[method] = function (...args) {
          const matches = method === 'put'
            ? !!record && !!args[0] && args[0].id === key
            : method === 'delete' ? args[0] === key : true;
          if (!matches) return originalMethod.apply(this, args);
          targeted += 1;
          const req = originalMethod.apply(this, args);
          // Registered here, before Store sets req.onsuccess: abort() runs
          // during success dispatch, so the transaction can never complete.
          req.addEventListener('success', () => {
            try { tx.abort(); } catch (e) { /* transaction already settled */ }
          }, { once: true });
          return req;
        };
        return objectStore;
      };
      return tx;
    };

    try {
      if (method === 'put') await Store.put(storeName, record);
      else if (method === 'delete') await Store.delete(storeName, key);
      else await Store.clear(storeName);
      return { rejected: false, name: '', message: '' };
    } catch (e) {
      return {
        rejected: true,
        name: (e && e.name) || '',
        message: (e && e.message) || String(e),
      };
    } finally {
      db.transaction = originalTransaction;
      for (const patch of patches) {
        patch.objectStore[method] = patch.originalMethod;
        patch.tx.objectStore = patch.originalObjectStore;
      }
    }
  }, { method, storeName, key, record });
}

function expectAbortError(outcome, label) {
  expect(outcome.rejected, label + ' must reject an aborted transaction').toBe(true);
  expect(`${outcome.name}: ${outcome.message}`).toMatch(/abort|transaction|commit/i);
}

async function readRow(page, id) {
  return page.evaluate(async ({ storeName, id }) => {
    await Store.open();
    return Store.get(storeName, id);
  }, { storeName: STORE_NAME, id });
}

test('aborted put rejects, writes nothing and can be retried normally', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const record = syntheticRecord('idb-commit-put-target');
  const outcome = await runAbortedWrite(page, {
    method: 'put', storeName: STORE_NAME, key: record.id, record,
  });
  expectAbortError(outcome, 'Store.put');

  // A fresh read transaction must not see the aborted write.
  expect(await readRow(page, record.id)).toBeNull();

  // The restored wrapper must still allow a normal committed write.
  const retried = await page.evaluate(async ({ storeName, record }) => {
    await Store.open();
    await Store.put(storeName, record);
    return Store.get(storeName, record.id);
  }, { storeName: STORE_NAME, record });
  expect(retried).toEqual(record);
  expect(errors).toEqual([]);
});

test('aborted delete rejects and keeps the record', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const record = syntheticRecord('idb-commit-delete-target');
  await seed(page, [record.id]);
  const outcome = await runAbortedWrite(page, {
    method: 'delete', storeName: STORE_NAME, key: record.id,
  });
  expectAbortError(outcome, 'Store.delete');

  expect(await readRow(page, record.id)).toEqual(record);
  expect(errors).toEqual([]);
});

test('aborted clear rejects and keeps every record', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const records = ['idb-commit-clear-1', 'idb-commit-clear-2'].map(syntheticRecord);
  await seed(page, records.map((row) => row.id));
  const outcome = await runAbortedWrite(page, {
    method: 'clear', storeName: STORE_NAME,
  });
  expectAbortError(outcome, 'Store.clear');

  const surviving = await page.evaluate(async ({ storeName, ids }) => {
    await Store.open();
    const all = await Store.getAll(storeName);
    return {
      rows: await Promise.all(ids.map((id) => Store.get(storeName, id))),
      ids: all.map((row) => row.id),
    };
  }, { storeName: STORE_NAME, ids: records.map((row) => row.id) });
  expect(surviving.rows).toEqual(records);
  expect(surviving.ids).toEqual(expect.arrayContaining(records.map((row) => row.id)));
  expect(errors).toEqual([]);
});

test('normal put, delete and clear commit and survive a reload', async ({ page }) => {
  const requests = watchRequests(page);
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const keep = syntheticRecord('idb-commit-normal-keep');
  const remove = syntheticRecord('idb-commit-normal-remove');
  const written = await page.evaluate(async ({ storeName, rows }) => {
    await Store.open();
    await Store.put(storeName, rows[0]);
    await Store.put(storeName, rows[1]);
    await Store.delete(storeName, rows[1].id);
    return {
      keep: await Store.get(storeName, rows[0].id),
      removed: await Store.get(storeName, rows[1].id),
    };
  }, { storeName: STORE_NAME, rows: [keep, remove] });
  expect(written.keep).toEqual(keep);
  expect(written.removed).toBeNull();

  // New document, new Store instance: the read transactions must still see
  // exactly what the earlier commits left behind.
  await page.reload();
  await expect(page.locator('#welcomeTitle')).toBeVisible();
  const afterReload = await page.evaluate(async ({ storeName, ids }) => {
    await Store.open();
    const all = await Store.getAll(storeName);
    return {
      rows: await Promise.all(ids.map((id) => Store.get(storeName, id))),
      ids: all.map((row) => row.id),
    };
  }, { storeName: STORE_NAME, ids: [keep.id, remove.id] });
  expect(afterReload.rows).toEqual([keep, null]);
  expect(afterReload.ids).toContain(keep.id);
  expect(afterReload.ids).not.toContain(remove.id);

  const cleared = await page.evaluate(async ({ storeName, id }) => {
    await Store.open();
    await Store.clear(storeName);
    const all = await Store.getAll(storeName);
    return { row: await Store.get(storeName, id), ids: all.map((item) => item.id) };
  }, { storeName: STORE_NAME, id: keep.id });
  expect(cleared.row).toBeNull();
  expect(cleared.ids).not.toContain(keep.id);

  await page.reload();
  await expect(page.locator('#welcomeTitle')).toBeVisible();
  const afterClearReload = await page.evaluate(async ({ storeName, id }) => {
    await Store.open();
    const all = await Store.getAll(storeName);
    return { row: await Store.get(storeName, id), ids: all.map((item) => item.id) };
  }, { storeName: STORE_NAME, id: keep.id });
  expect(afterClearReload.row).toBeNull();
  expect(afterClearReload.ids).not.toContain(keep.id);

  expectNoExternalRequests(requests, page);
  expect(errors).toEqual([]);
});
