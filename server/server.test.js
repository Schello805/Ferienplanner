import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sqlite3 from './lib/sqlite.js';
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import axios from 'axios';
import { getDigestPeriods } from './lib/digest.js';
import { buildAllowedOrigins } from './lib/http.js';

async function testPasswordRecovery(t) {
  const saved = { ...process.env };
  Object.assign(process.env, { SMTP_HOST: 'smtp.example.test', SMTP_USER: 'test', SMTP_PASS: 'test', PUBLIC_BASE_URL: 'https://calendar.example.test' });
  const mails = [];
  t.mock.method(nodemailer, 'createTransport', () => ({ sendMail: async (mail) => {
    if (mail.subject === 'Mein Ferienplaner: Passwort zurücksetzen') mails.push(mail);
  } }));
  const post = (route, body, ip = '192.0.2.80') => request(`/api/auth/${route}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: JSON.stringify(body),
  });
  const oldPassword = 'original7890';
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(oldPassword, salt, 64).toString('hex');
  let userId;
  try {
    // Wait for application schema initialization before creating the fixture.
    await request('/api/auth/status');
    userId = await withDb(async (db) => (await db.run('INSERT INTO users (username,email,emailVerified,passwordHash,passwordSalt,isAdmin) VALUES (?,?,?,?,?,0)', ['recovery-user', 'recovery@example.test', 1, hash, salt])).lastID);
    const session = await post('login', { username: 'recovery-user', password: oldPassword });
    assert.equal(session.response.status, 200);
    const known = await post('forgot-password', { email: 'RECOVERY@example.test' });
    const unknown = await post('forgot-password', { email: 'unknown@example.test' });
    assert.deepEqual(known.data, unknown.data);
    for (let attempt = 0; mails.length === 0 && attempt < 100; attempt++) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(mails.length, 1);
    assert.equal(mails[0].to, 'recovery@example.test');
    assert.match(mails[0].html, /recovery-user/);
    const token = mails[0].html.match(/https:\/\/calendar\.example\.test\/passwort-zuruecksetzen#token=([A-Za-z0-9_-]{43})/)[1];
    const row = await withDb((db) => db.get('SELECT * FROM password_resets WHERE userId = ?', [userId]));
    assert.equal(row.tokenHash, crypto.createHash('sha256').update(token).digest('hex'));
    assert.ok(Date.parse(row.expiresAt) - Date.now() <= 30 * 60000);
    assert.equal(JSON.stringify(known.data).includes(token), false);
    assert.equal((await post('forgot-password', { email: 'recovery@example.test' })).response.status, 200);
    assert.equal(mails.length, 1, 'repeated requests are throttled per account');
    assert.equal((await post('verify-email', { token })).response.status, 404, 'reset tokens are not registration tokens');
    assert.equal((await post('reset-password', { token, newPassword: 'short' })).response.status, 400);
    const results = await Promise.all([post('reset-password', { token, newPassword: 'replacement7890' }), post('reset-password', { token, newPassword: 'replacement7890' })]);
    assert.deepEqual(results.map((result) => result.response.status).sort(), [200, 400]);
    assert.equal((await post('reset-password', { token, newPassword: 'another7890' })).response.status, 400);
    assert.equal((await withDb((db) => db.get('SELECT count(*) AS n FROM sessions WHERE userId = ?', [userId]))).n, 0);
    assert.equal((await post('login', { username: 'recovery-user', password: oldPassword })).response.status, 401);
    assert.equal((await post('login', { username: 'recovery-user', password: 'replacement7890' })).response.status, 200);

    const expiredToken = crypto.randomBytes(32).toString('base64url');
    await withDb((db) => db.run('INSERT INTO password_resets VALUES (?,?,?,?,?)', [crypto.createHash('sha256').update(expiredToken).digest('hex'), userId, 'recovery@example.test', new Date(0).toISOString(), new Date(1).toISOString()]));
    assert.equal((await post('reset-password', { token: expiredToken, newPassword: 'another7890' })).response.status, 400);
    await withDb((db) => db.run('UPDATE users SET emailVerified = 0 WHERE id = ?', [userId]));
    const unverified = await post('forgot-password', { email: 'recovery@example.test' });
    assert.deepEqual(unverified.data, unknown.data);
    assert.equal(mails.length, 1, 'unverified accounts must not receive reset links');
    await withDb((db) => db.run('UPDATE users SET emailVerified = 1 WHERE id = ?', [userId]));
    const login = await post('login', { username: 'recovery-user', password: 'replacement7890' });
    const changed = await request('/api/auth/change-password', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${login.data.token}` },
      body: JSON.stringify({ currentPassword: 'replacement7890', newPassword: 'different7890' }),
    });
    assert.equal(changed.response.status, 200);
    assert.equal(await withDb((db) => db.get('SELECT * FROM password_resets WHERE userId = ?', [userId])), undefined);
    await withDb((db) => db.run('UPDATE password_resets SET expiresAt = ?, email = ? WHERE userId = ?', [new Date(Date.now() + 60000).toISOString(), 'old-address@example.test', userId]));
    assert.equal((await post('reset-password', { token: expiredToken, newPassword: 'another7890' })).response.status, 400);
    for (let index = 0; index < 6; index++) {
      const result = await post('forgot-password', { email: 'unknown@example.test' }, '192.0.2.81');
      assert.equal(result.response.status, index === 5 ? 429 : 200);
    }
  } finally {
    if (userId) await withDb(async (db) => {
      await db.run('DELETE FROM password_resets WHERE userId = ?', [userId]);
      await db.run('DELETE FROM sessions WHERE userId = ?', [userId]);
      await db.run('DELETE FROM calendar_memberships WHERE userId = ?', [userId]);
      await db.run('DELETE FROM calendars WHERE ownerUserId = ?', [userId]);
      await db.run('DELETE FROM users WHERE id = ?', [userId]);
    });
    for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'PUBLIC_BASE_URL']) {
      if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
    }
  }
}

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ferienplaner-test-'));
process.env.NODE_ENV = 'test';
process.env.DB_PATH = path.join(tempDir, 'database.sqlite');
const legacyToken = 'existing-session-before-security-upgrade';
await new Promise((resolve, reject) => {
  const db = new sqlite3.Database(process.env.DB_PATH);
  db.serialize(() => {
    db.run('CREATE TABLE sessions (token TEXT PRIMARY KEY, userId INTEGER NOT NULL, createdAt TEXT, expiresAt TEXT)');
    db.run('INSERT INTO sessions VALUES (?, 1, ?, ?)', [legacyToken, new Date().toISOString(), new Date(Date.now() + 86400000).toISOString()]);
  });
  db.close((error) => error ? reject(error) : resolve());
});

