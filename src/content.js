(function () {
  'use strict';

  const STORAGE_KEY = 'ics_opener_state_v1';
  let interceptEnabled = true;

  function syncSettings() {
    if (!chrome?.storage?.local) return;
    chrome.storage.local.get(STORAGE_KEY, (res) => {
      const st = res && res[STORAGE_KEY];
      if (st && st.settings && typeof st.settings.interceptIcsLinks === 'boolean') {
        interceptEnabled = st.settings.interceptIcsLinks;
      }
    });
  }

  syncSettings();
  if (chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[STORAGE_KEY]) {
        const next = changes[STORAGE_KEY].newValue;
        if (next?.settings && typeof next.settings.interceptIcsLinks === 'boolean') {
          interceptEnabled = next.settings.interceptIcsLinks;
        }
      }
    });
  }

  function isIcsHref(href, anchor) {
    if (!href) return false;
    if (/^webcals?:\/\//i.test(href)) return true;
    if (/^data:text\/calendar/i.test(href)) return true;
    const downloadAttr = (anchor?.getAttribute('download') || '').toLowerCase();
    if (downloadAttr.endsWith('.ics')) return true;
    try {
      const u = new URL(href, window.location.href);
      if (/\.ics$/i.test(u.pathname)) return true;
    } catch (_) {}
    return false;
  }

  function guessFileName(href, anchor) {
    const dl = anchor?.getAttribute('download');
    if (dl && dl.trim()) return dl.trim();
    try {
      const u = new URL(href, window.location.href);
      const base = decodeURIComponent(u.pathname.split('/').pop() || '');
      if (base) return base.endsWith('.ics') ? base : `${base}.ics`;
    } catch (_) {}
    return 'invite.ics';
  }

  // 1. Intercept clicks on .ics / webcal:// / data:text/calendar links
  document.addEventListener(
    'click',
    async (e) => {
      if (!interceptEnabled) return;
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!anchor) return;
      const rawHref = anchor.getAttribute('href');
      const fullHref = anchor.href || rawHref;
      if (!isIcsHref(fullHref, anchor)) return;

      e.preventDefault();
      e.stopPropagation();

      const fileName = guessFileName(fullHref, anchor);

      if (/^data:text\/calendar/i.test(fullHref)) {
        try {
          const commaIdx = fullHref.indexOf(',');
          const meta = fullHref.slice(0, commaIdx);
          const payload = fullHref.slice(commaIdx + 1);
          const text = /;base64/i.test(meta) ? atob(payload) : decodeURIComponent(payload);
          chrome.runtime.sendMessage({ type: 'OPEN_ICS_TEXT', text, fileName });
          return;
        } catch (_) {}
      }

      if (/^blob:/i.test(fullHref) || fullHref.startsWith(window.location.origin)) {
        try {
          const resp = await fetch(fullHref, { credentials: 'include' });
          if (resp.ok) {
            const text = await resp.text();
            if (text.includes('BEGIN:VCALENDAR')) {
              chrome.runtime.sendMessage({ type: 'OPEN_ICS_TEXT', text, fileName });
              return;
            }
          }
        } catch (_) {}
      }

      chrome.runtime.sendMessage({ type: 'OPEN_ICS_URL', url: fullHref });
    },
    true
  );

  // 2. Detect raw text/calendar or file:///*.ics documents opened directly in a tab
  function checkRawIcsDocument() {
    const isCalMime = document.contentType === 'text/calendar';
    const pre = document.body && document.body.querySelector('pre');
    const sampleText = (pre ? pre.textContent : document.body?.innerText || '').slice(0, 250).trim();
    if (!isCalMime && !sampleText.startsWith('BEGIN:VCALENDAR')) return;

    const fullText = pre ? pre.textContent : document.body.innerText;
    if (!fullText || !fullText.includes('BEGIN:VEVENT')) return;

    const bar = document.createElement('div');
    bar.style.cssText = [
      'position:fixed',
      'top:14px',
      'right:18px',
      'z-index:2147483647',
      'display:flex',
      'align-items:center',
      'gap:10px',
      'padding:10px 14px',
      'background:#1e293b',
      'color:#f8fafc',
      'border:1px solid #4f46e5',
      'border-radius:10px',
      'box-shadow:0 10px 30px rgba(0,0,0,0.45)',
      'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
      'font-size:13px'
    ].join(';');

    const label = document.createElement('span');
    label.textContent = '📅 iCalendar (.ics) detected';

    const btn = document.createElement('button');
    btn.textContent = 'Open in Calendar ↗';
    btn.style.cssText = [
      'background:#6366f1',
      'color:#fff',
      'border:none',
      'border-radius:6px',
      'padding:6px 11px',
      'font-weight:600',
      'font-size:12.5px',
      'cursor:pointer'
    ].join(';');

    btn.addEventListener('click', () => {
      const fileName = decodeURIComponent(window.location.pathname.split('/').pop() || 'calendar.ics');
      chrome.runtime.sendMessage({ type: 'OPEN_ICS_TEXT', text: fullText, fileName });
    });

    bar.appendChild(label);
    bar.appendChild(btn);
    document.body.appendChild(bar);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', checkRawIcsDocument);
  } else {
    checkRawIcsDocument();
  }
})();
