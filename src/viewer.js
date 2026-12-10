(function () {
  'use strict';

  let appState = null;
  let currentView = 'month'; // 'month' | 'week' | 'agenda'
  let cursorDate = startOfDay(new Date());
  let searchQuery = '';
  let activeModalEvent = null;
  let pendingSelectInstanceId = null;

  const calendarMain = document.getElementById('calendarMain');
  const periodTitle = document.getElementById('periodTitle');
  const calendarsList = document.getElementById('calendarsList');
  const clearAllBtn = document.getElementById('clearAllBtn');
  const todayBtn = document.getElementById('todayBtn');
  const prevBtn = document.getElementById('prevBtn');
  const nextBtn = document.getElementById('nextBtn');
  const searchInput = document.getElementById('searchInput');
  const importBtn = document.getElementById('importBtn');
  const fileInput = document.getElementById('fileInput');
  const sidebarDropZone = document.getElementById('sidebarDropZone');
  const globalDropOverlay = document.getElementById('globalDropOverlay');
  const mondayToggle = document.getElementById('mondayToggle');
  const interceptToggle = document.getElementById('interceptToggle');
  const toastEl = document.getElementById('toast');

  // Event Modal
  const eventModal = document.getElementById('eventModal');
  const modalColorDot = document.getElementById('modalColorDot');
  const modalTitle = document.getElementById('modalTitle');
  const modalBody = document.getElementById('modalBody');
  const gcalLink = document.getElementById('gcalLink');
  const outlookLink = document.getElementById('outlookLink');
  const downloadIcsBtn = document.getElementById('downloadIcsBtn');
  const closeEventModalBtn = document.getElementById('closeEventModalBtn');

  // Paste Modal
  const pasteModal = document.getElementById('pasteModal');
  const pasteModalBtn = document.getElementById('pasteModalBtn');
  const closePasteModalBtn = document.getElementById('closePasteModalBtn');
  const cancelPasteBtn = document.getElementById('cancelPasteBtn');
  const icsUrlInput = document.getElementById('icsUrlInput');
  const fetchUrlBtn = document.getElementById('fetchUrlBtn');
  const rawIcsInput = document.getElementById('rawIcsInput');
  const importRawBtn = document.getElementById('importRawBtn');

  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  }

  function showToast(msg, isError = false) {
    toastEl.textContent = msg;
    toastEl.className = isError ? 'toast error' : 'toast';
    toastEl.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => {
      toastEl.hidden = true;
    }, 3500);
  }

  function getStartOfWeek(d, mondayStart) {
    const day = d.getDay();
    const diff = mondayStart ? (day + 6) % 7 : day;
    const res = startOfDay(d);
    res.setDate(res.getDate() - diff);
    return res;
  }

  function getVisibleBaseEvents() {
    if (!appState || !appState.calendars) return { events: [], colorMap: {}, calMap: {} };
    const colorMap = {};
    const calMap = {};
    const events = [];
    for (const cal of appState.calendars) {
      colorMap[cal.id] = cal.color;
      calMap[cal.id] = cal;
      if (!cal.visible) continue;
      for (const ev of cal.events) {
        events.push(ev);
      }
    }
    return { events, colorMap, calMap };
  }

  function matchesSearch(ev) {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      (ev.summary && ev.summary.toLowerCase().includes(q)) ||
      (ev.location && ev.location.toLowerCase().includes(q)) ||
      (ev.description && ev.description.toLowerCase().includes(q))
    );
  }

  function formatTimeShort(ms) {
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
  }

  function formatFullDateTime(ev) {
    const dateFmt = new Intl.DateTimeFormat(undefined, {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
    if (ev.allDay) {
      const days = Math.max(1, Math.round((ev.endMs - ev.startMs) / 86400000));
      if (days <= 1) return `${dateFmt.format(new Date(ev.startMs))} (All day)`;
      const lastDay = new Date(ev.endMs - 86400000);
      return `${dateFmt.format(new Date(ev.startMs))} – ${dateFmt.format(lastDay)} (${days} days)`;
    }
    const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
    const sDate = new Date(ev.startMs);
    const eDate = new Date(ev.endMs);
    const sameDay = sDate.toDateString() === eDate.toDateString();
    if (sameDay) {
      return `${dateFmt.format(sDate)} • ${timeFmt.format(sDate)} – ${timeFmt.format(eDate)}`;
    }
    return `${dateFmt.format(sDate)} ${timeFmt.format(sDate)} – ${dateFmt.format(eDate)} ${timeFmt.format(eDate)}`;
  }

  async function handleFiles(fileList) {
    if (!fileList || !fileList.length) return;
    let importedCount = 0;
    let focusMs = null;
    for (const f of fileList) {
      try {
        const text = await f.text();
        const res = await window.ICSStorage.importICSText(text, f.name);
        appState = res.state;
        importedCount += res.calendar.events.length;
        focusMs = res.focusMs;
      } catch (err) {
        showToast(err.message || `Could not parse ${f.name}`, true);
      }
    }
    if (importedCount > 0) {
      if (focusMs) cursorDate = startOfDay(new Date(focusMs));
      showToast(`Opened ${importedCount} event${importedCount === 1 ? '' : 's'}`);
      renderAll();
    }
  }

  async function importFromUrl(rawUrl) {
    let url = rawUrl.trim();
    if (!url) return;
    if (/^webcals?:\/\//i.test(url)) {
      url = url.replace(/^webcals?:\/\//i, 'https://');
    }
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status} while fetching .ics URL`);
      const text = await resp.text();
      const fileName = decodeURIComponent(url.split('/').pop().split('?')[0] || 'remote.ics');
      const res = await window.ICSStorage.importICSText(text, fileName);
      appState = res.state;
      if (res.focusMs) cursorDate = startOfDay(new Date(res.focusMs));
      showToast(`Imported ${res.calendar.events.length} event(s) from URL`);
      renderAll();
      return true;
    } catch (err) {
      showToast(err.message || 'Failed to load URL', true);
      return false;
    }
  }

  function renderSidebar() {
    calendarsList.textContent = '';
    const cals = appState?.calendars || [];
    clearAllBtn.hidden = cals.length === 0;

    mondayToggle.checked = appState?.settings?.weekStartsOnMonday !== false;
    interceptToggle.checked = appState?.settings?.interceptIcsLinks !== false;

    if (!cals.length) {
      const empty = document.createElement('div');
      empty.style.color = 'var(--muted)';
      empty.style.fontSize = '12px';
      empty.textContent = 'No .ics files opened yet.';
      calendarsList.appendChild(empty);
      return;
    }

    for (const cal of cals) {
      const item = document.createElement('div');
      item.className = 'cal-item';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = Boolean(cal.visible);
      cb.addEventListener('change', async () => {
        appState = await window.ICSStorage.toggleCalendarVisibility(cal.id);
        renderAll();
      });

      const dot = document.createElement('span');
      dot.className = 'cal-color';
      dot.style.backgroundColor = cal.color;

      const info = document.createElement('div');
      info.className = 'cal-info';
      info.title = 'Click to jump to first event in ' + cal.fileName;

      const name = document.createElement('div');
      name.className = 'cal-name';
      name.textContent = cal.name;

      const count = document.createElement('div');
      count.className = 'cal-count';
      count.textContent = `${cal.events.length} event${cal.events.length === 1 ? '' : 's'}`;

      info.appendChild(name);
      info.appendChild(count);
      info.addEventListener('click', () => {
        if (cal.events.length) {
          const sorted = [...cal.events].sort((a, b) => a.startMs - b.startMs);
          cursorDate = startOfDay(new Date(sorted[0].startMs));
          renderCalendar();
        }
      });

      const del = document.createElement('button');
      del.className = 'cal-remove';
      del.textContent = '×';
      del.title = 'Remove calendar';
      del.addEventListener('click', async () => {
        appState = await window.ICSStorage.removeCalendar(cal.id);
        renderAll();
      });

      item.appendChild(cb);
      item.appendChild(dot);
      item.appendChild(info);
      item.appendChild(del);
      calendarsList.appendChild(item);
    }
  }

  function renderMonthView(baseEvents, colorMap, mondayStart) {
    const year = cursorDate.getFullYear();
    const month = cursorDate.getMonth();

    periodTitle.textContent = new Intl.DateTimeFormat(undefined, {
      month: 'long',
      year: 'numeric'
    }).format(new Date(year, month, 1));

    const header = document.createElement('div');
    header.className = 'month-header';
    const labels = mondayStart
      ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
      : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    for (const l of labels) {
      const cell = document.createElement('div');
      cell.className = 'month-weekday';
      cell.textContent = l;
      header.appendChild(cell);
    }

    const firstOfMonth = new Date(year, month, 1);
    let lead = firstOfMonth.getDay();
    if (mondayStart) lead = (lead + 6) % 7;
    const gridStart = new Date(year, month, 1 - lead);
    const gridEnd = new Date(gridStart);
    gridEnd.setDate(gridStart.getDate() + 42);

    const expanded = window.ICSParser
      .expandEventsInRange(baseEvents, gridStart.getTime(), gridEnd.getTime())
      .filter(matchesSearch);

    maybeOpenPendingEvent(expanded, colorMap);

    const grid = document.createElement('div');
    grid.className = 'month-grid';
    const todayMs = startOfDay(new Date()).getTime();

    for (let i = 0; i < 42; i++) {
      const cellDate = new Date(gridStart);
      cellDate.setDate(gridStart.getDate() + i);
      const dayStart = cellDate.getTime();
      const dayEnd = dayStart + 86400000;

      const cell = document.createElement('div');
      cell.className = 'month-cell';
      if (cellDate.getMonth() !== month) cell.classList.add('outside');
      if (dayStart === todayMs) cell.classList.add('today');

      const top = document.createElement('div');
      top.className = 'cell-top';
      const num = document.createElement('span');
      num.className = 'cell-day-num';
      num.textContent = cellDate.getDate() === 1
        ? new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(cellDate)
        : String(cellDate.getDate());
      if (cellDate.getDate() === 1 && dayStart !== todayMs) {
        num.style.width = 'auto';
        num.style.padding = '0 6px';
        num.style.borderRadius = '12px';
      }
      top.appendChild(num);
      cell.appendChild(top);

      const dayEvents = expanded.filter((e) => e.endMs > dayStart && e.startMs < dayEnd);
      const maxPills = 3;

      for (const ev of dayEvents.slice(0, maxPills)) {
        const pill = document.createElement('div');
        pill.className = 'month-pill';
        pill.style.backgroundColor = colorMap[ev.calendarId] || '#6366f1';
        pill.textContent = ev.allDay ? ev.summary : `${formatTimeShort(ev.startMs)} ${ev.summary}`;
        pill.addEventListener('click', (e) => {
          e.stopPropagation();
          openEventModal(ev, colorMap[ev.calendarId]);
        });
        cell.appendChild(pill);
      }

      if (dayEvents.length > maxPills) {
        const more = document.createElement('button');
        more.className = 'more-link';
        more.textContent = `+${dayEvents.length - maxPills} more`;
        more.addEventListener('click', () => {
          cursorDate = startOfDay(cellDate);
          setView('week');
        });
        cell.appendChild(more);
      }

      grid.appendChild(cell);
    }

    calendarMain.appendChild(header);
    calendarMain.appendChild(grid);
  }

  function renderWeekView(baseEvents, colorMap, mondayStart) {
    const weekStart = getStartOfWeek(cursorDate, mondayStart);
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 7);

    const fmtShort = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
    const endDisplay = new Date(weekEnd.getTime() - 86400000);
    periodTitle.textContent = `${fmtShort.format(weekStart)} – ${fmtShort.format(endDisplay)}, ${endDisplay.getFullYear()}`;

    const expanded = window.ICSParser
      .expandEventsInRange(baseEvents, weekStart.getTime(), weekEnd.getTime())
      .filter(matchesSearch);

    maybeOpenPendingEvent(expanded, colorMap);

    const container = document.createElement('div');
    container.className = 'week-container';

    const header = document.createElement('div');
    header.className = 'week-header';
    header.appendChild(document.createElement('div')); // gutter corner

    const allDayRow = document.createElement('div');
    allDayRow.className = 'week-allday-row';
    const allDayLbl = document.createElement('div');
    allDayLbl.className = 'allday-label';
    allDayLbl.textContent = 'All day';
    allDayRow.appendChild(allDayLbl);

    const todayMs = startOfDay(new Date()).getTime();
    const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short' });

    for (let d = 0; d < 7; d++) {
      const colDate = new Date(weekStart);
      colDate.setDate(weekStart.getDate() + d);
      const dStart = colDate.getTime();
      const dEnd = dStart + 86400000;

      const head = document.createElement('div');
      head.className = 'week-day-head';
      if (dStart === todayMs) head.classList.add('today');

      const dName = document.createElement('div');
      dName.className = 'week-day-name';
      dName.textContent = dayFmt.format(colDate);

      const dNum = document.createElement('div');
      dNum.className = 'week-day-num';
      dNum.textContent = String(colDate.getDate());

      head.appendChild(dName);
      head.appendChild(dNum);
      header.appendChild(head);

      const adCell = document.createElement('div');
      adCell.className = 'allday-cell';
      const allDays = expanded.filter(
        (e) => (e.allDay || e.endMs - e.startMs >= 86400000) && e.endMs > dStart && e.startMs < dEnd
      );
      for (const ev of allDays) {
        const pill = document.createElement('div');
        pill.className = 'month-pill';
        pill.style.backgroundColor = colorMap[ev.calendarId] || '#6366f1';
        pill.textContent = ev.summary;
        pill.addEventListener('click', () => openEventModal(ev, colorMap[ev.calendarId]));
        adCell.appendChild(pill);
      }
      allDayRow.appendChild(adCell);
    }

    const scroll = document.createElement('div');
    scroll.className = 'week-scroll';

    const body = document.createElement('div');
    body.className = 'week-body';

    const gutter = document.createElement('div');
    gutter.className = 'time-gutter';
    for (let h = 0; h < 24; h++) {
      const slot = document.createElement('div');
      slot.className = 'time-slot-label';
      slot.textContent = h === 0 ? '' : `${String(h).padStart(2, '0')}:00`;
      gutter.appendChild(slot);
    }
    body.appendChild(gutter);

    for (let d = 0; d < 7; d++) {
      const colDate = new Date(weekStart);
      colDate.setDate(weekStart.getDate() + d);
      const dStart = colDate.getTime();
      const dEnd = dStart + 86400000;

      const col = document.createElement('div');
      col.className = 'week-col';

      const timed = expanded.filter(
        (e) => !e.allDay && e.endMs - e.startMs < 86400000 && e.endMs > dStart && e.startMs < dEnd
      );

      // Simple overlap grouping
      timed.sort((a, b) => a.startMs - b.startMs);
      const lanes = [];
      const placement = timed.map((ev) => {
        let laneIdx = lanes.findIndex((endMs) => endMs <= ev.startMs);
        if (laneIdx === -1) {
          laneIdx = lanes.length;
          lanes.push(ev.endMs);
        } else {
          lanes[laneIdx] = ev.endMs;
        }
        return { ev, laneIdx };
      });
      const totalLanes = Math.max(1, lanes.length);

      for (const { ev, laneIdx } of placement) {
        const clampedStart = Math.max(dStart, ev.startMs);
        const clampedEnd = Math.min(dEnd, ev.endMs);
        const startMin = (clampedStart - dStart) / 60000;
        const durMin = Math.max(22, (clampedEnd - clampedStart) / 60000);

        const topPx = (startMin / 60) * 48;
        const heightPx = (durMin / 60) * 48;
        const widthPct = 100 / totalLanes;

        const block = document.createElement('div');
        block.className = 'week-event';
        block.style.top = `${topPx}px`;
        block.style.height = `${heightPx}px`;
        block.style.left = `calc(${laneIdx * widthPct}% + 2px)`;
        block.style.width = `calc(${widthPct}% - 4px)`;
        block.style.zIndex = String(laneIdx + 1);
        block.style.backgroundColor = colorMap[ev.calendarId] || '#6366f1';

        const tEl = document.createElement('div');
        tEl.className = 'week-event-title';
        tEl.textContent = ev.summary;

        const subEl = document.createElement('div');
        subEl.className = 'week-event-time';
        subEl.textContent = `${formatTimeShort(ev.startMs)} – ${formatTimeShort(ev.endMs)}`;

        block.appendChild(tEl);
        if (heightPx >= 34) block.appendChild(subEl);
        block.addEventListener('click', () => openEventModal(ev, colorMap[ev.calendarId]));
        col.appendChild(block);
      }

      body.appendChild(col);
    }

    scroll.appendChild(body);
    container.appendChild(header);
    container.appendChild(allDayRow);
    container.appendChild(scroll);
    calendarMain.appendChild(container);

    // Scroll to 08:00
    requestAnimationFrame(() => {
      scroll.scrollTop = 8 * 48 - 24;
    });
  }

  function renderAgendaView(baseEvents, colorMap) {
    const rangeStart = new Date(cursorDate.getFullYear(), cursorDate.getMonth(), 1);
    const rangeEnd = new Date(cursorDate.getFullYear(), cursorDate.getMonth() + 6, 1);

    periodTitle.textContent = searchQuery
      ? `Search: "${searchQuery}"`
      : `${new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' }).format(rangeStart)} – ${new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' }).format(new Date(rangeEnd.getTime() - 86400000))}`;

    const expanded = window.ICSParser
      .expandEventsInRange(baseEvents, rangeStart.getTime(), rangeEnd.getTime())
      .filter(matchesSearch);

    maybeOpenPendingEvent(expanded, colorMap);

    const wrap = document.createElement('div');
    wrap.className = 'agenda-container';

    if (!expanded.length) {
      const hero = document.createElement('div');
      hero.className = 'empty-hero';
      const h2 = document.createElement('h2');
      h2.textContent = appState?.calendars?.length
        ? 'No events in this 6-month window'
        : 'Open an .ics file to view your schedule';
      const p = document.createElement('p');
      p.textContent = appState?.calendars?.length
        ? 'Try navigating across months or clearing your search filter.'
        : 'Drag & drop any .ics invite onto this tab, click "+ Open .ics", or click any .ics link on the web.';
      hero.appendChild(h2);
      hero.appendChild(p);
      wrap.appendChild(hero);
      calendarMain.appendChild(wrap);
      return;
    }

    const groups = new Map();
    for (const ev of expanded) {
      const d = startOfDay(new Date(ev.startMs));
      const key = d.getTime();
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(ev);
    }

    const dayTitleFmt = new Intl.DateTimeFormat(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric'
    });

    for (const [dayMs, items] of groups.entries()) {
      const grp = document.createElement('div');
      grp.className = 'agenda-day-group';

      const title = document.createElement('div');
      title.className = 'agenda-day-title';
      title.textContent = dayTitleFmt.format(new Date(dayMs));
      grp.appendChild(title);

      for (const ev of items) {
        const row = document.createElement('div');
        row.className = 'agenda-item';

        const time = document.createElement('div');
        time.className = 'agenda-time';
        time.textContent = ev.allDay
          ? 'All day'
          : `${formatTimeShort(ev.startMs)} – ${formatTimeShort(ev.endMs)}`;

        const dot = document.createElement('span');
        dot.className = 'agenda-dot';
        dot.style.backgroundColor = colorMap[ev.calendarId] || '#6366f1';

        const details = document.createElement('div');
        details.className = 'agenda-details';

        const sum = document.createElement('div');
        sum.className = 'agenda-summary';
        sum.textContent = ev.summary;
        details.appendChild(sum);

        if (ev.location || ev.organizer) {
          const sub = document.createElement('div');
          sub.className = 'agenda-sub';
          sub.textContent = [ev.location, ev.organizer ? `Organizer: ${ev.organizer.name}` : '']
            .filter(Boolean)
            .join(' • ');
          details.appendChild(sub);
        }

        row.appendChild(time);
        row.appendChild(dot);
        row.appendChild(details);
        row.addEventListener('click', () => openEventModal(ev, colorMap[ev.calendarId]));
        grp.appendChild(row);
      }

      wrap.appendChild(grp);
    }

    calendarMain.appendChild(wrap);
  }

  function maybeOpenPendingEvent(expanded, colorMap) {
    if (!pendingSelectInstanceId) return;
    const match = expanded.find((e) => e.instanceId === pendingSelectInstanceId);
    if (match) {
      pendingSelectInstanceId = null;
      openEventModal(match, colorMap[match.calendarId]);
    }
  }

  function addDetailRow(label, contentNodeOrText) {
    const row = document.createElement('div');
    row.className = 'detail-row';
    const lbl = document.createElement('div');
    lbl.className = 'detail-label';
    lbl.textContent = label;
    const val = document.createElement('div');
    val.className = 'detail-value';
    if (typeof contentNodeOrText === 'string') {
      val.textContent = contentNodeOrText;
    } else {
      val.appendChild(contentNodeOrText);
    }
    row.appendChild(lbl);
    row.appendChild(val);
    modalBody.appendChild(row);
  }

  function linkifyTextNode(text) {
    const frag = document.createDocumentFragment();
    const regex = /(https?:\/\/[^\s<>")]+)/gi;
    let lastIndex = 0;
    let m;
    while ((m = regex.exec(text)) !== null) {
      if (m.index > lastIndex) {
        frag.appendChild(document.createTextNode(text.slice(lastIndex, m.index)));
      }
      const a = document.createElement('a');
      a.href = m[1];
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = m[1];
      frag.appendChild(a);
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < text.length) {
      frag.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
    return frag;
  }

  function openEventModal(ev, color = '#6366f1') {
    activeModalEvent = ev;
    modalColorDot.style.backgroundColor = color;
    modalTitle.textContent = ev.summary;
    modalBody.textContent = '';

    addDetailRow('When', formatFullDateTime(ev) + (ev.tzid ? ` (${ev.tzid})` : ''));

    if (ev.rruleRaw) {
      addDetailRow('Repeats', ev.rruleRaw);
    }

    if (ev.meetingUrl) {
      const joinBtn = document.createElement('a');
      joinBtn.href = ev.meetingUrl;
      joinBtn.target = '_blank';
      joinBtn.rel = 'noopener noreferrer';
      joinBtn.className = 'btn btn-success';
      joinBtn.textContent = 'Join Video Meeting ↗';
      addDetailRow('Meeting', joinBtn);
    }

    if (ev.location) {
      const locWrap = document.createElement('div');
      locWrap.appendChild(linkifyTextNode(ev.location));
      if (!/^https?:\/\//i.test(ev.location.trim())) {
        const mapLink = document.createElement('a');
        mapLink.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ev.location)}`;
        mapLink.target = '_blank';
        mapLink.rel = 'noopener noreferrer';
        mapLink.style.marginLeft = '8px';
        mapLink.style.fontSize = '11.5px';
        mapLink.textContent = 'Map ↗';
        locWrap.appendChild(mapLink);
      }
      addDetailRow('Location', locWrap);
    }

    if (ev.organizer) {
      addDetailRow('Organizer', `${ev.organizer.name} (${ev.organizer.email})`);
    }

    if (ev.attendees && ev.attendees.length > 0) {
      const list = document.createElement('div');
      list.className = 'attendee-list';
      for (const att of ev.attendees) {
        const chip = document.createElement('span');
        chip.className = 'attendee-chip';
        const statusIcon =
          att.status === 'ACCEPTED' ? '✓ ' : att.status === 'DECLINED' ? '✗ ' : att.status === 'TENTATIVE' ? '? ' : '';
        chip.textContent = `${statusIcon}${att.name}`;
        chip.title = `${att.email} (${att.status})`;
        list.appendChild(chip);
      }
      addDetailRow('Attendees', list);
    }

    if (ev.description) {
      const descBox = document.createElement('div');
      descBox.className = 'detail-desc';
      descBox.appendChild(linkifyTextNode(ev.description));
      addDetailRow('Notes', descBox);
    }

    gcalLink.href = window.ICSParser.buildGoogleCalendarUrl(ev);
    outlookLink.href = window.ICSParser.buildOutlookWebUrl(ev);

    eventModal.hidden = false;
  }

  function renderCalendar() {
    calendarMain.textContent = '';
    const mondayStart = appState?.settings?.weekStartsOnMonday !== false;
    const { events: baseEvents, colorMap } = getVisibleBaseEvents();

    if (currentView === 'month') {
      renderMonthView(baseEvents, colorMap, mondayStart);
    } else if (currentView === 'week') {
      renderWeekView(baseEvents, colorMap, mondayStart);
    } else {
      renderAgendaView(baseEvents, colorMap);
    }
  }

  function renderAll() {
    renderSidebar();
    renderCalendar();
  }

  function setView(viewName) {
    currentView = viewName;
    for (const btn of document.querySelectorAll('.view-tab')) {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    }
    renderCalendar();
  }

  // Event bindings
  for (const btn of document.querySelectorAll('.view-tab')) {
    btn.addEventListener('click', () => setView(btn.dataset.view));
  }

  todayBtn.addEventListener('click', () => {
    cursorDate = startOfDay(new Date());
    renderCalendar();
  });

  prevBtn.addEventListener('click', () => {
    const d = new Date(cursorDate);
    if (currentView === 'week') d.setDate(d.getDate() - 7);
    else d.setMonth(d.getMonth() - 1);
    cursorDate = startOfDay(d);
    renderCalendar();
  });

  nextBtn.addEventListener('click', () => {
    const d = new Date(cursorDate);
    if (currentView === 'week') d.setDate(d.getDate() + 7);
    else d.setMonth(d.getMonth() + 1);
    cursorDate = startOfDay(d);
    renderCalendar();
  });

  searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value.trim();
    if (searchQuery && currentView !== 'agenda') {
      setView('agenda');
    } else {
      renderCalendar();
    }
  });

  importBtn.addEventListener('click', () => fileInput.click());
  sidebarDropZone.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    handleFiles(e.target.files);
    fileInput.value = '';
  });

  clearAllBtn.addEventListener('click', async () => {
    appState = await window.ICSStorage.clearAllCalendars();
    renderAll();
    showToast('Cleared loaded calendars');
  });

  mondayToggle.addEventListener('change', async () => {
    appState = await window.ICSStorage.updateSettings({ weekStartsOnMonday: mondayToggle.checked });
    renderCalendar();
  });

  interceptToggle.addEventListener('change', async () => {
    appState = await window.ICSStorage.updateSettings({ interceptIcsLinks: interceptToggle.checked });
    showToast(
      interceptToggle.checked
        ? 'Enabled opening .ics links in Calendar'
        : 'Disabled automatic .ics link interception'
    );
  });

  // Global drag & drop
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
      dragDepth++;
      globalDropOverlay.hidden = false;
    }
  });
  window.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
    }
  });
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) globalDropOverlay.hidden = true;
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    globalDropOverlay.hidden = true;
    if (e.dataTransfer?.files?.length) {
      handleFiles(e.dataTransfer.files);
    }
  });

  // Modal controls
  closeEventModalBtn.addEventListener('click', () => (eventModal.hidden = true));
  eventModal.addEventListener('click', (e) => {
    if (e.target === eventModal) eventModal.hidden = true;
  });
  downloadIcsBtn.addEventListener('click', () => {
    if (!activeModalEvent) return;
    const icsStr = window.ICSParser.eventToICS(activeModalEvent);
    const blob = new Blob([icsStr], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(activeModalEvent.summary || 'event').replace(/[^a-z0-9_-]+/gi, '_')}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  });

  pasteModalBtn.addEventListener('click', () => {
    pasteModal.hidden = false;
    icsUrlInput.focus();
  });
  closePasteModalBtn.addEventListener('click', () => (pasteModal.hidden = true));
  cancelPasteBtn.addEventListener('click', () => (pasteModal.hidden = true));
  pasteModal.addEventListener('click', (e) => {
    if (e.target === pasteModal) pasteModal.hidden = true;
  });

  fetchUrlBtn.addEventListener('click', async () => {
    const ok = await importFromUrl(icsUrlInput.value);
    if (ok) {
      icsUrlInput.value = '';
      pasteModal.hidden = true;
    }
  });

  importRawBtn.addEventListener('click', async () => {
    const raw = rawIcsInput.value.trim();
    if (!raw) return;
    try {
      const res = await window.ICSStorage.importICSText(raw, 'pasted-invite.ics');
      appState = res.state;
      if (res.focusMs) cursorDate = startOfDay(new Date(res.focusMs));
      rawIcsInput.value = '';
      pasteModal.hidden = true;
      showToast(`Imported ${res.calendar.events.length} event(s)`);
      renderAll();
    } catch (err) {
      showToast(err.message || 'Invalid ICS content', true);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      eventModal.hidden = true;
      pasteModal.hidden = true;
    }
  });

  // React to background imports while viewer tab is already open
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(async (changes, area) => {
      if (area === 'local' && changes[window.ICSStorage.STORAGE_KEY]) {
        appState = await window.ICSStorage.loadState();
        if (appState.lastFocusedTimestamp) {
          cursorDate = startOfDay(new Date(appState.lastFocusedTimestamp));
        }
        renderAll();
      }
    });
  }

  (async function init() {
    appState = await window.ICSStorage.loadState();
    const params = new URLSearchParams(window.location.search);
    const dateParam = Number(params.get('date'));
    const eventParam = params.get('event');
    const srcUrlParam = params.get('src');

    if (eventParam) pendingSelectInstanceId = eventParam;

    if (srcUrlParam) {
      await importFromUrl(srcUrlParam);
    } else if (dateParam && !Number.isNaN(dateParam)) {
      cursorDate = startOfDay(new Date(dateParam));
    } else if (appState.lastFocusedTimestamp) {
      cursorDate = startOfDay(new Date(appState.lastFocusedTimestamp));
    }

    renderAll();
  })();
})();