const { app, startServer, stopRuntimeMetrics, selectSchoolHolidaysForCalendarYear, sendDigestForCalendar } = await import('./server.js');
const { buildIssues, cleanupOperationalData } = await import('./maintenance.js');
const server = await new Promise((resolve) => {
  const instance = startServer(0);
  instance.on('listening', () => resolve(instance));
});
const address = server.address();
const baseUrl = `http://127.0.0.1:${address.port}`;

const request = async (pathname, options = {}) => {
  const response = await fetch(`${baseUrl}${pathname}`, options);
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : await response.text();
  return { response, data };
};

const withDb = async (callback) => {
  const db = new sqlite3.Database(process.env.DB_PATH);
  try {
    return await callback({
      raw: db,
      run(sql, params = []) {
        return new Promise((resolve, reject) => {
          db.run(sql, params, function onRun(error) {
            if (error) reject(error);
            else resolve(this);
          });
        });
      },
      get(sql, params = []) {
        return new Promise((resolve, reject) => {
          db.get(sql, params, (error, row) => {
            if (error) reject(error);
            else resolve(row);
          });
        });
      },
      all(sql, params = []) {
        return new Promise((resolve, reject) => {
          db.all(sql, params, (error, rows) => {
            if (error) reject(error);
            else resolve(rows);
          });
        });
      },
    });
  } finally {
    await new Promise((resolve, reject) => db.close((error) => (error ? reject(error) : resolve())));
  }
};

test.after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
  await stopRuntimeMetrics();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('school holidays that started in the previous year remain visible in January', () => {
  const holidays = selectSchoolHolidaysForCalendarYear(2027, [
    [
      { start: '2026-10-12T00:00Z', end: '2026-10-24T23:59Z', name: 'Herbstferien' },
      { start: '2026-12-23T00:00Z', end: '2027-01-09T23:59Z', name: 'Weihnachtsferien' },
    ],
    [
      { start: '2027-02-01T00:00Z', end: '2027-02-02T23:59Z', name: 'Winterferien' },
    ],
  ]);

  assert.deepEqual(holidays, [
    { start: '2026-12-23', end: '2027-01-09', name: 'Weihnachtsferien' },
    { start: '2027-02-01', end: '2027-02-02', name: 'Winterferien' },
  ]);
});

test('auth bootstrap creates first admin and protects API', async () => {
  const unauthorized = await request('/api/vacations');
  assert.equal(unauthorized.response.status, 401);
  assert.equal(unauthorized.data.setupRequired, true);
  assert.equal(unauthorized.response.headers.get('x-frame-options'), 'DENY');

  const bootstrap = await request('/api/auth/bootstrap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'secret12345' }),
  });

  assert.equal(bootstrap.response.status, 200);
  assert.equal(bootstrap.data.user.username, 'admin');
  assert.equal(bootstrap.data.user.isAdmin, true);
  assert.ok(bootstrap.data.token);
});

test('existing bearer sessions migrate to hashes and remain usable', async () => {
  const { data } = await request('/api/auth/status', { headers: { Cookie: `ferienplanerAuthToken=${legacyToken}` } });
  assert.equal(data.authenticated, true);
  const rows = await withDb((db) => db.all('SELECT token FROM sessions'));
  assert.ok(rows.every((row) => row.token.startsWith('sha256:')));
  assert.ok(rows.some((row) => row.token === `sha256:${crypto.createHash('sha256').update(legacyToken).digest('hex')}`));
});

test('status reads do not set or delete cookies that could overwrite a concurrent login', async () => {
  const anonymous = await request('/api/auth/status');
  assert.equal(anonymous.data.authenticated, false);
  assert.equal(anonymous.response.headers.get('set-cookie'), null);
  assert.equal(anonymous.response.headers.get('cache-control'), 'no-store');
  const signedIn = await request('/api/auth/status', { headers: { Cookie: `ferienplanerAuthToken=${legacyToken}` } });
  assert.equal(signedIn.data.authenticated, true);
  assert.equal(signedIn.response.headers.get('set-cookie'), null);
});

