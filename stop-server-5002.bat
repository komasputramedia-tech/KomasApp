@echo off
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
