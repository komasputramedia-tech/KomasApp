# Komas Kroma Studio — Plugin Developer Cookbook

**Komas Kroma Studio** is the **Main Front** for all applications. Instead of managing separate disconnected websites or databases, every new tool you build in AI Studio can plug into the **Main Directory** and share **1 Central Database** (syncing between **Local PC SQLite** and **Online Firebase Firestore**).

---

## 1. Architecture at a Glance

```text
Main Directory Front Page (#home)
 ├── Built-in Core Suites (Wedding Gallery, Wedding Calculator, Image & QR Studio, Operations & Finance)
 ├── Directory CMS (Settings & Config → Section 00)
 │    ├── 1. Native Plugins         → src/plugins/<plugin-id>/  (#plugin/<id>)
 │    ├── 2. Embedded AI Studio URL → Opens another app inside Komas Kroma Studio iframe
 │    ├── 3. External App Link      → Opens deployed app in a new tab
 │    └── 4. Single-File HTML App   → Runs uploaded .html widget directly inside Studio
 └── 1 Central Storage Layer
      ├── Online / Team Sync        → Firebase Firestore (directory_cards, plugin_records, operations collections)
      └── Local PC Offline          → Embedded SQLite (data/plugins.db & data/workspace.db) + browser cache
```

---

## 2. Quickest Ways to Insert a New App

Choose the workflow that matches what you built:

| Method | Best For | Code Changes Needed? | Shared Login & Central DB? |
| :--- | :--- | :--- | :--- |
| **A. Native Plugin (`src/plugins/`)** | Full React apps built in AI Studio that share theme, login, and Central DB | Drop folder + add 1 entry in `src/plugins/registry.ts` | Yes (native `storage` SDK + Google Auth + Local SQLite) |
| **B. Embedded URL (`iframe-url`)** | Separate deployed AI Studio apps you want framed inside Studio | **None** — add via **Directory CMS** | Separate app URL (can point to same Firebase project) |
| **C. External Link (`external-url`)** | Apps that use webcam, popups, or their own Google Sign-In | **None** — add via **Directory CMS** | Separate tab |
| **D. Single-File HTML (`html-widget`)** | Standalone `.html` calculators, forms, or mini tools | **None** — upload `.html` in **Directory CMS** | Runs sandboxed inside Studio |

---

## 3. AI Studio Prompt Template (Use This When Starting a New Plugin Project)

Copy and paste this instruction into AI Studio whenever you start building a **new app** that you plan to plug into Komas Kroma Studio:

```text
Build this application as a modular React + TypeScript plugin compatible with Komas Kroma Studio:

1. Create a clean root component (for example `MyPluginApp.tsx`) that accepts `PluginComponentProps`:
   - `pluginId: string`
   - `card: DirectoryCardConfig`
   - `branding: StudioBranding`
   - `theme: 'dark' | 'light'`
   - `onToggleTheme: () => void`
   - `onBackToDirectory: () => void`
   - `storage: PluginStorageClient` (with `listRecords(limit)`, `saveRecord({ recordKey, title, payload, visibility })`, and `deleteRecord(id)`)
2. Use Tailwind CSS classes (`dark:...` variants supported) and responsive mobile-first layouts (`min-w-0`, no horizontal overflow on 390px screens).
3. Store all persistent data strictly through `storage.listRecords`, `storage.saveRecord`, and `storage.deleteRecord` (keeping `payload` as a clean plain object, under 100 keys and without base64 blobs) so it automatically works offline on Local PC SQLite AND syncs with Central Firestore DB without changing `firestore.rules`.
4. Keep all business logic pure and decoupled in a `*Logic.ts` file with `node:test` unit tests.
```

---

## 4. Step-by-Step: Developing a Native Plugin (`src/plugins/`)

### Step 1 — Copy the Starter Template
1. Copy `src/plugins/_template/SamplePlugin.tsx` into a new folder, e.g.:
   ```text
   src/plugins/loyalty-crm/
    ├── LoyaltyCrmPlugin.tsx
    ├── loyaltyLogic.ts
    └── loyaltyLogic.test.ts
   ```
2. Keep your root component accepting `PluginComponentProps` from `../types`.

### Step 2 — Use the Central DB + Local PC SDK (`storage`)
Every native plugin automatically receives `storage: PluginStorageClient`:

```ts
// Load records for this plugin (Central Firestore if signed in, else Local PC SQLite)
const records = await storage.listRecords<{ points: number; phone: string }>(100);

// Create or update a record by recordKey
await storage.saveRecord({
  recordKey: 'member-0193033770',
  title: 'Ali Bin Abu',
  payload: { points: 120, phone: '0193033770' },
  visibility: 'team', // 'private' | 'team' | 'public'
});

// Delete a record
await storage.deleteRecord(recordId);
```

