export const WINDOWS_BAT_LAUNCHER = `@echo off
setlocal enabledelayedexpansion
title Komas Kroma Studio - Local PC Launcher
cd /d "%~dp0"

echo ============================================================
echo   Komas Kroma Studio - Local PC Launcher
echo   Agentic by Komas Putra Nilai
echo ============================================================
echo.

:: 1. Verify launcher is inside a clean Komas Kroma Studio folder
if not exist "package.json" (
    echo [!] package.json was not found in this folder:
    echo     %cd%
    echo.
    echo Put launch-kroma-studio.bat inside the extracted Komas Kroma Studio folder
    echo ^(next to package.json and server.ts^), in its own separate folder.
    pause
    exit /b 1
)
if not exist "server.ts" (
    echo [!] server.ts was not found in this folder.
    echo     Make sure you extracted the full Komas Kroma Studio project into a clean folder.
    pause
    exit /b 1
)

:: 2. Locate Node.js (and auto-add default Windows install folders to PATH if needed)
where node >nul 2>&1
if !errorlevel! neq 0 (
    if exist "%ProgramFiles%\\nodejs\\node.exe" set "PATH=%ProgramFiles%\\nodejs;%PATH%"
)
where node >nul 2>&1
if !errorlevel! neq 0 (
    if exist "%LocalAppData%\\Programs\\nodejs\\node.exe" set "PATH=%LocalAppData%\\Programs\\nodejs;%PATH%"
)
where node >nul 2>&1
if !errorlevel! neq 0 (
    echo [!] Node.js is not installed on this PC.
    echo.
    echo To run Komas Kroma Studio locally, please install Node.js LTS ^(v20 or newer^):
    echo   https://nodejs.org/
    echo.
    set /p OPEN_NODE="Open the Node.js download page in your browser now? (Y/N): "
    if /i "!OPEN_NODE!"=="Y" start "" "https://nodejs.org/"
    echo.
    echo After installing Node.js, close this window and double-click this file again.
    pause
    exit /b 1
)

for /f "tokens=*" %%v in ('node -v') do set "NODE_VER=%%v"
echo [OK] Node.js detected: !NODE_VER!

:: 3. Check for npm.cmd
where npm.cmd >nul 2>&1
if !errorlevel! neq 0 (
    echo [!] npm.cmd was not found in PATH. Reinstall Node.js LTS from https://nodejs.org/
    pause
    exit /b 1
)

:: 4. Install dependencies on first launch (or if tsx binary is missing)
if not exist "node_modules\\.bin\\tsx.cmd" (
    echo.
    echo [1/3] Installing required packages ^(first run only, please wait^)...
    call npm.cmd install
    if !errorlevel! neq 0 (
        echo.
        echo [!] Standard npm install hit a dependency conflict. Retrying with --legacy-peer-deps...
        call npm.cmd install --legacy-peer-deps
        if !errorlevel! neq 0 (
            echo.
            echo [!] npm install failed. Check your internet connection and try again.
            pause
            exit /b 1
        )
    )
) else (
    echo [OK] Dependencies already installed ^(tsx ready^).
)

:: 5. Create .env from .env.example if missing
if not exist ".env" (
    if exist ".env.example" (
        copy ".env.example" ".env" >nul
        echo [OK] Created .env file from .env.example.
        echo      ^(Optional: open .env in Notepad to add GEMINI_API_KEY for 1K/2K/4K AI images.^)
    )
)

:: 6. Choose free port (default 5001, auto-fallback to 5002/5003 if busy)
set "APP_PORT=5001"
netstat -ano 2>nul | findstr /R /C:":5001 .*LISTENING" >nul 2>&1
if !errorlevel! equ 0 (
    echo [!] Port 5001 is already used by another app. Switching to port 5002...
    set "APP_PORT=5002"
    netstat -ano 2>nul | findstr /R /C:":5002 .*LISTENING" >nul 2>&1
    if !errorlevel! equ 0 (
        echo [!] Port 5002 is also busy. Switching to port 5003...
        set "APP_PORT=5003"
    )
)
set "PORT=!APP_PORT!"

:: 7. Open browser after short delay, then start local server
echo.
echo [2/3] Launching browser at http://localhost:!APP_PORT! ...
start "" cmd /c "timeout /t 3 /nobreak >nul && start "" http://localhost:!APP_PORT!"

echo [3/3] Starting Komas Kroma Studio server on port !APP_PORT!...
echo       Keep this window open while using the app. Press Ctrl+C to stop.
echo.
call npm.cmd run dev

if !errorlevel! neq 0 (
    echo.
    echo [!] Server stopped with an error. Check the output above for details.
    pause
)
endlocal
`;

