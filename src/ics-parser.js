(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ICSParser = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const WINDOWS_TZ_MAP = {
    'UTC': 'UTC',
    'Coordinated Universal Time': 'UTC',
    'GMT Standard Time': 'Europe/London',
    'W. Europe Standard Time': 'Europe/Berlin',
    'Central Europe Standard Time': 'Europe/Budapest',
    'Central European Standard Time': 'Europe/Warsaw',
    'Romance Standard Time': 'Europe/Paris',
    'FLE Standard Time': 'Europe/Helsinki',
    'GTB Standard Time': 'Europe/Athens',
    'Russian Standard Time': 'Europe/Moscow',
    'Turkey Standard Time': 'Europe/Istanbul',
    'Israel Standard Time': 'Asia/Jerusalem',
    'Arabian Standard Time': 'Asia/Dubai',
    'India Standard Time': 'Asia/Kolkata',
    'SE Asia Standard Time': 'Asia/Bangkok',
    'Singapore Standard Time': 'Asia/Singapore',
    'China Standard Time': 'Asia/Shanghai',
    'Taipei Standard Time': 'Asia/Taipei',
    'Tokyo Standard Time': 'Asia/Tokyo',
    'Korea Standard Time': 'Asia/Seoul',
    'AUS Eastern Standard Time': 'Australia/Sydney',
    'E. Australia Standard Time': 'Australia/Brisbane',
    'Cen. Australia Standard Time': 'Australia/Adelaide',
    'W. Australia Standard Time': 'Australia/Perth',
    'New Zealand Standard Time': 'Pacific/Auckland',
    'Eastern Standard Time': 'America/New_York',
    'US Eastern Standard Time': 'America/Indiana/Indianapolis',
    'Central Standard Time': 'America/Chicago',
    'Mountain Standard Time': 'America/Denver',
    'US Mountain Standard Time': 'America/Phoenix',
    'Pacific Standard Time': 'America/Los_Angeles',
    'Alaskan Standard Time': 'America/Anchorage',
    'Hawaiian Standard Time': 'Pacific/Honolulu',
    'Atlantic Standard Time': 'America/Halifax',
    'SA Eastern Standard Time': 'America/Sao_Paulo',
    'Argentina Standard Time': 'America/Argentina/Buenos_Aires',
    'Central Standard Time (Mexico)': 'America/Mexico_City'
  };

  const WEEKDAY_MAP = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

  function unfoldLines(rawText) {
    if (!rawText) return [];
    const normalized = String(rawText).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const unfolded = normalized.replace(/\n[ \t]/g, '');
    return unfolded.split('\n').filter((line) => line.trim().length > 0);
  }

  function unescapeText(val) {
    if (!val) return '';
    return String(val)
      .replace(/\\[nN]/g, '\n')
      .replace(/\\,/g, ',')
      .replace(/\\;/g, ';')
      .replace(/\\\\/g, '\\');
  }

  function parseContentLine(line) {
    let inQuotes = false;
    let colonIdx = -1;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (ch === ':' && !inQuotes) {
        colonIdx = i;
        break;
      }
    }
    if (colonIdx === -1) return null;

    const left = line.slice(0, colonIdx);
    const value = line.slice(colonIdx + 1);

    const parts = [];
    let cur = '';
    inQuotes = false;
    for (let i = 0; i < left.length; i++) {
      const ch = left[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
        cur += ch;
      } else if (ch === ';' && !inQuotes) {
        parts.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    parts.push(cur);

    const name = parts[0].trim().toUpperCase();
    const params = {};
    for (let i = 1; i < parts.length; i++) {
      const eq = parts[i].indexOf('=');
      if (eq !== -1) {
        const pKey = parts[i].slice(0, eq).trim().toUpperCase();
        let pVal = parts[i].slice(eq + 1).trim();
        if (pVal.startsWith('"') && pVal.endsWith('"')) {
          pVal = pVal.slice(1, -1);
        }
        params[pKey] = pVal;
      }
    }
    return { name, params, value };
  }

  function resolveTimeZone(tzid) {
    if (!tzid) return null;
    const cleaned = tzid.replace(/^["']|["']$/g, '').replace(/^\/+/, '').trim();
    if (WINDOWS_TZ_MAP[cleaned]) return WINDOWS_TZ_MAP[cleaned];
    try {
      Intl.DateTimeFormat('en-US', { timeZone: cleaned });
      return cleaned;
    } catch (_) {
      // Try matching trailing city path like /citadel.org/.../America/New_York
      const match = cleaned.match(/([A-Za-z_]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?)$/);
      if (match) {
        try {
          Intl.DateTimeFormat('en-US', { timeZone: match[1] });
          return match[1];
        } catch (__) {}
      }
      return null;
    }
  }

  function zonedTimeToUtcMs(year, month, day, hour, minute, second, timeZone) {
    const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
    const resolved = resolveTimeZone(timeZone);
    if (!resolved) {
      return new Date(year, month - 1, day, hour, minute, second).getTime();
    }
    try {
      const dtf = new Intl.DateTimeFormat('en-US', {
        timeZone: resolved,
        hour12: false,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });
      const parts = dtf.formatToParts(new Date(utcGuess));
      const map = {};
      for (const p of parts) map[p.type] = p.value;
      const h = Number(map.hour) === 24 ? 0 : Number(map.hour);
      const asUtc = Date.UTC(
        Number(map.year),
        Number(map.month) - 1,
        Number(map.day),
        h,
        Number(map.minute),
        Number(map.second)
      );
      const offset = asUtc - utcGuess;
      return utcGuess - offset;
    } catch (_) {
      return new Date(year, month - 1, day, hour, minute, second).getTime();
    }
  }

  function parseICSDate(rawVal, params = {}) {
    if (!rawVal) return null;
    const val = rawVal.trim();
    const isDateOnly = params.VALUE === 'DATE' || /^\d{8}$/.test(val);

    if (isDateOnly) {
      const y = Number(val.slice(0, 4));
      const m = Number(val.slice(4, 6));
      const d = Number(val.slice(6, 8));
      const dt = new Date(y, m - 1, d, 0, 0, 0, 0);
      return { timestamp: dt.getTime(), allDay: true, tzid: null };
    }

    const match = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i);
    if (!match) {
      const parsed = Date.parse(val);
      if (!Number.isNaN(parsed)) {
        return { timestamp: parsed, allDay: false, tzid: params.TZID || null };
      }
      return null;
    }

    const y = Number(match[1]);
    const mo = Number(match[2]);
    const d = Number(match[3]);
    const h = Number(match[4]);
    const mi = Number(match[5]);
    const s = Number(match[6]);
    const isUtc = Boolean(match[7]);

    if (isUtc) {
      return { timestamp: Date.UTC(y, mo - 1, d, h, mi, s), allDay: false, tzid: 'UTC' };
    }
    if (params.TZID) {
      return {
        timestamp: zonedTimeToUtcMs(y, mo, d, h, mi, s, params.TZID),
        allDay: false,
        tzid: params.TZID
      };
    }
    return {
      timestamp: new Date(y, mo - 1, d, h, mi, s).getTime(),
      allDay: false,
      tzid: null
    };
  }

  function parseDurationMs(durStr) {
    if (!durStr) return 0;
    const m = durStr.trim().match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
    if (!m) return 0;
    const sign = m[1] === '-' ? -1 : 1;
    const weeks = Number(m[2] || 0);
    const days = Number(m[3] || 0);
    const hours = Number(m[4] || 0);
    const mins = Number(m[5] || 0);
    const secs = Number(m[6] || 0);
    const totalSec = (((weeks * 7 + days) * 24 + hours) * 60 + mins) * 60 + secs;
    return sign * totalSec * 1000;
  }

  function parseRRule(rruleStr) {
    if (!rruleStr) return null;
    const rule = {};
    for (const part of rruleStr.split(';')) {
      const [k, v] = part.split('=');
      if (!k || !v) continue;
      const key = k.trim().toUpperCase();
      const val = v.trim().toUpperCase();
      if (key === 'FREQ') rule.freq = val;
      else if (key === 'INTERVAL') rule.interval = Math.max(1, parseInt(val, 10) || 1);
      else if (key === 'COUNT') rule.count = Math.max(1, parseInt(val, 10) || 1);
      else if (key === 'UNTIL') {
        const u = parseICSDate(val, {});
        if (u) {
          rule.until = u.allDay ? u.timestamp + 86399999 : u.timestamp;
        }
      } else if (key === 'BYDAY') {
        rule.byDay = val.split(',').map((d) => d.trim()).filter(Boolean);
      } else if (key === 'BYMONTHDAY') {
        rule.byMonthDay = val.split(',').map((n) => parseInt(n, 10)).filter((n) => !Number.isNaN(n));
      }
    }
    return rule.freq ? rule : null;
  }

  function extractMeetingUrl(ev) {
    const candidates = [ev.conferenceUrl, ev.url, ev.location, ev.description].filter(Boolean).join(' ');
    const urlRegex = /https?:\/\/[^\s<>")]+/gi;
    const urls = candidates.match(urlRegex) || [];
    const meetingDomains = [
      'zoom.us',
      'meet.google.com',
      'teams.microsoft.com',
      'teams.live.com',
      'webex.com',
      'gotomeeting.com',
      'whereby.com',
      'chime.aws'
    ];
    for (const u of urls) {
      if (meetingDomains.some((d) => u.toLowerCase().includes(d))) {
        return u.replace(/[.,;]+$/, '');
      }
    }
    if (ev.url && /^https?:\/\//i.test(ev.url)) return ev.url;
    return null;
  }

  function parseICS(rawText, sourceMeta = {}) {
    const lines = unfoldLines(rawText);
    const stack = [];
    let calendarName = sourceMeta.fileName ? sourceMeta.fileName.replace(/\.ics$/i, '') : 'Imported Calendar';
    let rawEvent = null;
    const events = [];

    for (const line of lines) {
      const parsed = parseContentLine(line);
      if (!parsed) continue;
      const { name, params, value } = parsed;

      if (name === 'BEGIN') {
        const comp = value.trim().toUpperCase();
        stack.push(comp);
        if (comp === 'VEVENT') {
          rawEvent = {
            attendees: [],
            exdates: []
          };
        }
        continue;
      }

      if (name === 'END') {
        const comp = value.trim().toUpperCase();
        if (comp === 'VEVENT' && rawEvent) {
          const finalized = finalizeEvent(rawEvent, sourceMeta);
          if (finalized) events.push(finalized);
          rawEvent = null;
        }
        if (stack.length && stack[stack.length - 1] === comp) {
          stack.pop();
        }
        continue;
      }

      const currentComp = stack[stack.length - 1];

      if (currentComp === 'VCALENDAR') {
        if (name === 'X-WR-CALNAME' && value.trim()) {
          calendarName = unescapeText(value.trim());
        }
      } else if (currentComp === 'VEVENT' && rawEvent) {
        switch (name) {
          case 'UID':
            rawEvent.uid = value.trim();
            break;
          case 'SUMMARY':
            rawEvent.summary = unescapeText(value);
            break;
          case 'DESCRIPTION':
            rawEvent.description = unescapeText(value);
            break;
          case 'LOCATION':
            rawEvent.location = unescapeText(value);
            break;
          case 'URL':
            rawEvent.url = unescapeText(value.trim());
            break;
          case 'X-GOOGLE-CONFERENCE':
            rawEvent.conferenceUrl = unescapeText(value.trim());
            break;
          case 'STATUS':
            rawEvent.status = value.trim().toUpperCase();
            break;
          case 'DTSTART':
            rawEvent.dtstart = parseICSDate(value, params);
            break;
          case 'DTEND':
            rawEvent.dtend = parseICSDate(value, params);
            break;
          case 'DURATION':
            rawEvent.durationMs = parseDurationMs(value);
            break;
          case 'RRULE':
            rawEvent.rruleRaw = value.trim();
            rawEvent.rrule = parseRRule(value);
            break;
          case 'EXDATE': {
            const parts = value.split(',');
            for (const p of parts) {
              const ex = parseICSDate(p, params);
              if (ex) rawEvent.exdates.push(ex.timestamp);
            }
            break;
          }
          case 'ORGANIZER': {
            const email = value.replace(/^mailto:/i, '').trim();
            rawEvent.organizer = {
              name: params.CN ? unescapeText(params.CN) : email,
              email
            };
            break;
          }
          case 'ATTENDEE': {
            const email = value.replace(/^mailto:/i, '').trim();
            rawEvent.attendees.push({
              name: params.CN ? unescapeText(params.CN) : email,
              email,
              status: params.PARTSTAT || 'NEEDS-ACTION',
              role: params.ROLE || 'REQ-PARTICIPANT'
            });
            break;
          }
        }
      }
    }

    return {
      calendarName,
      events
    };
  }

  function finalizeEvent(raw, sourceMeta) {
    if (!raw.dtstart) return null;
    const startMs = raw.dtstart.timestamp;
    const allDay = raw.dtstart.allDay;
    let endMs;

    if (raw.dtend) {
      endMs = raw.dtend.timestamp;
      if (endMs <= startMs) {
        endMs = allDay ? startMs + 86400000 : startMs + 3600000;
      }
    } else if (raw.durationMs) {
      endMs = startMs + raw.durationMs;
    } else {
      endMs = allDay ? startMs + 86400000 : startMs + 3600000;
    }

    const ev = {
      id: raw.uid || ('evt-' + Math.random().toString(36).slice(2, 10) + '-' + startMs),
      uid: raw.uid || null,
      calendarId: sourceMeta.calendarId || 'default',
      summary: raw.summary || '(No title)',
      description: raw.description || '',
      location: raw.location || '',
      url: raw.url || '',
      status: raw.status || 'CONFIRMED',
      startMs,
      endMs,
      allDay,
      tzid: raw.dtstart.tzid || null,
      rrule: raw.rrule || null,
      rruleRaw: raw.rruleRaw || null,
      exdates: raw.exdates || [],
      organizer: raw.organizer || null,
      attendees: raw.attendees || []
    };
    ev.meetingUrl = extractMeetingUrl( { ...ev, conferenceUrl: raw.conferenceUrl } );
    return ev;
  }

  function sameDayKey(ms) {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function expandEventsInRange(events, rangeStartMs, rangeEndMs) {
    const results = [];
    const MAX_OCCURRENCES = 500;

    for (const ev of events) {
      if (ev.status === 'CANCELLED') continue;
      const duration = Math.max(0, ev.endMs - ev.startMs);

      if (!ev.rrule) {
        if (ev.endMs > rangeStartMs && ev.startMs < rangeEndMs) {
          results.push({ ...ev, instanceId: `${ev.calendarId}:${ev.id}:${ev.startMs}` });
        }
        continue;
      }

      const rule = ev.rrule;
      const interval = rule.interval || 1;
      const maxCount = rule.count || MAX_OCCURRENCES;
      const untilMs = rule.until || Infinity;
      const exDaySet = new Set((ev.exdates || []).map(sameDayKey));
      const exExactSet = new Set(ev.exdates || []);

      let count = 0;
      const baseDate = new Date(ev.startMs);

      if (rule.freq === 'WEEKLY' && Array.isArray(rule.byDay) && rule.byDay.length > 0) {
        const targetDays = rule.byDay
          .map((code) => WEEKDAY_MAP[code.replace(/^[+-]?\d+/, '')])
          .filter((n) => typeof n === 'number')
          .sort((a, b) => a - b);

        // Start of week (Sunday) of baseDate
        const weekStart = new Date(baseDate);
        weekStart.setDate(baseDate.getDate() - baseDate.getDay());

        let weekIdx = 0;
        while (count < maxCount && weekIdx < MAX_OCCURRENCES) {
          let pastUntil = false;
          for (const wd of targetDays) {
            const occ = new Date(weekStart);
            occ.setDate(weekStart.getDate() + weekIdx * 7 * interval + wd);
            const occStart = occ.getTime();
            if (occStart < ev.startMs) continue;
            if (occStart > untilMs || occStart >= rangeEndMs) {
              if (occStart > untilMs) pastUntil = true;
              if (occStart >= rangeEndMs && !rule.count) pastUntil = true;
              continue;
            }
            count++;
            if (count > maxCount) break;
            if (!exExactSet.has(occStart) && !exDaySet.has(sameDayKey(occStart))) {
              const occEnd = occStart + duration;
              if (occEnd > rangeStartMs && occStart < rangeEndMs) {
                results.push({
                  ...ev,
                  startMs: occStart,
                  endMs: occEnd,
                  isRecurringInstance: true,
                  instanceId: `${ev.calendarId}:${ev.id}:${occStart}`
                });
              }
            }
          }
          if (pastUntil || count >= maxCount) break;
          weekIdx++;
        }
        continue;
      }

      // DAILY, WEEKLY (simple), MONTHLY, YEARLY
      let step = 0;
      while (count < maxCount && step < MAX_OCCURRENCES) {
        const occ = new Date(baseDate);
        if (rule.freq === 'DAILY') {
          occ.setDate(baseDate.getDate() + step * interval);
        } else if (rule.freq === 'WEEKLY') {
          occ.setDate(baseDate.getDate() + step * 7 * interval);
        } else if (rule.freq === 'MONTHLY') {
          occ.setMonth(baseDate.getMonth() + step * interval);
        } else if (rule.freq === 'YEARLY') {
          occ.setFullYear(baseDate.getFullYear() + step * interval);
        } else {
          break;
        }

        const occStart = occ.getTime();
        if (occStart > untilMs) break;
        count++;

        if (!exExactSet.has(occStart) && !exDaySet.has(sameDayKey(occStart))) {
          const occEnd = occStart + duration;
          if (occEnd > rangeStartMs && occStart < rangeEndMs) {
            results.push({
              ...ev,
              startMs: occStart,
              endMs: occEnd,
              isRecurringInstance: step > 0,
              instanceId: `${ev.calendarId}:${ev.id}:${occStart}`
            });
          }
        }

        if (occStart >= rangeEndMs) break;
        step++;
      }
    }

    results.sort((a, b) => (a.allDay === b.allDay ? a.startMs - b.startMs : a.allDay ? -1 : 1));
    return results;
  }

  function formatICSDateUTC(ms, allDay) {
    const d = new Date(ms);
    if (allDay) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}${m}${day}`;
    }
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    const h = String(d.getUTCHours()).padStart(2, '0');
    const min = String(d.getUTCMinutes()).padStart(2, '0');
    const s = String(d.getUTCSeconds()).padStart(2, '0');
    return `${y}${m}${day}T${h}${min}${s}Z`;
  }

  function buildGoogleCalendarUrl(ev) {
    const startStr = formatICSDateUTC(ev.startMs, ev.allDay);
    const endStr = formatICSDateUTC(ev.endMs, ev.allDay);
    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: ev.summary || '',
      dates: `${startStr}/${endStr}`,
      details: ev.description || '',
      location: ev.location || ''
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  function buildOutlookWebUrl(ev) {
    const params = new URLSearchParams({
      path: '/calendar/action/compose',
      rru: 'addevent',
      subject: ev.summary || '',
      startdt: new Date(ev.startMs).toISOString(),
      enddt: new Date(ev.endMs).toISOString(),
      body: ev.description || '',
      location: ev.location || '',
      allday: ev.allDay ? 'true' : 'false'
    });
    return `https://outlook.live.com/calendar/0/deeplink/compose?${params.toString()}`;
  }

  function eventToICS(ev) {
    const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//ICS Opener Chrome Extension//EN',
      'BEGIN:VEVENT',
      `UID:${ev.uid || ev.id}`,
      `DTSTAMP:${formatICSDateUTC(Date.now(), false)}`,
      ev.allDay
        ? `DTSTART;VALUE=DATE:${formatICSDateUTC(ev.startMs, true)}`
        : `DTSTART:${formatICSDateUTC(ev.startMs, false)}`,
      ev.allDay
        ? `DTEND;VALUE=DATE:${formatICSDateUTC(ev.endMs, true)}`
        : `DTEND:${formatICSDateUTC(ev.endMs, false)}`,
      `SUMMARY:${esc(ev.summary)}`
    ];
    if (ev.location) lines.push(`LOCATION:${esc(ev.location)}`);
    if (ev.description) lines.push(`DESCRIPTION:${esc(ev.description)}`);
    if (ev.url) lines.push(`URL:${esc(ev.url)}`);
    if (ev.rruleRaw) lines.push(`RRULE:${ev.rruleRaw}`);
    lines.push('END:VEVENT', 'END:VCALENDAR');
    return lines.join('\r\n');
  }

  return {
    parseICS,
    expandEventsInRange,
    buildGoogleCalendarUrl,
    buildOutlookWebUrl,
    eventToICS,
    formatICSDateUTC
  };
});
