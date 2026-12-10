(function () {
  'use strict';

  let appState = null;
  let viewYear = new Date().getFullYear();
  let viewMonth = new Date().getMonth();
  let selectedDate = startOfDay(new Date());

  const fileInput = document.getElementById('fileInput');
  const openFileBtn = document.getElementById('openFileBtn');
  const openFullBtn = document.getElementById('openFullBtn');
  const dropZone = document.getElementById('dropZone');
  const prevMonthBtn = document.getElementById('prevMonthBtn');
  const nextMonthBtn = document.getElementById('nextMonthBtn');
  const monthLabelBtn = document.getElementById('monthLabelBtn');
  const weekdaysRow = document.getElementById('weekdaysRow');
  const daysGrid = document.getElementById('daysGrid');
  const selectedDateLabel = document.getElementById('selectedDateLabel');
  const eventsList = document.getElementById('eventsList');
  const sampleBtn = document.getElementById('sampleBtn');
  const toastEl = document.getElementById('toast');

  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  }

  function showToast(msg, isError = false) {
    toastEl.textContent = msg;
    toastEl.className = isError ? 'toast error' : 'toast';
    toastEl.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      toastEl.hidden = true;
    }, 3200);
  }

  function openFullViewer(focusMs, instanceId) {
    const url = new URL(chrome.runtime.getURL('src/viewer.html'));
    if (focusMs) url.searchParams.set('date', String(focusMs));
    if (instanceId) url.searchParams.set('event', instanceId);
    chrome.tabs.create({ url: url.toString() });
  }

  async function handleFiles(fileList) {
    if (!fileList || !fileList.length) return;
    let totalEvents = 0;
    let latestFocus = null;
    for (const file of fileList) {
      try {
        const text = await file.text();
        const res = await window.ICSStorage.importICSText(text, file.name);
        appState = res.state;
        totalEvents += res.calendar.events.length;
        latestFocus = res.focusMs;
      } catch (err) {
        showToast(err.message || 'Failed to parse .ics file', true);
      }
    }
    if (totalEvents > 0) {
      if (latestFocus) {
        const d = new Date(latestFocus);
        viewYear = d.getFullYear();
        viewMonth = d.getMonth();
        selectedDate = startOfDay(d);
      }
      showToast(`Imported ${totalEvents} event${totalEvents === 1 ? '' : 's'}`);
      render();
    }
  }

  function getVisibleBaseEvents() {
    if (!appState || !appState.calendars) return { events: [], colorMap: {} };
    const colorMap = {};
    const events = [];
    for (const cal of appState.calendars) {
      colorMap[cal.id] = cal.color;
      if (!cal.visible) continue;
      for (const ev of cal.events) {
        events.push(ev);
      }
    }
    return { events, colorMap };
  }

  function formatTimeRange(ev) {
    if (ev.allDay) return 'All day';
    const fmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
    return `${fmt.format(new Date(ev.startMs))} – ${fmt.format(new Date(ev.endMs))}`;
  }

  function render() {
    const mondayStart = appState?.settings?.weekStartsOnMonday !== false;
    const labels = mondayStart
      ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
      : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    weekdaysRow.textContent = '';
    for (const lbl of labels) {
      const el = document.createElement('div');
      el.className = 'weekday';
      el.textContent = lbl;
      weekdaysRow.appendChild(el);
    }

    const monthTitle = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(
      new Date(viewYear, viewMonth, 1)
    );
    monthLabelBtn.textContent = monthTitle;

    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    let leadDays = firstOfMonth.getDay();
    if (mondayStart) leadDays = (leadDays + 6) % 7;

    const gridStart = new Date(viewYear, viewMonth, 1 - leadDays);
    const gridEnd = new Date(gridStart);
    gridEnd.setDate(gridStart.getDate() + 42);

    const { events: baseEvents, colorMap } = getVisibleBaseEvents();
    const expanded = window.ICSParser.expandEventsInRange(
      baseEvents,
      gridStart.getTime(),
      gridEnd.getTime()
    );

    sampleBtn.hidden = (appState?.calendars?.length || 0) > 0;

    daysGrid.textContent = '';
    const todayMs = startOfDay(new Date()).getTime();
    const selMs = selectedDate.getTime();

    for (let i = 0; i < 42; i++) {
      const cellDate = new Date(gridStart);
      cellDate.setDate(gridStart.getDate() + i);
      const dayStart = cellDate.getTime();
      const dayEnd = dayStart + 86400000;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'day-cell';
      if (cellDate.getMonth() !== viewMonth) btn.classList.add('outside');
      if (dayStart === todayMs) btn.classList.add('today');
      if (dayStart === selMs) btn.classList.add('selected');

      const num = document.createElement('span');
      num.textContent = String(cellDate.getDate());
      btn.appendChild(num);

      const dayEvs = expanded.filter((e) => e.endMs > dayStart && e.startMs < dayEnd);
      const dots = document.createElement('div');
      dots.className = 'day-dots';
      for (const ev of dayEvs.slice(0, 3)) {
        const dot = document.createElement('span');
        dot.className = 'day-dot';
        dot.style.backgroundColor = dayStart === selMs ? '#ffffff' : (colorMap[ev.calendarId] || '#6366f1');
        dots.appendChild(dot);
      }
      btn.appendChild(dots);

      btn.addEventListener('click', () => {
        selectedDate = startOfDay(cellDate);
        if (cellDate.getMonth() !== viewMonth || cellDate.getFullYear() !== viewYear) {
          viewYear = cellDate.getFullYear();
          viewMonth = cellDate.getMonth();
        }
        render();
      });

      daysGrid.appendChild(btn);
    }

    // Selected day agenda
    selectedDateLabel.textContent = new Intl.DateTimeFormat(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    }).format(selectedDate);

    const selStart = selectedDate.getTime();
    const selEnd = selStart + 86400000;
    const dayEvents = expanded.filter((e) => e.endMs > selStart && e.startMs < selEnd);

    eventsList.textContent = '';
    if (!dayEvents.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = appState?.calendars?.length
        ? 'No events on this day.'
        : 'No .ics files loaded yet. Drop a file above to preview it!';
      eventsList.appendChild(empty);
      return;
    }

    for (const ev of dayEvents) {
      const card = document.createElement('div');
      card.className = 'event-card';

      const bar = document.createElement('div');
      bar.className = 'event-bar';
      bar.style.backgroundColor = colorMap[ev.calendarId] || '#6366f1';

      const body = document.createElement('div');
      body.className = 'event-body';

      const title = document.createElement('div');
      title.className = 'event-title';
      title.textContent = ev.summary;

      const meta = document.createElement('div');
      meta.className = 'event-meta';
      meta.textContent = [formatTimeRange(ev), ev.location].filter(Boolean).join(' • ');

      body.appendChild(title);
      body.appendChild(meta);
      card.appendChild(bar);
      card.appendChild(body);

      card.addEventListener('click', () => {
        openFullViewer(ev.startMs, ev.instanceId);
      });

      eventsList.appendChild(card);
    }
  }

  openFileBtn.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    handleFiles(e.target.files);
    fileInput.value = '';
  });

  openFullBtn.addEventListener('click', () => openFullViewer(selectedDate.getTime()));

  prevMonthBtn.addEventListener('click', () => {
    viewMonth--;
    if (viewMonth < 0) {
      viewMonth = 11;
      viewYear--;
    }
    render();
  });

  nextMonthBtn.addEventListener('click', () => {
    viewMonth++;
    if (viewMonth > 11) {
      viewMonth = 0;
      viewYear++;
    }
    render();
  });

  monthLabelBtn.addEventListener('click', () => {
    const now = new Date();
    viewYear = now.getFullYear();
    viewMonth = now.getMonth();
    selectedDate = startOfDay(now);
    render();
  });

  for (const evtName of ['dragenter', 'dragover']) {
    document.addEventListener(evtName, (e) => {
      e.preventDefault();
      dropZone.classList.add('dragover');
    });
  }
  for (const evtName of ['dragleave', 'drop']) {
    document.addEventListener(evtName, (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
    });
  }
  document.addEventListener('drop', (e) => {
    if (e.dataTransfer?.files?.length) {
      handleFiles(e.dataTransfer.files);
    }
  });

  sampleBtn.addEventListener('click', async () => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const sampleIcs = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'X-WR-CALNAME:Sample Schedule',
      'BEGIN:VEVENT',
      'UID:sample-kickoff-1',
      `DTSTART:${y}${m}${d}T100000`,
      `DTEND:${y}${m}${d}T110000`,
      'SUMMARY:Product Launch Kickoff',
      'LOCATION:https://meet.google.com/abc-defg-hij',
      'DESCRIPTION:Review Q4 launch milestones and calendar integration.',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:sample-standup-2',
      `DTSTART:${y}${m}${d}T143000`,
      `DTEND:${y}${m}${d}T150000`,
      'RRULE:FREQ=WEEKLY;COUNT=6;BYDAY=TU,TH',
      'SUMMARY:Engineering Sync',
      'LOCATION:Room 402 / Hybrid',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');
    const res = await window.ICSStorage.importICSText(sampleIcs, 'sample-schedule.ics');
    appState = res.state;
    showToast('Loaded sample schedule!');
    render();
  });

  (async function init() {
    appState = await window.ICSStorage.loadState();
    if (appState.lastFocusedTimestamp) {
      const f = new Date(appState.lastFocusedTimestamp);
      viewYear = f.getFullYear();
      viewMonth = f.getMonth();
      selectedDate = startOfDay(f);
    }
    render();
  })();
})();
