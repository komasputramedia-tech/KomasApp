# Komas Kroma Studio

**Agentic by Komas Putra Nilai** — The **Main Front & Plug-and-Play Hub** uniting customer-facing venue tools, creative media & QR utilities, **Office Paperwork Helper** (Operations & Finance), a **Directory CMS**, and a modular **Plugin Architecture (`src/plugins/`)** backed by **1 Central Firebase Firestore Database** and **Local PC SQLite** offline storage.

> **Building a new plugin or app?** Read the dedicated **[Plugin Developer Cookbook (`PLUGIN_COOKBOOK.md`)](./PLUGIN_COOKBOOK.md)** for the folder contract, AI Studio prompt template, Central DB SDK, and deployment steps.

---

## Architecture Overview

- **Main Directory (`#home`) — Unified Front Page**
  - Clean, menu-free front page displaying cards managed by **Main Directory CMS** (`Settings & Config → Section 00`).
  - Supports **4 built-in core suites** plus unlimited **add-on cards**:
    - **Native Plugins** dropped into `src/plugins/` (`#plugin/<id>`)
    - **Embedded AI Studio Apps** (`iframe` hosted inside Komas Kroma Studio with a `← Main Directory` header)
    - **External App Links** (open in a new tab)
    - **Single-File HTML Widgets** (uploaded/pasted `.html` apps rendered inside Studio)
  - Supports **Audience Visibility** (`public`, `staff`, `admin`), drag-free Up/Down reordering, Show/Hide toggles, and custom covers.

- **1 Central Cloud Database + Local PC SQLite Hybrid Sync**
  - **Central Cloud (Firebase Firestore):** Database `ai-studio-komaskromastudio-597d253b-11bb-4e5f-ba04-7e0359e32acb` stores Directory CMS cards (`/directory_cards`), shared plugin data (`/plugin_records`), and Office Operations & Finance records (`/users`, `/settings`, `/receipts`, `/statements`, `/vending`, `/products`, `/archives`, `/audit_logs`).
  - **Local PC Offline (SQLite):**
    - `data/plugins.db` stores Directory CMS cards and Plugin Records locally on your PC (with browser `localStorage` cache fallback).
    - `data/workspace.db` stores full Office Operations & Finance records locally with salted scrypt auth and one-click **Push / Pull Cloud Sync** via Firebase when online.

---

## Core Suites

1. **Wedding Hall Gallery (*Dewan Besar Masjid Putra Nilai*)**
   - Responsive 3-column Bento gallery of 38 real venue photos, category filters (`Semua`, `Dewan`, `Pelamin`, `Pintu Gerbang`, `Katering`, `Majlis`), keyboard-accessible Lightbox, Google Photos album extractor (`/api/google-photos-album`), and WordPress Bento HTML export.
2. **Wedding Package Calculator (*Kalkulator Pakej Perkahwinan*)**
   - Real-time estimator for 200–1,000 pax catering, 4-hour / 8-hour hall duration, overtime, Pelamin & PA inclusions, optional Emcee/Photographer add-ons, inline Rate Editor, and WhatsApp (`019-3033 770`) quote dispatch.
3. **Image & QR Studio (`1K` / `2K` / `4K`)**
   - Multi-endpoint AI image generation (`gemini-nano-banana-3`, `gemini-3.1-flash-lite-image`, OpenAI, Hugging Face, or custom endpoints with automatic quota failover) + reference photo blending.
   - Branded QR Generator (URL, Text, Wi-Fi, vCard, Email, Phone, Geo; custom shapes/eyes/gradients/logos; dynamic `/r/slug` trackable short links & PNG/SVG export) + Webcam & Multi-Pass Deep-Scan QR Reader + Local Library.
4. **Office Paperwork Helper (`#operations`) — Operations & Finance**
   - Role-based (RBAC & RACI) back-office workspace supporting both **Online Central Firestore** (Google Sign-In) and **Local PC SQLite** (`data/workspace.db`) with Cloud Push/Pull Sync across PCs.
   - **Supplier Receipts:** AI OCR & catalog SKU mapping.
   - **Bank Statements & Match Payments:** PDF/CSV parsing and reconciliation.
   - **Vending Sales & Stock Ledger:** CSV telemetry, opening/physical stock tracking, and monthly P&L / KPI PDF & Excel reports.
5. **Settings & Config (`#settings`)**
   - **00. Main Directory CMS & Plugins:** Add, edit, reorder, hide, visibility-gate, and sync Main Directory cards + copy the AI Studio Plugin Prompt.
   - **01. Branding:** Live App Name, Header Logo, and `.ico`/PNG/SVG Favicon.
   - **02. Dynamic Short Links (`/r/slug`):** Editable targets, slugs, pause/resume, and click/unique-visitor analytics (`data/short-links.json`).
   - **03. Multi-AI Endpoint Status & JSON Backups:** Inspect configured `.env` / Secrets providers and export/import local Studio backups.
   - **04. Local PC Launcher & Git Updater:** Download `.bat` launcher / setup cookbook and check or pull Git updates on `localhost`.

