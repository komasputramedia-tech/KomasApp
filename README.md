# Komas Kroma Studio

**Agentic by Komas Putra Nilai** — A unified creative media, wedding venue showcase, pricing calculator, and local QR toolkit built around the Komas Putra Nilai palette (Green, Royal Blue, White, and Gold Gradient) with full Dark & Light themes.

All QR generation, live webcam scanning, image file decoding, wedding hall browsing, and pricing calculations run fast in your browser, with optional server-side AI image generation and dynamic short links.

---

## Navigation & Page Flow

- **Main Directory (Front Page)**
  - Opens cleanly to the main body with **no top navigation menu**, allowing visitors or staff to choose directly between three destinations:
    1. **Wedding Hall Gallery**
    2. **Wedding Package Calculator**
    3. **Image Studio**
- **Isolated Navigation Bars**
  - **Wedding Mode** (*Wedding Hall Gallery* & *Wedding Package Calculator*): Top bar links only between the Gallery and Calculator, plus a **Main Directory** back button and direct **WhatsApp `019-3033 770`** button—keeping Image Studio and QR tools hidden from wedding guests/clients.
  - **Studio Mode** (*Image Studio*, *QR Generator*, *QR Reader*, & *Local Library*): Top bar displays only creative and QR studio tools plus a **Main Directory** back button—keeping wedding pages hidden.
  - **Footer-Only Settings**: **Settings & Config** is placed exclusively in the footer alongside the Light/Dark theme switch and copyright notice (`© 2026 Agentic by Komas Putra Nilai`).

---

## Features

- **Wedding Hall Gallery (*Dewan Besar Masjid Putra Nilai*)**
  - Hall showcase context for potential renters and couples (200–1,000 pax capacity, VIP Dome tables, Pelamin & PA inclusions, Putra Nilai location, and direct WhatsApp `019-3033 770` inquiry).
  - **Responsive 3-Column Bento Grid** sorted with the most important venue views first, featuring bottom gradient Malay captions, smooth hover zoom and elevation transitions, progressive lazy loading (`IntersectionObserver` + shimmer reveal), and full-size **Lightbox** navigation with keyboard support.
  - Category filter tabs: **Semua (38)**, **Dewan (11)**, **Pelamin (7)**, **Pintu Gerbang (2)**, **Katering (4)**, and **Majlis (14)**.
  - Live Google Photos shared album refresher (`/api/google-photos-album`) supporting `photos.app.goo.gl/...` links, plus a one-click **WordPress Bento Gallery HTML** generator ready to paste into a WordPress Custom HTML block.
- **Wedding Package Calculator (*Kalkulator Pakej Perkahwinan*)**
  - Real-time estimator for **200–1,000 pax** catering rates (`RM17`–`RM22` per pax), **8-hour (`RM4,800`) / 4-hour (`RM3,600`)** hall rental, overtime after 4pm (`RM600/hour`), Pelamin & Pintu Gerbang (`RM1,700`), PA System (`RM100`), and optional add-ons (**Emcee & Soundman** +`RM600`, **Photographer + Outdoor** +`RM950`).
  - Inline **Rate & Venue Editor** persisted locally in browser storage, optional **Nama Pemohon** & **Tarikh Cadangan Majlis** fields, editable WhatsApp quote preview, one-click **Salin Sebut Harga**, and direct dispatch always linked to **`019-3033 770`** (`https://wa.me/60193033770`).
  - Quick shortcut to browse the **Wedding Hall Gallery** before finalizing a package.
- **Image Studio (`1K` / `2K` / `4K`)**
  - Multi-endpoint server-side AI image generation (`gemini-nano-banana-3`, `gemini-3.1-flash-lite-image`, OpenAI, Hugging Face, or custom HTTP endpoints with automatic quota failover).
  - Upload and combine **multiple sample/reference images** with assigned roles for creative blending, inspect local artwork, export PNG/WebP, or send any image directly to the QR Generator as a center logo.
- **QR Code Generator (Full User Control)**
  - Payload builders for **URL**, **Plain Text**, **Wi-Fi**, **vCard**, **Email**, **Phone**, and **Geo** coordinates.
  - Custom data module shapes (`Square`, `Rounded`, `Dots`, `Diamond`—tuned for reliable dot scanning), finder eye styles (`Square`, `Rounded`, `Circle`), error correction (`L`, `M`, `Q`, `H`), output size (`256px`–`2048px`), quiet zone margin (`0`–`10` modules), and branded colors/gradients with optional destination captions and center logo overlays.
  - Built-in **Dynamic (`/r/slug`)** editable & trackable URL shortener (plus optional **Public `is.gd`** mode with record cleanup), real-time WCAG contrast check, local scannability self-test + Auto-Fix, URL-derived export filenames, and **PNG** + **Vector SVG** export.
