const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ICSParser = require('../src/ics-parser.js');
const extRoot = path.resolve(__dirname, '..');

test('parses folded lines, nested VALARM without clobbering DESCRIPTION, TZID, and meeting URLs', () => {
  const sample = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'X-WR-CALNAME:Team Roadmap',
    'BEGIN:VEVENT',
    'UID:evt-100@example.com',
    'DTSTART;TZID=Eastern Standard Time:20261215T090000',
    'DURATION:PT45M',
    'SUMMARY:Sprint Planning\\, Q1',
    'DESCRIPTION:Join call at https://zoom.us/j/123456789\\nBring metrics',
    '  and roadmap notes.',
    'ORGANIZER;CN="Alice Smith":mailto:alice@example.com',
    'ATTENDEE;CN="Bob Lee";PARTSTAT=ACCEPTED:mailto:bob@example.com',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Reminder alarm text that must NOT overwrite event description',
    'TRIGGER:-PT15M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  const res = ICSParser.parseICS(sample, { calendarId: 'c1', fileName: 'roadmap.ics' });
  assert.equal(res.calendarName, 'Team Roadmap');
  assert.equal(res.events.length, 1);

  const ev = res.events[0];
  assert.equal(ev.summary, 'Sprint Planning, Q1');
  assert.ok(ev.description.includes('Bring metrics and roadmap notes.'));
  assert.ok(!ev.description.includes('Reminder alarm text'));
  assert.equal(ev.endMs - ev.startMs, 45 * 60 * 1000);
  assert.equal(ev.meetingUrl, 'https://zoom.us/j/123456789');
  assert.equal(ev.organizer.name, 'Alice Smith');
  assert.equal(ev.attendees[0].status, 'ACCEPTED');
  // 09:00 EST (UTC-5) in December = 14:00 UTC
  assert.equal(new Date(ev.startMs).getUTCHours(), 14);
});

test('expands weekly RRULE with BYDAY and respects EXDATE', () => {
  const sample = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:weekly-sync',
    'DTSTART:20261207T100000Z',
    'DTEND:20261207T103000Z',
    'RRULE:FREQ=WEEKLY;COUNT=4;BYDAY=MO,WE',
    'EXDATE:20261209T100000Z',
    'SUMMARY:Standup',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  const { events } = ICSParser.parseICS(sample, { calendarId: 'c2' });
  const expanded = ICSParser.expandEventsInRange(
    events,
    Date.UTC(2026, 11, 1),
    Date.UTC(2026, 11, 31)
  );
  // 4 occurrences (Dec 7 MO, Dec 9 WE [excluded], Dec 14 MO, Dec 16 WE) -> 3 remaining
  assert.equal(expanded.length, 3);
});

test('parses all-day events and exports valid ICS / Google Calendar links', () => {
  const sample = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'UID:holiday-1',
    'DTSTART;VALUE=DATE:20261225',
    'SUMMARY:Winter Holiday',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\n');

  const { events } = ICSParser.parseICS(sample);
  assert.equal(events.length, 1);
  assert.equal(events[0].allDay, true);
  assert.equal(events[0].endMs - events[0].startMs, 86400000);

  const gcal = ICSParser.buildGoogleCalendarUrl(events[0]);
  assert.ok(gcal.includes('dates=20261225%2F20261226'));
  const icsOut = ICSParser.eventToICS(events[0]);
  assert.ok(icsOut.includes('DTSTART;VALUE=DATE:20261225'));
});

test('Manifest V3 files exist and JS scripts pass syntax validation', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(extRoot, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);

  const requiredFiles = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    ...Object.values(manifest.icons),
    ...manifest.content_scripts.flatMap((cs) => cs.js),
    'src/viewer.html',
    'src/viewer.css',
    'src/viewer.js',
    'src/popup.css',
    'src/popup.js',
    'src/ics-parser.js',
    'src/storage.js'
  ];

  for (const rel of requiredFiles) {
    const full = path.join(extRoot, rel);
    assert.ok(fs.existsSync(full), `Missing file: ${rel}`);
    if (rel.endsWith('.js')) {
      const code = fs.readFileSync(full, 'utf8');
      assert.doesNotThrow(() => new vm.Script(code, { filename: rel }));
    }
    if (rel.endsWith('.html')) {
      const html = fs.readFileSync(full, 'utf8');
      assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), `Inline script disallowed in MV3: ${rel}`);
    }
  }
});
