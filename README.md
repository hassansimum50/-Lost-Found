# BAUST Lost & Found

An offline Windows desktop application for managing a central Lost & Found desk at BAUST. Built with Electron and plain JavaScript, HTML, CSS, and JSON.

## Download

Download the latest installer, source archive, and user guide from the [GitHub Releases page](https://github.com/hassansimum50/-Lost-Found/releases).

- **Version:** 1.1.0
- **Platform:** Windows 10 or Windows 11, 64-bit
- **Installer:** `BAUST-Lost-Found-Setup-1.1.0.exe`
- **Source:** `BAUST-Lost-Found-Source-1.1.0.zip`
- **User guide:** `BAUST-Lost-Found-User-Guide-1.1.0.html`

The installer is not code-signed because no signing certificate is configured. Windows SmartScreen may display a warning for an unsigned application.

## Features

### Guest request portal

- Submit lost or found requests without an administrator PIN.
- Provide required reporter or finder contact details and up to three item photos.
- Receive an `RQ-YYYY-0001` request number for follow-up.
- Guest access is isolated from administrator records and actions at the Electron IPC layer.

### Administrator desk

- Review, approve, or reject guest requests.
- Approved requests become normal active item records with transferred photos.
- Record and edit lost and found items.
- Search and filter items by type, category, location, and status.
- Compare and manually link possible lost/found matches.

### Claims and verified handovers

- Record multiple pending claims for a found item.
- Require claimant phone details and a claimant ID photo.
- Approve one claim and automatically reject competing pending claims.
- Delete ID photos for rejected or unsuccessful claims.
- Retain ID photos only for verified, completed handovers.
- Preserve verification and handover notes.

### Records, reports, and safety

- Automatically archive eligible open items after 30 days.
- Exclude matched items and items with active claims from archiving.
- Show archive reminders seven days before eligibility.
- Create daily automatic backups and retain seven recent automatic backups.
- Create manual backups, restore backups, and reset data with a safety backup.
- Print reports, save PDF reports, and export structured JSON records.
- Manage categories and campus locations.
- Optionally load or remove demo data.

## Security and privacy

- Administrator PIN uses a salted scrypt hash with timing-safe verification.
- The PIN contains 4 to 6 digits and is created on first launch.
- Guest mode can submit requests but cannot read or modify desk records.
- Records, photos, security data, and backups remain local.
- Data is stored under `%APPDATA%\BAUST Lost & Found\data`.

The administrator PIN protects the interface but is not full-disk encryption. Secure the Windows account and local storage appropriately.

## Development

### Requirements

- Node.js 22 or newer
- npm
- Windows for building the NSIS installer

### Setup

```bash
npm install
npm start
```

### Checks and build

```bash
npm test
npm run dist
```

The Windows installer is generated in the `release` directory.

## Project structure

```text
electron/                 Main process, persistence, security, IPC, and backups
renderer/                 Interface, styles, preview bridge, and bundled PDF libraries
tests/                    Store and workflow tests
user-guide/index.html     Printable user guide
package.json              Scripts, dependencies, and Electron Builder configuration
package-lock.json         Reproducible dependency lockfile
```

## Release status

Version 1.1.0 adds the guest request portal, administrator request review, IPC access isolation, photo transfer on approval, updated JSON exports, and revised documentation. JavaScript syntax checks and installer packaging completed successfully. Comprehensive regression and guest-workflow testing remain pending.

## Project note

This is an independent BAUST Project 2100 student project. It uses a generic application logo and is not an official BAUST system or crest.