- **QR Code Reader & Deep-Scan Inspector**
  - **Live Webcam Scanner**: Switch cameras, mirror feed, toggle torch/flashlight, center-crop guide, continuous vs pause-on-hit, inversion mode, and audio chime.
  - **Image File & Clipboard (`Ctrl+V`) Decoder**: Multi-pass **Auto-Deep Scan** recovery engineered for colored/branded and dot-styled QR codes (Color-Ink Distance extraction, Darkest-Channel & RGB channel separation, Dot-Gap Closing morphological pass, and Quiet-Zone padding), plus manual Rotate, Invert, Contrast, Brightness, and Binarize Threshold controls.
- **Local Library & Footer Settings**
  - **Local Library**: Persists saved QR codes, generated images, and scan history in `localStorage` with one-click **Edit**, **Reuse for URL**, **Duplicate**, and **Delete**.
  - **Settings & Config (Footer Link)**: Customize App Name, Logo (defaults to Komas Putra logo), and `.ico` Favicon; manage **Dynamic (`/r/slug`)** links with **Total Clicks, Unique Users, Single-Visit vs. Repeat Users**, and device/time activity (`data/short-links.json`); view Multi-AI endpoint status; **Export & Import JSON Backups**; and check/pull Git updates locally.

---

## What Needs to Be Installed

