(function (root) {
  'use strict';

  const PALETTE = [
    '#4f46e5', // Indigo
    '#0ea5e9', // Sky
    '#10b981', // Emerald
    '#f59e0b', // Amber
    '#ec4899', // Pink
    '#8b5cf6', // Violet
    '#ef4444', // Red
    '#14b8a6'  // Teal
  ];

  const STORAGE_KEY = 'ics_opener_state_v1';

  function getDefaultState() {
    return {
      calendars: [],
      settings: {
        interceptIcsLinks: true,
        weekStartsOnMonday: true
      },
      lastFocusedTimestamp: null
    };
  }

  async function loadState() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      return Object.assign(getDefaultState(), res[STORAGE_KEY] || {});
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    return Object.assign(getDefaultState(), raw ? JSON.parse(raw) : {});
  }

  async function saveState(state) {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      await chrome.storage.local.set({ [STORAGE_KEY]: state });
      return;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  async function importICSText(rawText, fileName = 'calendar.ics') {
    const state = await loadState();
    const calendarId = 'cal-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    const parsed = root.ICSParser.parseICS(rawText, { calendarId, fileName });
    if (!parsed.events.length) {
      throw new Error('No calendar events (VEVENT) found in this .ics file.');
    }

    const color = PALETTE[state.calendars.length % PALETTE.length];
    const calEntry = {
      id: calendarId,
      name: parsed.calendarName || fileName.replace(/\.ics$/i, ''),
      fileName,
      color,
      visible: true,
      importedAt: Date.now(),
      events: parsed.events
    };

    state.calendars.unshift(calEntry);
    // Focus calendar on the earliest upcoming event (or earliest event in the file)
    const sorted = [...parsed.events].sort((a, b) => a.startMs - b.startMs);
    const now = Date.now();
    const upcoming = sorted.find((e) => e.endMs >= now) || sorted[0];
    state.lastFocusedTimestamp = upcoming ? upcoming.startMs : now;

    await saveState(state);
    return { calendar: calEntry, state, focusMs: state.lastFocusedTimestamp };
  }

  async function toggleCalendarVisibility(calendarId) {
    const state = await loadState();
    const cal = state.calendars.find((c) => c.id === calendarId);
    if (cal) {
      cal.visible = !cal.visible;
      await saveState(state);
    }
    return state;
  }

  async function removeCalendar(calendarId) {
    const state = await loadState();
    state.calendars = state.calendars.filter((c) => c.id !== calendarId);
    await saveState(state);
    return state;
  }

  async function clearAllCalendars() {
    const state = await loadState();
    state.calendars = [];
    state.lastFocusedTimestamp = null;
    await saveState(state);
    return state;
  }

  async function updateSettings(patch) {
    const state = await loadState();
    state.settings = Object.assign({}, state.settings, patch);
    await saveState(state);
    return state;
  }

  root.ICSStorage = {
    PALETTE,
    STORAGE_KEY,
    loadState,
    saveState,
    importICSText,
    toggleCalendarVisibility,
    removeCalendar,
    clearAllCalendars,
    updateSettings
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