test('logout invalidates a hashed session and rejects the database hash as bearer token', async () => {
  const login = await request('/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'secret12345' }),
  });
  const token = login.data.token;
  assert.ok(token);
  const databaseHash = `sha256:${crypto.createHash('sha256').update(token).digest('hex')}`;
  const forged = await request('/api/auth/status', { headers: { Authorization: `Bearer ${databaseHash}` } });
  assert.equal(forged.data.authenticated, false);
  const logout = await request('/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  assert.equal(logout.response.status, 200);
  const status = await request('/api/auth/status', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(status.data.authenticated, false);
});

test('rejects oversized authentication input before password processing', async () => {
  const result = await request('/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'a'.repeat(1025) }),
  });
  assert.equal(result.response.status, 400);
});

test('untrusted forwarded addresses cannot bypass login throttling', async () => {
  const previousTrust = app.get('trust proxy');
  app.set('trust proxy', false);
  try {
    for (let index = 0; index < 11; index += 1) {
      const result = await request('/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `192.0.2.${index}` },
        body: JSON.stringify({ username: 'spoof-test', password: 'wrong-password-1' }),
      });
      assert.equal(result.response.status, index < 10 ? 401 : 429);
    }
  } finally {
    app.set('trust proxy', previousTrust);
  }
});

test('each user sees only their own default calendar data', async () => {
  const loginAdmin = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'secret12345' }),
  });
  const adminToken = loginAdmin.data.token;
  assert.ok(adminToken);

  const createUser = await request('/api/users', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ username: 'user2', password: 'secret45678', isAdmin: false }),
  });
  assert.equal(createUser.response.status, 200);

  const adminCreateVacation = await request('/api/vacations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ date: '2026-08-03', userId: 'p1' }),
  });
  assert.equal(adminCreateVacation.response.status, 200);

  const loginUser2 = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'user2', password: 'secret45678' }),
  });
  const user2Token = loginUser2.data.token;
  assert.ok(user2Token);

  const user2Vacations = await request('/api/vacations', {
    headers: { Authorization: `Bearer ${user2Token}` },
  });
  assert.equal(user2Vacations.response.status, 200);
  assert.deepEqual(user2Vacations.data, []);

  const adminVacations = await request('/api/vacations', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(adminVacations.response.status, 200);
  assert.deepEqual(adminVacations.data, [{ date: '2026-08-03', userId: 'p1' }]);
});

test('normal users cannot access any admin settings or admin API', async () => {
  const login = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'user2', password: 'secret45678' }),
  });
  const token = login.data.token;
  assert.ok(token);
  assert.equal(login.data.user.isAdmin, false);

  const protectedRequests = [
    { pathname: '/api/users' },
    { pathname: '/api/users', method: 'POST', body: { username: 'blocked-admin-user', password: 'secret45678' } },
    { pathname: '/api/admin/stats' },
    { pathname: '/api/admin/logs' },
    { pathname: '/api/admin/settings' },
    { pathname: '/api/admin/settings', method: 'POST', body: { newCalendarAdminEmailsEnabled: true } },
    { pathname: '/api/admin/digest/run', method: 'POST', body: {} },
    { pathname: '/api/admin/digest/status' },
    { pathname: '/api/admin/monitor/status' },
    { pathname: '/api/admin/diagnostics' },
    { pathname: '/api/admin/browse?resource=users' },
    { pathname: '/api/admin/smtp' },
    { pathname: '/api/admin/smtp', method: 'POST', body: {} },
    { pathname: '/api/admin/smtp/test', method: 'POST', body: {} },
  ];

  for (const entry of protectedRequests) {
    const result = await request(entry.pathname, {
      method: entry.method || 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(entry.body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(entry.body ? { body: JSON.stringify(entry.body) } : {}),
    });
    assert.equal(result.response.status, 403, `${entry.method || 'GET'} ${entry.pathname} must reject normal users`);
    assert.equal(result.data.error, 'Admin privileges required');
  }
});

test('calendar and child public holiday settings persist with safe defaults', async () => {
  const login = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'secret12345' }),
  });
  const token = login.data.token;
  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  const defaultSettings = await request('/api/calendar/settings', {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(defaultSettings.response.status, 200);
  assert.equal(defaultSettings.data.p1UsesPublicHolidays, true);
  assert.equal(defaultSettings.data.p2UsesPublicHolidays, true);

  const savedSettings = await request('/api/calendar/settings', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      stateCode: 'BY',
      p1UsesPublicHolidays: false,
      p2UsesPublicHolidays: true,
    }),
  });
  assert.equal(savedSettings.response.status, 200);
  assert.equal(savedSettings.data.p1UsesPublicHolidays, false);
  assert.equal(savedSettings.data.p2UsesPublicHolidays, true);

  const createdChild = await request('/api/children', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      name: 'Feiertags-Testkind',
      type: 'school',
      usesSchoolHolidays: true,
      usesPublicHolidays: false,
    }),
  });
  assert.equal(createdChild.response.status, 200);

  const children = await request('/api/children', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const child = children.data.find((entry) => entry.name === 'Feiertags-Testkind');
  assert.ok(child);
  assert.equal(child.usesSchoolHolidays, true);
  assert.equal(child.usesPublicHolidays, false);
});

