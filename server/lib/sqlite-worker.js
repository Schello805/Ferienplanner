import { parentPort } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';

const connections = new Map();
parentPort.on('message', ({ requestId, databaseId, operation, filename, sql, params }) => {
  try {
    let result;
    if (operation === 'open') {
      // Preserve the existing application's explicit relationship cleanup semantics.
      connections.set(databaseId, new DatabaseSync(filename, { enableForeignKeyConstraints: false }));
    } else {
      const db = connections.get(databaseId);
      if (!db) throw new Error('Database is closed');
      if (operation === 'close') {
        db.close();
        connections.delete(databaseId);
      } else if (operation === 'exec') {
        db.exec(sql);
      } else if (operation !== 'barrier') {
        const statement = db.prepare(sql);
        const values = params.map((value) => value === undefined ? null : typeof value === 'boolean' ? Number(value) : value);
        if (operation === 'run') {
          const info = statement.run(...values);
          result = { lastID: Number(info.lastInsertRowid), changes: Number(info.changes) };
        } else if (operation === 'get') {
          const row = statement.get(...values);
          result = row && { ...row };
        } else if (operation === 'all') {
          result = statement.all(...values).map((row) => ({ ...row }));
        } else throw new Error(`Unsupported database operation: ${operation}`);
      }
    }
    parentPort.postMessage({ requestId, result });
  } catch (error) {
    parentPort.postMessage({ requestId, error: { message: error.message, code: error.code, errcode: error.errcode } });
  }
});