---

## Requirements & Quick Launch on Windows PC

| Requirement | Purpose | Notes |
| :--- | :--- | :--- |
| **Node.js LTS (v22.5+ recommended)** | Runs Express + Vite + built-in `node:sqlite` | Check **Add to PATH** during install ([nodejs.org](https://nodejs.org/)) |
| **Modern Browser** | Renders UI, QR Canvas/SVG, webcam scanner | Chrome, Edge, Firefox, or Brave |
| **Gemini API Key *(Optional)*** | AI Image Studio & AI Receipt/Statement OCR | Directory, Gallery, Calculator, QR tools & manual/CSV Operations work offline without a key |

### One-Click Windows PC Launch
1. Extract or clone into its **own clean folder** (never mix with another project).
2. Open **`Kroma-Studio-Cookbook.html`** for visual PC setup steps, or **`PLUGIN_COOKBOOK.md`** to develop plugins.
3. Double-click **`launch-kroma-studio.bat`** (next to `package.json` and `server.ts`).
   - Auto-detects Node.js, installs dependencies on first run, creates `.env` from `.env.example`, chooses a free port (`5001`+), and opens the browser.
4. To stop and turn off a server running on port `5002`, double-click **`stop-server-5002.bat`**.

### Manual Setup (Windows, macOS, Linux)

```bash
npm install
cp .env.example .env
npm run dev
```

### Production Build, Tests & Start

```bash
# Run unit tests
npx --yes tsx --test src/plugins/directoryCmsLogic.test.ts src/services/authError.test.ts

# TypeScript check + production build
npm run lint
npm run build

# Start production server
NODE_ENV=production npm start
```

*(On Windows Command Prompt, run `set NODE_ENV=production && npm start`.)*

---

## Environment Variables (`.env`)

Copy `.env.example` to `.env` (never commit `.env`):

```env
APP_URL="http://localhost:5001"
PORT=5001
# PUBLIC_SHORTLINK_BASE_URL="https://komas.my"

# AI Providers (Optional — automatic failover)
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
# OPENAI_API_KEY=""
# HF_API_TOKEN=""
# CUSTOM_AI_IMAGE_URL=""
```

---

## Key Project Structure

```text
├── server.ts                        # Express + Vite server, AI routes, /r/:slug, Local SQLite APIs
├── firebase-applet-config.json      # Central Firebase project & Firestore DB configuration
├── firebase-blueprint.json          # Schema blueprint for Central Firestore collections
├── firestore.rules                  # Hardened Firestore security rules (Master Ruleset)
├── PLUGIN_COOKBOOK.md               # Dedicated guide: develop, build & deploy plugins
├── launch-kroma-studio.bat          # Windows one-click PC launcher
├── stop-server-5002.bat             # Windows script to stop & turn off server on port 5002
├── data/                            # Local PC persistent files (plugins.db, workspace.db, short-links.json)
└── src/
    ├── App.tsx                      # Main router (#home, built-in suites, #plugin/<id>, #operations)
    ├── plugins/
    │   ├── types.ts                 # Plugin & Directory CMS TypeScript contracts
    │   ├── registry.ts              # Central manifest registering built-in & custom native plugins
    │   ├── directoryCmsLogic.ts     # Pure card merge/order/visibility/validation logic (+ unit tests)
    │   ├── directoryCmsService.ts   # Hybrid CMS persistence (Local SQLite <-> Central Firestore)
    │   ├── pluginDataService.ts     # Scoped Central DB SDK for all plugins
    │   └── _template/SamplePlugin.tsx # Copy-paste starter plugin template
    ├── server/
    │   ├── pluginStore.ts           # Local SQLite store (data/plugins.db) for CMS & plugins
    │   ├── localDb.ts               # Local SQLite store (data/workspace.db) for Operations & Finance
    │   └── localRoutes.ts           # Authenticated Local SQLite routes for Operations & Finance
    └── components/
        ├── HomeDirectoryPage.tsx    # Dynamic Main Directory grid
        ├── DirectoryCmsSection.tsx  # CMS card builder & Central DB sync controls
        ├── PluginViewerPage.tsx     # Host frame for native plugins, embedded URLs & HTML widgets
        ├── OperationsWorkspace.tsx  # Office Paperwork Helper (Cloud & Local SQLite)
        └── ...                      # HallGalleryPage, HallCalculatorPage, ImageStudioPage, Qr*, SettingsPage
```