test('rate limiting blocks repeated failed logins', async () => {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const failed = await request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ghost-user', password: 'wrong-password-1' }),
    });
    assert.equal(failed.response.status, 401);
  }

  const limited = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'ghost-user', password: 'wrong-password-1' }),
  });

  assert.equal(limited.response.status, 429);
  assert.ok(Number(limited.response.headers.get('retry-after')) > 0);
});

test('password change invalidates other sessions of the same user', async () => {
  const firstLogin = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'secret12345' }),
  });
  const secondLogin = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'secret12345' }),
  });

  const firstToken = firstLogin.data.token;
  const secondToken = secondLogin.data.token;
  assert.ok(firstToken);
  assert.ok(secondToken);

  const changed = await request('/api/auth/change-password', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${firstToken}`,
    },
    body: JSON.stringify({
      currentPassword: 'secret12345',
      newPassword: 'updated12345',
    }),
  });
  assert.equal(changed.response.status, 200);

  const staleSession = await request('/api/vacations', {
    headers: { Authorization: `Bearer ${secondToken}` },
  });
  assert.equal(staleSession.response.status, 401);

  const currentSession = await request('/api/vacations', {
    headers: { Authorization: `Bearer ${firstToken}` },
  });
  assert.equal(currentSession.response.status, 200);
});

test('auth status accepts token and calendar slug from cookies', async () => {
  const login = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'updated12345' }),
  });

  const token = login.data.token;
  assert.ok(token);

  const saveSlug = await request('/api/calendar/slug', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ slug: 'schellenberger' }),
  });
  assert.equal(saveSlug.response.status, 200);

  const response = await request('/api/auth/status', {
    headers: {
      Cookie: `ferienplanerAuthToken=${encodeURIComponent(token)}; ferienplanerTargetSlug=schellenberger`,
    },
  });

  assert.equal(response.response.status, 200);
  assert.equal(response.data.authenticated, true);
  assert.equal(response.data.calendar?.slug, 'schellenberger');
});

test('login sets httpOnly auth cookie and readable calendar slug cookie', async () => {
  const login = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'updated12345' }),
  });

  assert.equal(login.response.status, 200);
  const setCookieHeader = login.response.headers.get('set-cookie') || '';
  assert.match(setCookieHeader, /ferienplanerAuthToken=/);
  assert.match(setCookieHeader, /HttpOnly/i);
  assert.match(setCookieHeader, /ferienplanerTargetSlug=/);
});

test('admin can enable new calendar email notifications and calendar creation logs the trigger', async () => {
  const loginAdmin = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'updated12345' }),
  });
  const adminToken = loginAdmin.data.token;
  assert.ok(adminToken);

  const saveSettings = await request('/api/admin/settings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ newCalendarAdminEmailsEnabled: true }),
  });

  assert.equal(saveSettings.response.status, 200);
  assert.equal(saveSettings.data.settings.newCalendarAdminEmailsEnabled, true);

  const createUser = await request('/api/users', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ username: 'notify-user', password: 'notify12345', isAdmin: false }),
  });
  assert.equal(createUser.response.status, 200);

  const logsResponse = await request('/api/admin/logs?limit=50', {
    headers: {
      Authorization: `Bearer ${adminToken}`,
    },
  });
  assert.equal(logsResponse.response.status, 200);
  const events = (logsResponse.data.entries || []).map((entry) => entry.event);
  assert.ok(events.includes('admin.settings_update'));
  assert.ok(events.includes('admin.create_user'));
});

test('invitation list includes recipient email for emailed invites', async () => {
  await withDb(async (db) => {
    await db.run('UPDATE users SET email = ? WHERE username = ?', ['admin@example.com', 'admin']);
  });

  const loginAdmin = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'updated12345' }),
  });
  const adminToken = loginAdmin.data.token;
  assert.ok(adminToken);

  const sendInvite = await request('/api/invitations/send-email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ email: 'elternteil@example.com', role: 'editor', expiresMode: 'days', expiresInDays: 5 }),
  });

  assert.equal(sendInvite.response.status, 200);
  assert.equal(sendInvite.data.success, true);

  const invitations = await request('/api/invitations', {
    headers: {
      Authorization: `Bearer ${adminToken}`,
    },
  });

  assert.equal(invitations.response.status, 200);
  assert.ok(Array.isArray(invitations.data.invitations));
  assert.equal(invitations.data.invitations[0]?.recipientEmail, 'elternteil@example.com');

  const logsResponse = await request('/api/admin/logs?limit=20', {
    headers: {
      Authorization: `Bearer ${adminToken}`,
    },
  });

  assert.equal(logsResponse.response.status, 200);
  const inviteLog = (logsResponse.data.entries || []).find((entry) => entry.event === 'calendar.invite_email_sent');
  assert.ok(inviteLog);
  assert.equal(inviteLog.meta?.to, 'elternteil@example.com');
  assert.equal(inviteLog.meta?.cc, 'admin@example.com');
});

test('re-registering an unverified account refreshes the verification flow and password', async () => {
  const firstAttempt = await request('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'pending-user', email: 'pending@example.com', password: 'secret12345' }),
  });
  assert.equal(firstAttempt.response.status, 200);
  assert.equal(firstAttempt.data.verificationResent, false);

  const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
  await withDb(async (db) => {
    await db.run('UPDATE users SET createdAt = ?, updatedAt = ? WHERE username = ?', [threeDaysAgo, threeDaysAgo, 'pending-user']);
  });

  const secondAttempt = await request('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'pending-user', email: 'pending@example.com', password: 'updated12345' }),
  });
  assert.equal(secondAttempt.response.status, 200);
  assert.equal(secondAttempt.data.verificationResent, true);

  await withDb(async (db) => {
    await db.run('UPDATE users SET emailVerified = 1 WHERE username = ?', ['pending-user']);
  });

  const oldPasswordLogin = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'pending-user', password: 'secret12345' }),
  });
  assert.equal(oldPasswordLogin.response.status, 401);

  const newPasswordLogin = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'pending-user', password: 'updated12345' }),
  });
  assert.equal(newPasswordLogin.response.status, 200);
});

test('stale unverified accounts older than seven days are replaced cleanly on re-registration', async () => {
  const firstAttempt = await request('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'stale-user', email: 'stale@example.com', password: 'secret12345' }),
  });
  assert.equal(firstAttempt.response.status, 200);

  const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
  await withDb(async (db) => {
    await db.run('UPDATE users SET createdAt = ?, updatedAt = ? WHERE username = ?', [eightDaysAgo, eightDaysAgo, 'stale-user']);
    await db.run('UPDATE email_verifications SET createdAt = ?, expiresAt = ? WHERE userId = (SELECT id FROM users WHERE username = ?)', [
      eightDaysAgo,
      eightDaysAgo,
      'stale-user',
    ]);
  });

  const secondAttempt = await request('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'stale-user', email: 'stale@example.com', password: 'fresh12345' }),
  });
  assert.equal(secondAttempt.response.status, 200);
  assert.equal(secondAttempt.data.verificationResent, false);

  await withDb(async (db) => {
    const userCount = await db.get('SELECT COUNT(*) AS count FROM users WHERE username = ? OR lower(email) = lower(?)', ['stale-user', 'stale@example.com']);
    const verificationCount = await db.get(
      `SELECT COUNT(*) AS count
       FROM email_verifications
       WHERE userId IN (SELECT id FROM users WHERE username = ? OR lower(email) = lower(?))`,
      ['stale-user', 'stale@example.com']
    );
    assert.equal(Number(userCount?.count || 0), 1);
    assert.equal(Number(verificationCount?.count || 0), 1);
  });
});

test('verification link works directly via GET endpoint and redirects with success status', async () => {
  const now = new Date().toISOString();
  const token = 'direct-link-token-123';
  const tokenHash = (await import('node:crypto')).createHash('sha256').update(token).digest('hex');

  await withDb(async (db) => {
    const passwordHash = 'hash-placeholder';
    const passwordSalt = 'salt-placeholder';
    const insertUser = await db.run(
      `INSERT INTO users (username, email, emailVerified, passwordHash, passwordSalt, isAdmin, createdAt, updatedAt)
       VALUES (?, ?, 0, ?, ?, 0, ?, ?)`,
      ['direct-verify-user', 'direct@example.com', passwordHash, passwordSalt, now, now]
    );

    await db.run(
      `INSERT INTO email_verifications (tokenHash, userId, type, newEmail, createdAt, expiresAt)
       VALUES (?, ?, 'register', NULL, ?, ?)`,
      [tokenHash, insertUser.lastID, now, new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()]
    );
  });

  const response = await fetch(`${baseUrl}/api/auth/verify-email?token=${encodeURIComponent(token)}`, {
    redirect: 'manual',
  });

  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/email-verified?status=success');

  await withDb(async (db) => {
    const user = await db.get('SELECT emailVerified FROM users WHERE username = ?', ['direct-verify-user']);
    const verifications = await db.get('SELECT COUNT(*) AS count FROM email_verifications WHERE userId = (SELECT id FROM users WHERE username = ?)', ['direct-verify-user']);
    assert.equal(Number(user?.emailVerified || 0), 1);
    assert.equal(Number(verifications?.count || 0), 0);
  });
});

test('digest endpoint accepts static timer token', async () => {
  const previousToken = process.env.DIGEST_ADMIN_TOKEN;
  process.env.DIGEST_ADMIN_TOKEN = 'digest-test-token';

  try {
    const response = await request('/api/admin/digest/run', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer digest-test-token',
      },
    });

    assert.equal(response.response.status, 200);
    assert.equal(response.data.success, true);
  } finally {
    if (previousToken === undefined) {
      delete process.env.DIGEST_ADMIN_TOKEN;
    } else {
      process.env.DIGEST_ADMIN_TOKEN = previousToken;
    }
  }
});

test('compact digest separates years, filters past gaps, and applies preferences to the combined outlook', async (t) => {
  const saved = { ...process.env };
  Object.assign(process.env, { SMTP_HOST: 'fake.test', SMTP_USER: 'fake', SMTP_PASS: 'fake', PUBLIC_BASE_URL: 'https://calendar.test' });
  const mails = [];
  t.mock.method(nodemailer, 'createTransport', () => ({ sendMail: async (mail) => { mails.push(mail); } }));
  t.mock.method(axios, 'get', async () => ({ data: [] }));
  const users = [];
  let calendarId;
  try {
    await withDb(async (db) => {
      for (const name of ['digest-owner', 'digest-threshold', 'digest-disabled']) {
        users.push((await db.run('INSERT INTO users (username,email,emailVerified,passwordHash,passwordSalt,isAdmin) VALUES (?,?,1,?,?,0)', [name, `${name}@example.test`, 'unused', 'unused'])).lastID);
      }
      calendarId = (await db.run('INSERT INTO calendars (name,slug,ownerUserId,stateCode) VALUES (?,?,?,?)', ['Family <Test>', 'digest-family', users[0], 'HB'])).lastID;
      for (const user of users) await db.run('INSERT INTO calendar_memberships (calendarId,userId,role) VALUES (?,?,?)', [calendarId, user, 'editor']);
      await db.run("INSERT INTO notification_settings (userId,digestMode,digestThresholdDays) VALUES (?,'threshold',2)", [users[1]]);
      await db.run('INSERT INTO notification_settings (userId,digestEnabled) VALUES (?,0)', [users[2]]);
      const childId = (await db.run('INSERT INTO children (calendarId,name,usesSchoolHolidays) VALUES (?,?,0)', [calendarId, 'Test child'])).lastID;
      for (const [start, end] of [['2026-01-05', '2026-01-05'], ['2026-02-02', '2026-02-02'], ['2026-12-14', '2026-12-16'], ['2027-01-04', '2027-01-05'], ['2027-07-05', '2027-07-05']]) {
        await db.run('INSERT INTO child_free_days (calendarId,childId,startDate,endDate) VALUES (?,?,?,?)', [calendarId, childId, start, end]);
      }
      await db.run('INSERT INTO vacation_entries (calendarId,date,userId) VALUES (?,?,?)', [calendarId, '2026-12-14', 'p1']);
      await db.run('INSERT INTO vacation_entries (calendarId,date,userId) VALUES (?,?,?)', [calendarId, '2026-02-02', 'p2']);
      await db.run('INSERT INTO vacation_entries (calendarId,date,userId) VALUES (?,?,?)', [calendarId, '2027-01-04', 'both']);
      const { periods, today } = getDigestPeriods(new Date('2026-12-05T12:00:00Z'));
      const result = await sendDigestForCalendar({ db: db.raw, calendarId, periods, today });
      assert.equal(result.unattendedCount, 3);
      assert.deepEqual(result.periods.map((period) => [period.year, period.attendedCount, period.unattendedCount]), [[2026, 2, 2], [2027, 1, 1]]);
      assert.deepEqual(mails.map((mail) => mail.to).sort(), ['digest-owner@example.test', 'digest-threshold@example.test']);
      const mail = mails[0];
      assert.match(mail.subject, /2026 \/ 2027/);
      assert.match(mail.html, /Family &lt;Test&gt;/);
      assert.match(mail.html, /15.–16.12.2026/);
      assert.match(mail.html, /05.01.2027/);
      assert.doesNotMatch(mail.html, /05.01.2026|05.07.2027|Falls der Button nicht funktioniert/);
      assert.match(mail.html, /https:\/\/calendar.test\/k\/digest-family\?year=2027/);
      assert.match(mail.html, /https:\/\/calendar.test\/k\/digest-family\?tab=notifications/);
      assert.match(mail.text, /2 betreut · 2 noch offen/);
      assert.match(mail.text, /1 betreut · 1 noch offen/);
      assert.match(mail.text, /Gesamtjahr 2027/);
      assert.match(mail.text, /1 betreut · 2 noch offen/);
      await db.run('UPDATE notification_settings SET digestThresholdDays = 3 WHERE userId = ?', [users[1]]);
      mails.length = 0;
      await sendDigestForCalendar({ db: db.raw, calendarId, periods, today });
      assert.deepEqual(mails.map((mail) => mail.to), ['digest-owner@example.test']);
    });
  } finally {
    await withDb(async (db) => {
      if (calendarId) {
        for (const table of ['child_free_days', 'children', 'vacation_entries', 'calendar_memberships']) await db.run(`DELETE FROM ${table} WHERE calendarId = ?`, [calendarId]);
        await db.run('DELETE FROM calendars WHERE id = ?', [calendarId]);
      }
      for (const user of users) {
        await db.run('DELETE FROM notification_settings WHERE userId = ?', [user]);
        await db.run('DELETE FROM users WHERE id = ?', [user]);
      }
    });
    for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'PUBLIC_BASE_URL']) {
      if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
    }
  }
});

test('anonymous feedback endpoint responds gracefully when SMTP is not configured', async () => {
  const response = await request('/api/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: 'feedback',
      contact: 'michael@example.com',
      message: 'Das ist ein kurzer Test für den Feedback-Dialog.',
      pageUrl: 'http://localhost:3000/app',
      userAgent: 'TestAgent/1.0',
      website: '',
    }),
  });

  assert.equal(response.response.status, 503);
  assert.equal(response.data.error, 'Feedback ist aktuell nicht verfügbar.');
});

test('operational monitoring detects health, disk, error rate and failed digest issues', () => {
  const issues = buildIssues({
    health: { ok: false, error: 'connection refused' },
    disk: { usedPercent: 95, freeBytes: 500_000_000 },
    metrics: { requestCount: 100, serverErrorCount: 8 },
    digest: { success: 0, error: 'SMTP timeout' },
    calendarCount: 1,
    installationAgeDays: 90,
  });

  assert.deepEqual(issues.map((issue) => issue.key), ['health', 'disk', 'error-rate', 'digest-failed']);
});

test('maintenance cleanup removes expired and old technical records', async () => {
  const oldIso = '2020-01-01T00:00:00.000Z';
  await request('/api/auth/status');
  await withDb(async (db) => {
    await db.run('INSERT OR REPLACE INTO runtime_metrics (bucket, requestCount, clientErrorCount, serverErrorCount) VALUES (?, 10, 1, 1)', [oldIso]);
    await db.run('INSERT INTO digest_runs (startedAt, finishedAt, success) VALUES (?, ?, 1)', [oldIso, oldIso]);
    await db.run('INSERT INTO admin_logs (ts, event, detail) VALUES (?, ?, ?)', [oldIso, 'test.old', 'old record']);

    const cleanup = await cleanupOperationalData(db.raw, new Date('2026-08-24T12:00:00.000Z').getTime());
    assert.equal(cleanup.oldMetrics >= 1, true);
    assert.equal(cleanup.oldDigestRuns >= 1, true);
    assert.equal(cleanup.oldAdminLogs >= 1, true);

    assert.equal((await db.get('SELECT COUNT(*) AS count FROM runtime_metrics WHERE bucket = ?', [oldIso])).count, 0);
    assert.equal((await db.get('SELECT COUNT(*) AS count FROM digest_runs WHERE startedAt = ?', [oldIso])).count, 0);
    assert.equal((await db.get('SELECT COUNT(*) AS count FROM admin_logs WHERE ts = ?', [oldIso])).count, 0);
  });
});

test('anonymous feedback has a server-side request budget', async () => {
  for (let index = 0; index < 6; index += 1) {
    const result = await request('/api/feedback', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Rate limit test message' }),
    });
    if (index === 5) {
      assert.equal(result.response.status, 429);
      assert.ok(Number(result.response.headers.get('retry-after')) > 0);
    }
  }
});

test('password recovery emails a hashed, expiring, single-use token and revokes sessions', testPasswordRecovery);

test('manual digest requires SMTP, prevents duplicate runs and reports delivery failures', async (t) => {
  const login = await request('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'updated12345' }) });
  assert.equal(login.response.status, 200);
  const headers = { Authorization: `Bearer ${login.data.token}` };
  const previous = await withDb((db) => db.get('SELECT id,success FROM digest_runs ORDER BY id DESC LIMIT 1'));
  const missingSmtp = await request('/api/admin/digest/run', { method: 'POST', headers });
  assert.equal(missingSmtp.response.status, 503);
  assert.deepEqual(await withDb((db) => db.get('SELECT id,success FROM digest_runs ORDER BY id DESC LIMIT 1')), previous);
  const saved = { ...process.env };
  Object.assign(process.env, { SMTP_HOST: 'fake.test', SMTP_USER: 'fake', SMTP_PASS: 'fake', PUBLIC_BASE_URL: 'https://calendar.test' });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let entered = false;
  let deliveries = 0;
  let fail = false;
  let backgroundGate = null;
  t.mock.method(nodemailer, 'createTransport', () => ({ sendMail: async () => {
    entered = true;
    await gate;
    if (backgroundGate) await backgroundGate;
    if (fail) throw new Error('Simulated SMTP failure');
    deliveries++;
  } }));
  let pendingRun;
  try {
    pendingRun = request('/api/admin/digest/run', { method: 'POST', headers });
    for (let attempt = 0; !entered && attempt < 200; attempt++) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(entered, 'manual run reaches SMTP');
    assert.equal((await request('/api/admin/digest/run', { method: 'POST', headers })).response.status, 409);
    release();
    const sent = await pendingRun;
    assert.equal(sent.response.status, 200);
    assert.equal(sent.data.sentCount, deliveries);
    assert.ok(deliveries > 0);
    const status = await request('/api/admin/digest/status', { headers });
    assert.equal(status.data.status.meta.trigger, 'manual');
    assert.equal(status.data.status.meta.sentCount, deliveries);
    const duplicate = await request('/api/admin/digest/run', { method: 'POST', headers });
    assert.equal(duplicate.response.status, 429);
    assert.ok(duplicate.response.headers.get('retry-after'));
    assert.equal(deliveries, sent.data.sentCount);
    await withDb((db) => db.run("UPDATE digest_runs SET finishedAt = '2000-01-01T00:00:00.000Z'"));
    fail = true;
    assert.equal((await request('/api/admin/digest/run', { method: 'POST', headers })).response.status, 500);
    assert.equal((await request('/api/admin/digest/status', { headers })).data.status.success, false);
    fail = false;
    assert.equal((await request('/api/admin/digest/run', { method: 'POST', headers })).response.status, 200, 'failed runs release the sending lock');
    await withDb((db) => db.run("UPDATE digest_runs SET finishedAt = '2000-01-01T00:00:00.000Z'"));
    let resume;
    backgroundGate = new Promise((resolve) => { resume = resolve; });
    try {
      const background = await request('/api/admin/digest/run', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ background: true }) });
      assert.equal(background.response.status, 202);
      assert.equal(background.data.running, true);
      assert.equal((await request('/api/admin/digest/status', { headers })).data.status.running, true);
      assert.equal((await request('/api/admin/digest/run', { method: 'POST', headers })).response.status, 409);
    } finally { resume(); }
    for (let attempt = 0; attempt < 200; attempt++) {
      const status = (await request('/api/admin/digest/status', { headers })).data.status;
      if (status.finishedAt) { assert.equal(status.success, true); break; }
      if (attempt === 199) assert.fail('background digest did not finish');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  } finally {
    release();
    if (pendingRun) await pendingRun;
    for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'PUBLIC_BASE_URL']) {
      if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
    }
  }
});

test('buildAllowedOrigins excludes localhost origins in production', () => {
  const prodOrigins = buildAllowedOrigins({
    port: 3000,
    publicBaseUrl: 'https://mein-ferienplaner.de',
    nodeEnv: 'production',
  });
  assert.equal(prodOrigins.has('https://mein-ferienplaner.de'), true);
  assert.equal(prodOrigins.has('https://www.mein-ferienplaner.de'), true);
  assert.equal(prodOrigins.has('http://localhost:3000'), false);
  assert.equal(prodOrigins.has('http://localhost:5173'), false);

  const devOrigins = buildAllowedOrigins({
    port: 3000,
    publicBaseUrl: 'https://mein-ferienplaner.de',
    nodeEnv: 'development',
  });
  assert.equal(devOrigins.has('http://localhost:5173'), true);
});

test('vacations and holidays endpoints enforce input bounds and valid userId values', async () => {
  const login = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'updated12345' }),
  });
  assert.equal(login.response.status, 200);
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${login.data.token}`,
  };

  const tooLargeRange = await request('/api/vacations/range', {
    method: 'POST',
    headers,
    body: JSON.stringify({ startDate: '2020-01-01', endDate: '2030-01-01', userId: 'p1' }),
  });
  assert.equal(tooLargeRange.response.status, 400);

  const invertedRange = await request('/api/vacations/range', {
    method: 'POST',
    headers,
    body: JSON.stringify({ startDate: '2026-08-10', endDate: '2026-08-01', userId: 'p1' }),
  });
  assert.equal(invertedRange.response.status, 400);

  const invalidRangeUser = await request('/api/vacations/range', {
    method: 'POST',
    headers,
    body: JSON.stringify({ startDate: '2026-08-01', endDate: '2026-08-03', userId: 'attacker' }),
  });
  assert.equal(invalidRangeUser.response.status, 400);

  const validRange = await request('/api/vacations/range', {
    method: 'POST',
    headers,
    body: JSON.stringify({ startDate: '2026-08-01', endDate: '2026-08-03', userId: 'both' }),
  });
  assert.equal(validRange.response.status, 200);

  const invalidSingleUser = await request('/api/vacations', {
    method: 'POST',
    headers,
    body: JSON.stringify({ date: '2026-08-04', userId: 'invalid' }),
  });
  assert.equal(invalidSingleUser.response.status, 400);

  const invalidSingleDate = await request('/api/vacations', {
    method: 'POST',
    headers,
    body: JSON.stringify({ date: 'not-a-date', userId: 'p1' }),
  });
  assert.equal(invalidSingleDate.response.status, 400);

  const invalidHolidayYear = await request('/api/holidays?year=9999&state=BY', {
    headers: { Authorization: `Bearer ${login.data.token}` },
  });
  assert.equal(invalidHolidayYear.response.status, 400);
});

