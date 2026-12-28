# Meredian for Windows and macOS

Repository and Windows releases are available at
https://github.com/vivaanbhagat21-netizen/Meridianforstudies

Student academic helm: centered on **School Gmail & Google Workspace for Education**, encrypted LMS vault, private study browser, deep focus with audio chimes and process sealing, and a task calendar with difficulty-based reminders and LMS/web crawling.

## Run on this laptop

```powershell
cd path\to\Meridianforstudies
npm install
npm run dev
```

The window opens automatically. Register with your **School Gmail**, then explore Helm, Study Passage, Deep Focus, Task Calendar, Tide Vault, and Settings.

## Test & type-check

```powershell
npm run typecheck
npm test
```

## Build a Windows app (.exe)

```powershell
npm run build
```

## Build for macOS

On a Mac with Node.js 22, run `npm ci` and `npm run build:mac`. The build produces
DMG and ZIP files for Apple Silicon and Intel in `release/`.

The app includes a macOS menu bar icon, native application menus, login launch,
focus controls, and native notifications. macOS requires a code-signed app for
notifications. Public distribution should use a Developer ID certificate and
Apple notarization. The release workflow can create an ad-hoc signed build when
those credentials are unavailable. Notification delivery on a real Mac still
needs verification.

Installer and portable `.exe` artifacts land in `release\`. The NSIS installer can add a desktop shortcut. In Settings, leave **Launch at Windows sign-in** enabled so the helm launches at login, or open it anytime with **Ctrl + Alt + M** / **Alt + Shift + M**.

## Features

- **School Gmail & Google Workspace**: Built-in compatibility with `@school.edu`, `@school.org`, `@student.*`, and `@gmail.com` accounts. Direct access to School Gmail, Google Classroom, Google Drive, and Google Calendar inside Study Passage.
- **Task Calendar & Academic Grading**: Month Grid and Chronological List views with a dedicated Undated Assignments drawer, safe chronological sorting, and assignment difficulty/rubric evaluation (Criterion A–D, IA, EE, TOK).
- **Universal Academic Webpage Crawler**: Inside Study Passage (and optionally every 30 minutes in the background), crawl assignments, coursework, and deadlines from permitted school portals (Google Classroom, Toddle, Canvas LMS, ManageBac, or custom school sites).
- **Deep Focus**: Pomodoro, custom Timer, and Stopwatch with synthesized Web Audio completion chimes and optional distraction-app sealing.
- **Tide Vault**: AES-256-GCM encrypted local storage (scrypt-derived key) for School Gmail, LMS, and portal credentials, with master password rotation and JSON workspace backup/import in Settings.
- **6 Curated Themes & UI Controls**: Abyss Current, Campus Daylight, Forest Chalkboard, Cobalt Dusk, Warm Sand, and Graphite Mono, plus UI Layout Density and Visual Ambiance controls.
