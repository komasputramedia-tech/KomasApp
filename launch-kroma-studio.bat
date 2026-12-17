@echo off
setlocal enabledelayedexpansion
title Kroma Studio - Local PC Launcher
cd /d "%~dp0"

echo ============================================================
echo   Kroma Studio - Local PC Launcher
echo ============================================================
echo.

:: 1. Verify launcher is inside a clean Kroma Studio folder
if not exist "package.json" (
    echo [!] package.json was not found in this folder:
    echo     %cd%
    echo.
    echo Put launch-kroma-studio.bat inside the extracted Kroma Studio folder
    echo ^(next to package.json and server.ts^), in its own separate folder.
    pause
    exit /b 1
)
if not exist "server.ts" (
    echo [!] server.ts was not found in this folder.
    echo     Make sure you extracted the full Kroma Studio project into a clean folder.
    pause
    exit /b 1
)

:: 2. Locate Node.js (and auto-add default Windows install folders to PATH if needed)
where node >nul 2>&1
if !errorlevel! neq 0 (
    if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
)
where node >nul 2>&1
if !errorlevel! neq 0 (
    if exist "%LocalAppData%\Programs\nodejs\node.exe" set "PATH=%LocalAppData%\Programs\nodejs;%PATH%"
)
where node >nul 2>&1
if !errorlevel! neq 0 (
    echo [!] Node.js is not installed on this PC.
    echo.
    echo To run Kroma Studio locally, please install Node.js LTS ^(v20 or newer^):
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
if not exist "node_modules\.bin\tsx.cmd" (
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

echo [3/3] Starting Kroma Studio server on port !APP_PORT!...
echo       Keep this window open while using the app. Press Ctrl+C to stop.
echo.
call npm.cmd run dev

if !errorlevel! neq 0 (
    echo.
    echo [!] Server stopped with an error. Check the output above for details.
    pause
)
endlocal