**Why this matters:**
- **No `firestore.rules` edits needed:** All native plugins automatically read/write `/plugin_records/{recordId}` scoped by `pluginId`, validated and protected by existing Firestore rules.
- **Works Offline on Local PC:** When running offline on a PC, records automatically persist in `data/plugins.db` (SQLite) and browser cache.
- **Keep records compact:** Firestore enforces a **1 MB** document limit and shares **50k reads / 40k writes / 50k updates per day** across apps—store URLs or compact structured fields, never large raw images inside `payload`.

### Step 3 — Register Your Plugin in `src/plugins/registry.ts`
Open `src/plugins/registry.ts`, import your component, and add its manifest to `CUSTOM_NATIVE_PLUGINS`:

```ts
import { LoyaltyCrmPlugin } from './loyalty-crm/LoyaltyCrmPlugin';

export const CUSTOM_NATIVE_PLUGINS: NativePluginEntry[] = [
  {
    id: 'loyalty-crm',
    title: 'Loyalty CRM',
    badge: '05 · Customer Rewards',
    description: 'Track customer points, redemption history, and WhatsApp outreach.',
    footerLabel: 'Central DB · Team',
    ctaLabel: 'Open CRM',
    accent: 'indigo', // 'emerald' | 'amber' | 'sky' | 'indigo' | 'rose'
    icon: 'database', // 'images' | 'calculator' | 'sparkles' | 'package' | 'blocks' | 'globe' | 'filecode' | 'database' | 'wrench'
    visibility: 'staff', // 'public' | 'staff' | 'admin'
    defaultOrder: 50,
    builtin: false,
    component: LoyaltyCrmPlugin,
  },
];
```

### Step 4 — Test Locally Before Building
```bash
# Run unit tests (including your plugin's *Logic.test.ts)
npx --yes tsx --test src/plugins/**/*.test.ts

# TypeScript check + production bundle check
npm run lint
npm run build
```

---

## 5. Adding & Managing Cards via Directory CMS (No-Code)

Once your app is registered (or hosted at an AI Studio URL, or saved as a `.html` file):

1. Open **Settings & Config** (footer link, or **Manage Apps (CMS)** button on the Main Directory).
2. In **Section 00 · Main Directory CMS**, click **Add App Card**.
3. Choose the launch mode:
   - **Embedded AI Studio App (iframe):** Paste `https://...run.app` (renders inside Studio with a `← Main Directory` top bar and `Open in New Tab` fallback).
   - **External App Link (New Tab):** Opens the external app in a new browser tab.
   - **Single-File HTML Widget:** Paste HTML or click **Load .html File**.
   - **Native Plugin (`src/plugins/`):** Enter the `id` you added to `src/plugins/registry.ts`.
4. Choose **Audience Visibility**:
   - `public` — Visible to everyone visiting the Main Directory.
   - `staff` — Visible when signed in with Google (or on Local PC `localhost`).
   - `admin` — Visible to Admins/Super Admins (or on Local PC `localhost`).
5. Click **Create Directory Card**.

---

## 6. Syncing Between Local PC & Online Firebase (Central DB)

### A. Directory CMS & Plugin Cards Sync
- On your **Local PC**, cards save immediately to `data/plugins.db` (SQLite).
- When connected to the internet, click **Connect Google for Central DB Sync** in **Settings & Config → Section 00**, then:
  - **Push Local → Central DB** to publish your PC's card layout and custom widgets to Firestore (`directory_cards`).
  - **Pull Central DB → Local PC** on another computer to download the latest directory cards onto that PC.

### B. Office Operations & Finance Sync (`#operations`)
- Office Paperwork Helper uses `data/workspace.db` (SQLite) offline on Local PC and **Central Firestore** (`receipts`, `statements`, `vending`, `products`, `archives`, `settings`, `users`, `audit_logs`) online.
- In **Local SQLite Mode → Settings & Access → Backup & Sync**, use **Cloud Sync Across PCs** (**Push Local → Cloud** / **Pull Cloud → Local**) to move financial records safely between PCs.

### C. Important Rule for Multi-App Central DB
- **Keep Komas Kroma Studio as the Master Rules Owner:** Only deploy `firestore.rules` from this hub project (`firebase-blueprint.json` + `firestore.rules`) so separate apps never accidentally overwrite Operations & Finance rules.
- If a future plugin needs its own dedicated high-volume Firestore collection instead of `/plugin_records`, add its entity to `firebase-blueprint.json`, add Eight-Pillars rules to `firestore.rules`, and deploy rules from here.

---

## 7. Building & Deploying Updates

1. **Test & Build in Workspace:**
   ```bash
   npx --yes tsx --test src/plugins/directoryCmsLogic.test.ts src/services/authError.test.ts
   npm run lint
   npm run build
   ```
2. **Update Local Windows PC:**
   - Push changes from AI Studio to GitHub, then open **Settings & Config → Update Your Local PC Folder** and click **Pull Latest Update** (or run `git pull --ff-only && npm.cmd install --legacy-peer-deps`).
   - Or extract the downloaded AI Studio ZIP over your folder (your `.env` and `data/` folder stay intact).
3. **Run on PC:**
   - Double-click **`launch-kroma-studio.bat`** (auto-starts Express + SQLite + Vite on port `5001` or next free port).