| Requirement | Purpose | Notes |
| :--- | :--- | :--- |
| **Node.js LTS (v20 or newer)** | Runs the local Express + Vite server and `npm` | Download from [nodejs.org](https://nodejs.org/) (keep **Add to PATH** checked on Windows) |
| **Modern Browser** | Renders Bento Gallery, QR Canvas/SVG, and local webcams | Chrome, Edge, Firefox, or Brave |
| **Gemini API Key *(Optional)*** | Required only for AI image generation (`1K`/`2K`/`4K`) | Gallery, Wedding Calculator, QR tools, and local image tools work with no API key |

---

## Quick Launch on Windows PC

1. Clone this repository or extract the downloaded project ZIP into its **own clean, separate folder** (do not extract over another existing project folder).
2. Open **`Kroma-Studio-Cookbook.html`** in any browser for the interactive visual setup guide.
3. Double-click **`launch-kroma-studio.bat`** inside the project root folder (next to `package.json` and `server.ts`).
   - Verifies folder contents and locates Node.js (even if terminal PATH has not refreshed yet).
   - Automatically runs `npm.cmd install` on first launch (with `--legacy-peer-deps` fallback if needed).
   - Creates `.env` from `.env.example` if missing.
   - Picks a free port (`5001`, or `5002`/`5003` if `5001` is busy) and opens it in your default browser.

> Keep the terminal window open while using Komas Kroma Studio. Press `Ctrl + C` in the terminal when you want to stop the server.

---

## Manual Setup (Windows, macOS, Linux)

```bash
# 1. Install dependencies (on Windows PowerShell, use npm.cmd if scripts are restricted)
npm install

# 2. Create local environment file (optional unless using AI image generation)
cp .env.example .env

# 3. Start development server on http://localhost:5001
npm run dev
```

### Production Build & Start

```bash
npm run build
NODE_ENV=production npm start
```

*(On Windows Command Prompt, run `set NODE_ENV=production && npm start`.)*

---

## Environment Variables (`.env`)

Copy `.env.example` to `.env` (`.env` is gitignored so keys are never pushed). Image Studio supports multiple AI image endpoints with automatic quota failover:

```env
# Local URL & Port
APP_URL="http://localhost:5001"
PORT=5001

# Optional public domain/tunnel URL used when generating trackable /r/slug links
# PUBLIC_SHORTLINK_BASE_URL="https://komas.my"

# Option 1: Google Gemini (Nano Banana 3 & Flash Image)
GEMINI_API_KEY="YOUR_PAID_GEMINI_API_KEY"

# Option 2: OpenAI or Any OpenAI-Compatible Endpoint (Together, Fireworks, LiteLLM, LocalAI)
OPENAI_API_KEY=""
OPENAI_BASE_URL="https://api.openai.com/v1"
OPENAI_IMAGE_MODEL="gpt-image-1"

# Option 3: Hugging Face Inference API
HF_API_TOKEN=""
HF_IMAGE_MODEL="black-forest-labs/FLUX.1-schnell"

# Option 4: Custom HTTP Image Endpoint (ComfyUI bridge, A1111, Replicate/Fal proxy)
CUSTOM_AI_IMAGE_URL=""
CUSTOM_AI_API_KEY=""
CUSTOM_AI_MODEL="custom-image"

# Option 5: Add any number of extra custom endpoints via JSON array
# AI_ENDPOINTS_JSON='[{"id":"flux","label":"My Flux","provider":"custom","url":"http://127.0.0.1:8188/generate","model":"flux-dev"}]'
```

---

## Custom Branding (App Name, Logo & `.ico`)

- **Live in the app:** Click **Settings & Config** in the footer → **01. App Name, Logo & Browser Icon (.ico)** to rename the app, upload a custom header logo, or upload an `.ico` / PNG / SVG browser tab icon immediately.
- **Permanent in code/Git:**
  - **Tab icon & default logo:** Replace `public/assets/aistudio/KomasPutra-300_db39d4ae.png` or update `DEFAULT_BRAND_LOGO_URL` in `src/utils/storage.ts` and `index.html`.
  - **Default title & meta:** Edit `index.html` (`<title>` and OpenGraph meta tags) and `DEFAULT_BRANDING.appName` in `src/utils/storage.ts`.

---

## Updating Your Local PC Folder

- **Git / VS Code:** First push or export updates from AI Studio to your GitHub repository, then open **Settings & Config** (in the footer) → **Update Your Local PC Folder** and click **Pull Latest Update** (or run `git pull --ff-only && npm.cmd install --legacy-peer-deps` in VS Code Terminal).
- **ZIP Download:** Export the latest ZIP from AI Studio and extract it over your project folder — `.env`, `data/short-links.json`, and your browser `localStorage` data remain preserved.

---

## Project Files

- `server.ts` — Express server + Vite dev middleware + `/api/generate-image` (multi-AI + failover), `/api/ai-endpoints`, `/api/google-photos-album` (Google Photos album extractor), `/api/short-links` + `/r/:slug` (dynamic editable short links & click analytics in `data/short-links.json`), `/api/shorten-url`, `/api/local-update/*`, & `/api/health`
- `src/components/HomeDirectoryPage.tsx` — Menu-free front page directory linking to Wedding Hall Gallery, Wedding Package Calculator, and Image Studio
- `src/components/HallGalleryPage.tsx` — *Dewan Besar Masjid Putra Nilai* Bento photo gallery with category tabs, important-first sorting, Malay captions, smooth hover zoom & lazy loading, lightbox, and WordPress Custom HTML generator
- `src/components/HallCalculatorPage.tsx` — Wedding hall & catering package calculator with editable rates, WhatsApp `019-3033 770` inquiry dispatch, and quote copy
- `src/components/TopBar.tsx` — Context-isolated top navigation (Wedding mode vs Studio mode) with Main Directory back button and Dark/Light toggle
- `src/components/ImageStudioPage.tsx` — Multi-endpoint 1K/2K/4K image generation, multi-image reference blending, & local image inspection
- `src/components/QrGeneratorPage.tsx` — Full-control QR encoder with destination captions, dynamic `/r/slug` & `is.gd` shorteners, in-place Library updates, & PNG/SVG export
- `src/components/QrReaderPage.tsx` — Webcam & image/clipboard QR decoder with multi-pass color-ink & dot-gap deep scan recovery
- `src/components/LibraryPage.tsx` — Local history manager with in-place Edit, Reuse for URL, Duplicate, and Delete
- `src/components/SettingsPage.tsx` — Footer-accessible branding customizer, Dynamic Short Link Manager & analytics, Multi-AI endpoint status, JSON Backup Export/Import, & Local PC Update/Launcher tools
- `launch-kroma-studio.bat` — One-click Windows PC launcher
- `Kroma-Studio-Cookbook.html` — Standalone offline PC installation cookbook

---

## Troubleshooting

- **Do not mix folders:** Extract Komas Kroma Studio into its own empty folder. Mixing it into another project folder causes package conflicts (`drizzle-kit`, `recharts`, etc.) and starts the wrong server.
- **PowerShell says `npm.ps1 cannot be loaded`:** Run `npm.cmd` instead of `npm` (e.g. `npm.cmd install --legacy-peer-deps` and `npm.cmd run dev`), use Command Prompt (`cmd`), or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.
- **PowerShell says `npm is not recognized` after installing Node.js:** Open a new terminal window or refresh PATH in PowerShell:
  ```powershell
  $env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")
  ```
- **`npm install` reports `ERESOLVE` or `'tsx' is not recognized`:** Run `npm.cmd install --legacy-peer-deps` (handled automatically by `launch-kroma-studio.bat`), then run `npm.cmd run dev`.
- **Port 5001 already in use:** Stop the other server using port `5001`, or let `launch-kroma-studio.bat` auto-switch to port `5002` (`set PORT=5002 && npm.cmd run dev`).
- **Camera permission blocked:** Always open the app via `http://localhost:5001` (not `file://` or a non-HTTPS LAN IP), as browsers restrict webcam access on insecure origins.
- **AI image generation returns key/quota error:** Ensure `GEMINI_API_KEY` in `.env` is a valid billing-enabled key for `gemini-nano-banana-3`.
