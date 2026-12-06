import path from 'node:path';
import addressparser from 'nodemailer/lib/addressparser';
import { Database } from './sqlite.js';

const query = (db, method, sql, params = []) => new Promise((resolve, reject) => db[method](sql, params, (error, result) => error ? reject(error) : resolve(result)));
export function recipientCount(payload) {
  const addresses = new Set();
  const visit = (value) => {
    if (!value) return;
    if (Array.isArray(value)) return value.forEach(visit);
    if (value.group) return visit(value.group);
    if (typeof value === 'object') { if (value.address) addresses.add(value.address.toLowerCase()); return; }
    addressparser(String(value)).forEach(visit);
  };
  visit(payload.envelope ? payload.envelope.to : [payload.to, payload.cc, payload.bcc]);
  return addresses.size;
}

// Reservations are shared with the monitoring process and survive server restarts.
export async function reserveMailBudget(db, account, recipients, digest = false, now) {
  if (!Number.isInteger(recipients) || recipients < 1 || recipients > (digest ? 20 : 25)) throw new Error('Zu viele oder keine SMTP-Empfänger in einer Nachricht.');
  await query(db, 'run', 'CREATE TABLE IF NOT EXISTS smtp_budget (account TEXT NOT NULL, ts INTEGER NOT NULL, recipients INTEGER NOT NULL, digest INTEGER NOT NULL)');
  await query(db, 'run', 'BEGIN IMMEDIATE');
  try {
    now ??= Date.now();
    await query(db, 'run', 'DELETE FROM smtp_budget WHERE ts <= ?', [now - 601000]);
    const rows = await query(db, 'all', 'SELECT ts,recipients,digest FROM smtp_budget WHERE account = ? ORDER BY ts', [account]);
    let total = rows.reduce((sum, row) => sum + row.recipients, 0);
    let bulk = rows.filter((row) => row.digest).reduce((sum, row) => sum + row.recipients, 0);
    let wait = 0;
    for (const row of rows) {
      if (total + recipients <= 25 && (!digest || bulk + recipients <= 20)) break;
      total -= row.recipients;
      if (row.digest) bulk -= row.recipients;
      wait = row.ts + 601000 - now;
    }
    if (!wait) await query(db, 'run', 'INSERT INTO smtp_budget VALUES (?,?,?,?)', [account, now, recipients, digest ? 1 : 0]);
    await query(db, 'run', 'COMMIT');
    return wait;
  } catch (error) {
    await query(db, 'run', 'ROLLBACK').catch(() => {});
    throw error;
  }
}

export async function limitedSend(smtp, transport, payload, digest = false) {
  const account = `${String(smtp.host).toLowerCase()}|${String(smtp.user).toLowerCase()}`;
  const count = recipientCount(payload);
  const filename = process.env.DB_PATH || path.resolve(import.meta.dirname, '../data/database.sqlite');
  for (;;) {
    const db = new Database(filename);
    let wait;
    try { wait = await reserveMailBudget(db, account, count, digest); }
    finally { await new Promise((resolve, reject) => db.close((error) => error ? reject(error) : resolve())); }
    if (!wait) break;
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  // Failed attempts remain counted: the provider may already have counted recipients.
  return transport.sendMail(payload);
}
