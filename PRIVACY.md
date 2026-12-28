# Privacy Policy — Meredian

**Effective Date:** 2026-12-23

Meredian is a local-first Windows desktop application designed for students. Your academic data stays on your device.

## Data We Store Locally
All application data is stored in your local Windows user data directory (`%APPDATA%\meredian`):
- **Account Profile (`users.json`):** Your name, school name, School Gmail address, and a salted `scrypt` password hash. Your plaintext password is never written to disk.
- **Workspace (`workspace.json`):** Your tasks, curriculum notes, LMS preferences, and permitted crawler domains.
- **Tide Vault (`vault.enc.json`):** Saved portal credentials encrypted with **AES-256-GCM** using a key derived from your Meredian master password via `scrypt`.
- **Browser Session (`persist:meredian-school-google`):** Standard Chromium cookies/session data for Study Passage so you stay signed in to School Gmail and your LMS.
- **Diagnostics (`logs/meredian.log`):** Local error logs for troubleshooting; no telemetry or analytics are transmitted externally.

## Network Activity
Meredian does not operate a cloud backend and does not collect, sell, or transmit your personal data to third parties. Network requests occur only when you:
1. Open external websites or school portals in **Study Passage** or enable **Automatic LMS Crawling** for permitted domains.
2. Check for application updates (when enabled in packaged builds).

## Your Control
You can export a JSON backup of your workspace, import a backup, rotate your master password (re-encrypting Tide Vault), or reset your workspace at any time in **Settings**.
