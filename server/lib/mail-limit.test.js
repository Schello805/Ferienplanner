import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Database } from './sqlite.js';
import { limitedSend, recipientCount, reserveMailBudget } from './mail-limit.js';
const close = (db) => new Promise((resolve, reject) => db.close((error) => error ? reject(error) : resolve()));

test('recipient budget counts To, CC, BCC and groups, without duplicate addresses', () => {
  assert.equal(recipientCount({ to: '"Family, Example" <one@example.test>', cc: [{ address: 'two@example.test' }, 'ONE@example.test'], bcc: 'Friends: three@example.test, four@example.test;' }), 4);
  assert.equal(recipientCount({ to: 'ignored@example.test', envelope: { to: ['actual@example.test'] } }), 1);
});

test('digest reserves at most 20 recipients and leaves five shared slots for other mail', async () => {
  const db = new Database(':memory:');
  try {
    assert.equal(await reserveMailBudget(db, 'account', 20, true, 1000000), 0);
    assert.equal(await reserveMailBudget(db, 'account', 1, true, 1000000), 601000);
    assert.equal(await reserveMailBudget(db, 'account', 5, false, 1000000), 0);
    assert.equal(await reserveMailBudget(db, 'account', 1, false, 1000000), 601000);
    assert.equal(await reserveMailBudget(db, 'other-account', 1, true, 1000000), 0);
    assert.equal(await reserveMailBudget(db, 'account', 1, true, 1601000), 0);
    await assert.rejects(reserveMailBudget(db, 'account', 26, false, 1601000), /SMTP-Empfänger/);
  } finally { await close(db); }
});

test('parallel processes/connections cannot oversubscribe a rolling window and reopening retains counts', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mail-budget-'));
  const filename = path.join(dir, 'db.sqlite');
  const first = new Database(filename);
  const second = new Database(filename);
  try {
    const results = await Promise.all([reserveMailBudget(first, 'account', 15, false, 1000000), reserveMailBudget(second, 'account', 15, false, 1000000)]);
    assert.deepEqual(results.sort((a, b) => a - b), [0, 601000]);
    assert.equal(await reserveMailBudget(second, 'account', 10, false, 1100000), 0);
    assert.equal(await reserveMailBudget(second, 'account', 16, false, 1601000), 100000);
  } finally { await close(first); await close(second); }
  const reopened = new Database(filename);
  try { assert.equal(await reserveMailBudget(reopened, 'account', 16, false, 1601000), 100000); }
  finally { await close(reopened); rmSync(dir, { recursive: true, force: true }); }
});

test('SMTP failures still consume budget and are not retried blindly', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mail-failure-'));
  const previous = process.env.DB_PATH;
  process.env.DB_PATH = path.join(dir, 'db.sqlite');
  let attempts = 0;
  try {
    await assert.rejects(limitedSend({ host: 'smtp.test', user: 'user' }, { sendMail: async () => { attempts++; throw new Error('Rejected'); } }, { to: 'one@example.test', cc: 'two@example.test' }), /Rejected/);
    assert.equal(attempts, 1);
    const db = new Database(process.env.DB_PATH);
    try { assert.ok(await reserveMailBudget(db, 'smtp.test|user', 24, false) > 0); }
    finally { await close(db); }
  } finally {
    if (previous === undefined) delete process.env.DB_PATH; else process.env.DB_PATH = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});
