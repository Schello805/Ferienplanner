const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const iso = (date) => date.toISOString().slice(0, 10);
const germanDate = (date) => date.split('-').reverse().join('.');

export function getDigestPeriods(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = (type) => parts.find((entry) => entry.type === type).value;
  const year = Number(part('year'));
  const month = Number(part('month')) - 1;
  const today = `${year}-${part('month')}-${part('day')}`;
  const periods = [{ year, start: `${year}-01-01`, end: `${year}-12-31`, label: 'Aktuelles Jahr' }];
  const horizon = iso(new Date(Date.UTC(year, month + 7, 0)));
  if (horizon > periods[0].end) {
    periods.push({ year: year + 1, start: `${year + 1}-01-01`, end: horizon, label: 'Ausblick' });
  }
  return { year, today, periods };
}

export function groupDigestDates(dates) {
  const groups = [];
  for (const date of [...new Set(dates)].sort()) {
    const last = groups.at(-1);
    if (last && Date.parse(`${date}T00:00:00Z`) - Date.parse(`${last.end}T00:00:00Z`) === 86400000) {
      last.end = date;
      last.count++;
    } else groups.push({ start: date, end: date, count: 1 });
  }
  return groups;
}

function rangeLabel(start, end) {
  if (start === end) return germanDate(start);
  if (start.slice(0, 7) === end.slice(0, 7)) return `${start.slice(8)}.–${germanDate(end)}`;
  return `${germanDate(start)}–${germanDate(end)}`;
}

export function renderDigest({ periods, calendarPath }) {
  const texts = [];
  const html = periods.map((period) => {
    const url = `${calendarPath}?year=${period.year}`;
    const groups = groupDigestDates(period.unattendedDates);
    const preview = groups.slice(0, 3);
    const remaining = period.unattendedDates.length - preview.reduce((sum, group) => sum + group.count, 0);
    const dates = preview.map((group) => rangeLabel(group.start, group.end));
    const range = `${germanDate(period.start)}–${germanDate(period.end)}`;
    const status = period.unattendedDates.length ? `${period.unattendedDates.length} noch offen` : 'Alles betreut';
    texts.push(`${period.label} ${period.year} (${range})\n${period.attendedCount} betreut · ${status}\n${dates.join('\n')}${remaining ? `\nWeitere ${remaining} offene Tage` : ''}\nKalender ${period.year}: ${url}`);
    if (period.fullYear) texts.push(`Gesamtjahr ${period.year} (01.01.${period.year}–31.12.${period.year})\n${period.fullYear.attendedCount} betreut · ${period.fullYear.unattendedCount} noch offen`);
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:12px;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc">
      <tr><td style="padding:14px 14px 10px">
        <div style="font-size:11px;color:#64748b">${period.label}</div>
        <div style="font-size:22px;font-weight:800;line-height:1.2;color:#0f172a">${period.year}</div>
        <div style="font-size:15px;font-weight:700;color:#0c4a6e;background:#e0f2fe;padding:7px 8px;border-radius:6px;margin-top:7px">${range}</div>
      </td></tr>
      <tr><td style="padding:0 14px 12px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
          <td width="50%" style="color:#047857;font-size:14px"><strong style="font-size:22px">${period.attendedCount}</strong><br />betreut</td>
          <td width="50%" style="color:${period.unattendedDates.length ? '#b91c1c' : '#047857'};font-size:14px">${period.unattendedDates.length ? `<strong style="font-size:22px">${period.unattendedDates.length}</strong><br />noch offen` : '<strong>Alles betreut</strong>'}</td>
        </tr></table>
        ${period.fullYear ? `<div style="margin-top:12px;padding:10px 0;border-top:1px solid #cbd5e1;border-bottom:1px solid #cbd5e1">
          <div style="font-size:13px;font-weight:700;color:#0f172a">Gesamtjahr ${period.year}</div>
          <div style="font-size:13px;font-weight:600;color:#334155;margin:3px 0 6px">01.01.${period.year}–31.12.${period.year}</div>
          <div style="font-size:14px"><span style="color:#047857"><strong>${period.fullYear.attendedCount}</strong> betreut</span> · <span style="color:${period.fullYear.unattendedCount ? '#b91c1c' : '#047857'}"><strong>${period.fullYear.unattendedCount}</strong> noch offen</span></div>
        </div>` : ''}
        ${dates.length ? `<div style="margin-top:10px;font-size:12px;line-height:1.6;color:#334155"><strong>Offene Tage bis ${germanDate(period.end)}</strong><br />${dates.join('<br />')}${remaining ? `<br /><a href="${escapeHtml(url)}" style="color:#0284c7">Weitere ${remaining} offene Tage</a>` : ''}</div>` : ''}
        <a href="${escapeHtml(url)}" style="display:inline-block;margin-top:10px;padding:8px 0;font-size:12px;font-weight:700;color:#0284c7">Kalender ${period.year} öffnen &#8594;</a>
      </td></tr></table>`;
  }).join('');
  return { html, text: texts.join('\n\n') };
}
