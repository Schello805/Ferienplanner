import test from 'node:test';
import assert from 'node:assert/strict';
import { getDigestPeriods, groupDigestDates, renderDigest } from './digest.js';

test('digest keeps the full current year and only the next-six-month overflow', () => {
  for (let month = 1; month <= 12; month++) {
    const result = getDigestPeriods(new Date(`2026-${String(month).padStart(2, '0')}-15T12:00:00Z`));
    assert.deepEqual(result.periods[0], { year: 2026, start: '2026-01-01', end: '2026-12-31', label: 'Aktuelles Jahr' });
    assert.equal(result.periods.length, month > 6 ? 2 : 1);
    if (month > 6) {
      assert.equal(result.periods[1].start, '2027-01-01');
      assert.equal(result.periods[1].end, new Date(Date.UTC(2027, month - 6, 0)).toISOString().slice(0, 10));
      assert.ok(result.periods[0].end < result.periods[1].start);
    }
  }
});

test('digest uses the German calendar date at year boundaries and leap years', () => {
  const january = getDigestPeriods(new Date('2026-12-31T23:30:00Z'));
  assert.equal(january.today, '2027-01-01');
  assert.equal(january.year, 2027);
  assert.equal(january.periods.length, 1);
  assert.equal(getDigestPeriods(new Date('2027-08-31T12:00:00Z')).periods[1].end, '2028-02-29');
  assert.equal(getDigestPeriods(new Date('2026-12-05T12:00:00Z')).periods[1].end, '2027-06-30');
  assert.equal(getDigestPeriods(new Date('2026-10-05T12:00:00Z')).periods[1].end, '2027-04-30');
});

test('digest groups consecutive dates without bridging weekends or duplicating days', () => {
  assert.deepEqual(groupDigestDates(['2027-01-05', '2027-01-04', '2027-01-08', '2027-01-11', '2027-01-04']), [
    { start: '2027-01-04', end: '2027-01-05', count: 2 },
    { start: '2027-01-08', end: '2027-01-08', count: 1 },
    { start: '2027-01-11', end: '2027-01-11', count: 1 },
  ]);
});

test('compact digest limits date groups and preserves statistics and links in plain text', () => {
  const periods = getDigestPeriods(new Date('2026-12-05T12:00:00Z')).periods.map((period) => ({ ...period, attendedCount: 12, unattendedDates: [] }));
  periods[1].unattendedDates = ['2027-01-04', '2027-01-05', '2027-01-08', '2027-01-11', '2027-01-15', '2027-01-18'];
  periods[1].fullYear = { attendedCount: 40, unattendedCount: 20 };
  const digest = renderDigest({ periods, calendarPath: 'https://calendar.test/k/family' });
  assert.match(digest.html, /Alles betreut/);
  assert.match(digest.html, /04.–05.01.2027/);
  assert.match(digest.html, /Weitere 2 offene Tage/);
  assert.doesNotMatch(digest.html, /18.01.2027/);
  for (const year of [2026, 2027]) {
    assert.match(digest.html, new RegExp(`href="https://calendar.test/k/family\\?year=${year}"`));
    assert.ok(digest.text.includes(`Kalender ${year}: https://calendar.test/k/family?year=${year}`));
  }
  assert.match(digest.text, /6 noch offen/);
  assert.match(digest.text, /12 betreut/);
  assert.match(digest.text, /Gesamtjahr 2027 \(01.01.2027–31.12.2027\)/);
  assert.match(digest.text, /40 betreut · 20 noch offen/);
  assert.match(digest.html, /Gesamtjahr 2027/);
});