export const WINDOWS_STOP_5002_BAT = `@echo off
setlocal enabledelayedexpansion
set "TARGET_PORT=5002"
if not "%~1"=="" set "TARGET_PORT=%~1"

title Komas Kroma Studio - Stop Server ^(Port %TARGET_PORT%^)
cd /d "%~dp0"

echo ============================================================
echo   Komas Kroma Studio - Stop ^& Turn Off Server ^(Port %TARGET_PORT%^)
echo ============================================================
echo.

echo [*] Checking for active server on port %TARGET_PORT%...
set "FOUND=0"
set "KILLED_PIDS= "

for /f "tokens=5" %%P in ('netstat -ano -p tcp 2^>nul ^| findstr /R /C:":%TARGET_PORT% .*LISTENING"') do (
    set "PID=%%P"
    if not "!PID!"=="" if not "!PID!"=="0" (
        echo !KILLED_PIDS! | findstr /C:" !PID! " >nul 2>&1
        if !errorlevel! neq 0 (
            set "FOUND=1"
            set "KILLED_PIDS=!KILLED_PIDS!!PID! "
            echo [!] Found process PID !PID! listening on port %TARGET_PORT%:
            tasklist /FI "PID eq !PID!" /FO TABLE /NH 2>nul
            echo [*] Stopping PID !PID! and its child processes...
            taskkill /PID !PID! /T /F >nul 2>&1
            if !errorlevel! equ 0 (
                echo [OK] Stopped PID !PID!.
            ) else (
                echo [!] Could not stop PID !PID!. Try right-clicking and "Run as administrator".
            )
            echo.
        )
    )
)

if "!FOUND!"=="0" (
    echo [OK] No server is currently listening on port %TARGET_PORT%.
    echo      Port %TARGET_PORT% is already OFF and free.
) else (
    timeout /t 1 /nobreak >nul
    netstat -ano -p tcp 2>nul | findstr /R /C:":%TARGET_PORT% .*LISTENING" >nul 2>&1
    if !errorlevel! equ 0 (
        echo [!] Port %TARGET_PORT% is still in use.
        echo     Right-click this file and choose "Run as administrator".
    ) else (
        echo [OK] Port %TARGET_PORT% server is now completely OFF and free.
    )
)

echo.
if /i not "%~2"=="--nopause" if /i not "%~1"=="--nopause" pause
endlocal
`;