test('delete-account removes related user records and clears session cookies', async () => {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync('deleteMe1234', salt, 64).toString('hex');
  const tempUserId = await withDb(async (db) => (
    await db.run(
      'INSERT INTO users (username, email, emailVerified, passwordHash, passwordSalt, isAdmin) VALUES (?, ?, 1, ?, ?, 0)',
      ['delete-me-user', 'delete-me@example.test', hash, salt]
    )
  ).lastID);

  const login = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'delete-me-user', password: 'deleteMe1234' }),
  });
  assert.equal(login.response.status, 200);
  const token = login.data.token;
  const calendarId = login.data.calendar.id;

  await request('/api/notifications/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ enabled: true }),
  });
  await request('/api/calendar/recurring-rules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ userKey: 'p1', rules: [{ frequency: 'weekly', days: [5] }] }),
  });

  const del = await request('/api/auth/delete-account', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ password: 'deleteMe1234' }),
  });
  assert.equal(del.response.status, 200);
  const setCookie = del.response.headers.get('set-cookie') || '';
  assert.match(setCookie, /ferienplanerAuthToken=.*Max-Age=0/);

  const remaining = await withDb(async (db) => ({
    rules: await db.get('SELECT COUNT(*) AS count FROM calendar_recurring_rules WHERE calendarId = ?', [calendarId]),
    notif: await db.get('SELECT COUNT(*) AS count FROM notification_settings WHERE userId = ?', [tempUserId]),
    memberships: await db.get('SELECT COUNT(*) AS count FROM calendar_memberships WHERE userId = ?', [tempUserId]),
  }));
  assert.equal(Number(remaining.rules.count), 0);
  assert.equal(Number(remaining.notif.count), 0);
  assert.equal(Number(remaining.memberships.count), 0);
});
