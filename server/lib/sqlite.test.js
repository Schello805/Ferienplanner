import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Database } from './sqlite.js';

const run = (db, sql, params = []) => new Promise((resolve, reject) => db.run(sql, params, function(error) { error ? reject(error) : resolve(this); }));
const get = (db, sql, params = []) => new Promise((resolve, reject) => db.get(sql, params, (error, row) => error ? reject(error) : resolve(row)));
const close = (db) => new Promise((resolve, reject) => db.close((error) => error ? reject(error) : resolve()));

test('existing SQLite files remain readable and writable without conversion', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'sqlite-compat-'));
  const filename = path.join(directory, 'database.sqlite');
  const native = new DatabaseSync(filename);
  native.exec('PRAGMA journal_mode = WAL');
  native.exec("CREATE TABLE records (id INTEGER PRIMARY KEY, label TEXT, active INTEGER); INSERT INTO records VALUES (1, 'existing', 1)");
  native.close();
  const db = new Database(filename);
  try {
    assert.deepEqual(await get(db, 'SELECT * FROM records WHERE id = ?', [1]), { id: 1, label: 'existing', active: 1 });
    const inserted = await run(db, 'INSERT INTO records (label,active) VALUES (?,?)', ['new', false]);
    assert.equal(inserted.lastID, 2);
    assert.equal(inserted.changes, 1);
    assert.equal((await get(db, 'SELECT active FROM records WHERE id = 2')).active, 0);
    await assert.rejects(run(db, 'INSERT INTO missing VALUES (1)'), /no such table/);
    assert.equal((await get(db, 'SELECT count(*) AS n FROM records')).n, 2);
  } finally { await close(db); }
  const reopened = new DatabaseSync(filename);
  assert.equal(reopened.prepare('SELECT count(*) AS n FROM records').get().n, 2);
  reopened.close();
  assert.equal(readFileSync(filename).subarray(0, 15).toString(), 'SQLite format 3');
  rmSync(directory, { recursive: true, force: true });
});

test('prepared batch operations preserve order, callbacks and rollback errors', async () => {
  const db = new Database(':memory:');
  try {
    await run(db, 'CREATE TABLE entries (id INTEGER PRIMARY KEY, label TEXT UNIQUE)');
    await run(db, 'BEGIN');
    await new Promise((resolve, reject) => {
      db.serialize(() => {
        const statement = db.prepare('INSERT INTO entries (label) VALUES (?)');
        statement.run('one');
        statement.run('two');
        statement.finalize((error) => error ? reject(error) : resolve());
      });
    });
    await run(db, 'COMMIT');
    assert.equal((await get(db, 'SELECT count(*) AS n FROM entries')).n, 2);
    await run(db, 'BEGIN');
    await assert.rejects(new Promise((resolve, reject) => {
      const statement = db.prepare('INSERT INTO entries (label) VALUES (?)');
      statement.run('three');
      statement.run('one');
      statement.finalize((error) => error ? reject(error) : resolve());
    }), /UNIQUE/);
    await run(db, 'ROLLBACK');
    assert.equal((await get(db, 'SELECT count(*) AS n FROM entries')).n, 2);
  } finally { await close(db); }
});

test('busy transactions yield to other connections instead of blocking their commit', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'sqlite-concurrent-'));
  const filename = path.join(directory, 'db.sqlite');
  const first = new Database(filename);
  const second = new Database(filename);
  try {
    await run(first, 'CREATE TABLE entries (id INTEGER PRIMARY KEY)');
    await run(first, 'BEGIN IMMEDIATE');
    const competing = (async () => {
      await run(second, 'BEGIN IMMEDIATE');
      await run(second, 'INSERT INTO entries VALUES (2)');
      await run(second, 'COMMIT');
    })();
    await new Promise((resolve) => setTimeout(resolve, 30));
    await run(first, 'INSERT INTO entries VALUES (1)');
    await run(first, 'COMMIT');
    await competing;
    assert.equal((await get(first, 'SELECT count(*) AS n FROM entries')).n, 2);
  } finally {
    await close(first); await close(second);
    rmSync(directory, { recursive: true, force: true });
  }
});
