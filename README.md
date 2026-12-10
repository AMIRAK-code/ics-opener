# ICS Opener & Calendar (Chrome Extension)

A fast, zero-dependency Manifest V3 Chrome extension to open `.ics` (iCalendar) files and inspect schedules in an interactive **Month**, **Week**, and **Agenda** calendar.

## Features
- **Instant `.ics` Opener**: Drag & drop one or multiple `.ics` files onto the toolbar popup or full calendar tab, pick local files, paste raw `BEGIN:VCALENDAR` text, or load from a URL / `webcal://` link.
- **Web `.ics` Link & File Detection**:
  - Clicking `.ics` or `webcal://` links on web pages opens them directly in the Calendar viewer (can be toggled in the sidebar).
  - Right-click any `.ics` link → **Open .ics link in ICS Calendar**.
  - Viewing a raw `text/calendar` or `file:///*.ics` page shows a floating **Open in Calendar ↗** button.
- **Full Calendar Views**:
  - **Toolbar Mini-Calendar (`popup.html`)**: Fast monthly overview, day event dots, and day agenda.
  - **Full Calendar App (`viewer.html`)**: Month grid, 24-hour Week time-grid with overlap layout, 6-month Agenda view, and live search.
- **RFC 5545 Support**: Line unfolding, IANA & Windows `TZID` timezone conversion (Outlook compatible), `VALARM`-safe parsing, all-day events, `RRULE` recurrence (`DAILY`, `WEEKLY` + `BYDAY`, `MONTHLY`, `YEARLY`, `COUNT`, `UNTIL`, `EXDATE`), attendees/organizers, automatic Zoom/Meet/Teams join button, and 1-click export to **Google Calendar**, **Outlook Web**, or `.ics`.

## Install in Chrome
1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this `ics-opener` folder.
4. *(Optional)* In the extension's **Details** page on `chrome://extensions`, enable **Allow access to file URLs** to also detect `file:///*.ics` files opened directly in Chrome.
