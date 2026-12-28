# Changelog

## 1.1.1 — Toddle Crawl Fixes

- Read Toddle assignment rows across Upcoming, Overdue, and No due date tabs.
- Preserve explicit years in due dates and handle undated assignments.
- Add an overdue calendar filter and bound unresponsive crawl operations.

## 1.1.0 — Interactive Tutorial, Auto-Launch & Release Build
- **Onboarding:** Replaced the passive video/slideshow tour with a 5-step interactive sandbox walkthrough covering Helm, Study Browser crawler, Deep Focus, Calendar, and Saved Logins.
- **Windows Integration:** Switched Startup auto-launch and Start Menu shortcut creation to native `shell.writeShortcutLink` with `AppUserModelId` stamping and portable `.exe` support; unpacked tray/toast icons (`asarUnpack`) and retained active toast references to prevent premature GC.
- **LMS Crawler:** Upgraded background SPA crawling retries, fixed numeric date regex escaping and mojibake, added numeric slash/dash date parsing, and expanded crawler unit tests.
- **Release Readiness:** Added `electron-updater` with GitHub Releases publishing (`vihaanbokil/Meredianwindowsv2`), bumped version to `1.1.0`, and removed the empty `backend/` directory.

## 1.0.0 — Release Readiness Hardening
- **Security:** Added strict IPC channel allowlists in `electron/preload.cjs`, fixed `isDomainPermitted` substring matching, moved `crawl:background` script execution to main-process trusted source, validated `setWindowOpenHandler` URLs, hardened production CSP, and replaced PowerShell hotkey spawning with native `globalShortcut`.
- **Reliability:** Added React `ErrorBoundary`, rotating file logging (`logs/meredian.log`), exact `.exe` matching for Deep Focus app sealing, master password rotation (with Tide Vault re-encryption), and JSON workspace backup import.
- **Cleanup & Docs:** Removed unused Revision Atelier dependencies/handlers, updated `README.md`, and added `PRIVACY.md`, `TERMS.md`, `LICENSE`, automated tests, and CI release workflow.
