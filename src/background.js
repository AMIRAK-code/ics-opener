/* global importScripts, ICSStorage */
importScripts('/src/ics-parser.js', '/src/storage.js');

const MENU_OPEN_LINK = 'ics-open-link';
const MENU_OPEN_SELECTION = 'ics-open-selection';

function setupContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_OPEN_LINK,
      title: 'Open .ics link in ICS Calendar',
      contexts: ['link']
    });
    chrome.contextMenus.create({
      id: MENU_OPEN_SELECTION,
      title: 'Import selected ICS text into Calendar',
      contexts: ['selection']
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  setupContextMenus();
});

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId === MENU_OPEN_LINK && info.linkUrl) {
    const viewerUrl = new URL(chrome.runtime.getURL('src/viewer.html'));
    viewerUrl.searchParams.set('src', info.linkUrl);
    chrome.tabs.create({ url: viewerUrl.toString() });
  } else if (info.menuItemId === MENU_OPEN_SELECTION && info.selectionText) {
    try {
      const res = await ICSStorage.importICSText(info.selectionText, 'selection.ics');
      const viewerUrl = new URL(chrome.runtime.getURL('src/viewer.html'));
      if (res.focusMs) viewerUrl.searchParams.set('date', String(res.focusMs));
      chrome.tabs.create({ url: viewerUrl.toString() });
    } catch (_) {
      // Open viewer anyway if parsing failed so user can inspect/paste
      chrome.tabs.create({ url: chrome.runtime.getURL('src/viewer.html') });
    }
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;

  if (msg.type === 'OPEN_ICS_TEXT' && msg.text) {
    ICSStorage.importICSText(msg.text, msg.fileName || 'web-invite.ics')
      .then((res) => {
        const viewerUrl = new URL(chrome.runtime.getURL('src/viewer.html'));
        if (res.focusMs) viewerUrl.searchParams.set('date', String(res.focusMs));
        chrome.tabs.create({ url: viewerUrl.toString() });
        sendResponse({ ok: true, count: res.calendar.events.length });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: err.message });
      });
    return true;
  }

  if (msg.type === 'OPEN_ICS_URL' && msg.url) {
    const viewerUrl = new URL(chrome.runtime.getURL('src/viewer.html'));
    viewerUrl.searchParams.set('src', msg.url);
    chrome.tabs.create({ url: viewerUrl.toString() });
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