export function downloadWindowsBat(): void {
  const crlf = WINDOWS_BAT_LAUNCHER.replace(/\r?\n/g, '\r\n');
  const blob = new Blob([crlf], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'launch-kroma-studio.bat';
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadStopServer5002Bat(): void {
  const crlf = WINDOWS_STOP_5002_BAT.replace(/\r?\n/g, '\r\n');
  const blob = new Blob([crlf], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'stop-server-5002.bat';
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadCookbookHtml(): void {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Komas Kroma Studio — Local PC Setup Cookbook &amp; Launcher Guide</title>
  <style>
    :root { --bg:#050c14; --surface:#0b1520; --surface-2:#102030; --border:#1e3a4c; --text:#f8fafc; --muted:#94a3b8; --accent:#00a651; --gold:#f59e0b; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; background:var(--bg); color:var(--text); line-height:1.6; }
    .ribbon { height:4px; background:linear-gradient(90deg,#00a651,#0054a6,#f59e0b,#fde047); }
    .container { max-width:920px; margin:0 auto; padding:40px 24px 64px; }
    header { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:16px; padding-bottom:20px; border-bottom:1px solid var(--border); margin-bottom:28px; }
    .brand { font-size:1.125rem; font-weight:700; }
    .btn { display:inline-flex; align-items:center; gap:8px; padding:10px 16px; border-radius:8px; font-size:0.875rem; font-weight:600; text-decoration:none; border:1px solid var(--border); background:var(--surface); color:var(--text); cursor:pointer; }
    .btn-primary { background:linear-gradient(135deg,#00a651,#0054a6,#d97706); border-color:rgba(251,191,36,0.4); color:#fff; }
    h1 { font-size:2rem; line-height:1.2; margin:0 0 10px; }
    .lead { color:var(--muted); margin:0 0 24px; }
    .card { padding:20px; border-radius:12px; border:1px solid var(--border); background:var(--surface); margin-bottom:16px; }
    .card h2 { font-size:1rem; margin:0 0 8px; }
    .card p, .card li { font-size:0.9rem; color:var(--muted); }
    pre { margin:10px 0 0; padding:12px 14px; border-radius:8px; border:1px solid var(--border); background:var(--bg); color:#e2e8f0; font-family:ui-monospace,monospace; font-size:0.82rem; overflow-x:auto; }
  </style>
</head>
<body>
  <div class="ribbon"></div>
  <div class="container">
    <header>
      <div class="brand">Komas Kroma Studio · Agentic by Komas Putra Nilai</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button class="btn" type="button" onclick="downloadBat()">Download launch-kroma-studio.bat</button>
        <button class="btn" type="button" onclick="downloadStop5002Bat()">Download stop-server-5002.bat</button>
        <a class="btn btn-primary" href="http://localhost:5001" target="_blank" rel="noopener noreferrer">Open Local App (:5001)</a>
      </div>
    </header>
    <h1>Local PC Launch Cookbook</h1>
    <p class="lead">Follow these steps to install prerequisites and run Komas Kroma Studio locally on any Windows, macOS, or Linux computer.</p>
    <div class="card">
      <h2>What Needs to Be Installed</h2>
      <ul>
        <li><strong>Node.js LTS (v20 or newer)</strong> from <a href="https://nodejs.org/" target="_blank" rel="noopener noreferrer" style="color:#60a5fa;">nodejs.org</a> (includes npm). Reopen terminals afterward if already open.</li>
        <li><strong>Modern Browser</strong> (Chrome, Edge, Firefox, or Brave) for QR rendering and webcam scanning.</li>
        <li><strong>Optional Gemini API Key</strong> in <code>.env</code> for 1K/2K/4K AI image generation. QR tools work 100% offline with zero key.</li>
      </ul>
    </div>
    <div class="card">
      <h2>01. Extract Into Its Own Clean Folder</h2>
      <p>Put Komas Kroma Studio in its own dedicated folder (for example <code>C:\\Apps\\KomasKromaStudio</code>). Never extract on top of another existing project folder. Keep <code>launch-kroma-studio.bat</code> next to <code>package.json</code> and <code>server.ts</code>, then double-click it.</p>
    </div>
    <div class="card">
      <h2>02. Automatic Setup &amp; Launch</h2>
      <p>On first launch, the script detects Node.js, installs packages (with automatic <code>--legacy-peer-deps</code> fallback if needed), creates <code>.env</code>, chooses a free port (5001 or 5002), and opens your browser.</p>
      <pre>npm.cmd install --legacy-peer-deps\\nnpm.cmd run dev</pre>
    </div>
    <div class="card">
      <h2>03. Optional AI Endpoints &amp; Public Domain (.env)</h2>
      <p>Open <code>.env</code> in Notepad to configure Gemini, OpenAI-compatible, Hugging Face, or custom AI endpoints (with automatic failover) plus an optional public domain for <code>/r/slug</code> links:</p>
      <pre>APP_URL="http://localhost:5001"\\nPORT=5001\\n# PUBLIC_SHORTLINK_BASE_URL="https://komas.my"\\nGEMINI_API_KEY="YOUR_PAID_GEMINI_API_KEY"</pre>
    </div>
    <div class="card">
      <h2>04. Settings, Short Links, Backups &amp; Updates</h2>
      <ul>
        <li><strong>Settings Page:</strong> Customize App Name, Logo, and <code>.ico</code>; manage editable <code>/r/slug</code> links &amp; click/unique-user analytics (<code>data/short-links.json</code>); and Export/Import JSON Backups.</li>
        <li><strong>Get Latest Updates:</strong> Push/export changes from AI Studio first, then click <strong>Settings &rarr; Pull Latest Update</strong> (for Git/VS Code), run <code>git pull --ff-only &amp;&amp; npm.cmd install --legacy-peer-deps</code>, or extract the updated ZIP keeping <code>.env</code> and <code>data/</code>.</li>
      </ul>
    </div>
    <div class="card">
      <h2>05. PowerShell &amp; Troubleshooting Fixes</h2>
      <ul>
        <li><strong>PowerShell blocks <code>npm.ps1</code>:</strong> Run <code>npm.cmd</code> instead of <code>npm</code>, use Command Prompt (<code>cmd</code>), or run <code>Set-ExecutionPolicy -Scope CurrentUser RemoteSigned</code> once.</li>
        <li><strong>PowerShell says <code>npm is not recognized</code>:</strong> Close and reopen PowerShell, or refresh PATH in place:</li>
      </ul>
      <pre>$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")\\nnpm.cmd install --legacy-peer-deps</pre>
    </div>
  </div>
  <script>
    const BAT = ${JSON.stringify(WINDOWS_BAT_LAUNCHER)};
    const STOP_5002_BAT = ${JSON.stringify(WINDOWS_STOP_5002_BAT)};
    function downloadBat() {
      const blob = new Blob([BAT.replace(/\\r?\\n/g, '\\r\\n')], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'launch-kroma-studio.bat';
      a.click();
      URL.revokeObjectURL(url);
    }
    function downloadStop5002Bat() {
      const blob = new Blob([STOP_5002_BAT.replace(/\\r?\\n/g, '\\r\\n')], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'stop-server-5002.bat';
      a.click();
      URL.revokeObjectURL(url);
    }
  </script>
</body>
</html>`;
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Kroma-Studio-Cookbook.html';
  a.click();
  URL.revokeObjectURL(url);
}
