@echo off
rem Zhol demo site: backend (history + proxy to /tutor) on :8100, then Vite on :5173.
rem The tutor service itself (make docker-run) is expected on http://localhost:8000.
cd /d "%~dp0"

set PY=python
where python >nul 2>nul || set PY=py
%PY% --version >nul 2>nul
if errorlevel 1 (
  echo [zhol] Python not found. Install Python 3.10+ and run this file again.
  pause
  exit /b 1
)
echo [zhol] backend: http://127.0.0.1:8100  (separate window)
start "zhol-backend" cmd /k %PY% backend\server.py

where node >nul 2>nul
if errorlevel 1 (
  echo [zhol] Node.js not found in PATH. Install Node.js 22 LTS and run this file again.
  pause
  exit /b 1
)
if not exist "node_modules" (
  echo [zhol] npm install, first run takes 1-2 min ...
  call npm install --no-audit --no-fund > install.log 2>&1
  if errorlevel 1 (
    type install.log
    echo [zhol] npm install failed
    pause
    exit /b 1
  )
)

echo [zhol] type check + build ...
call npm run build > build.log 2>&1
if errorlevel 1 (
  type build.log
  echo [zhol] BUILD FAILED, see above
  pause
  exit /b 1
)
echo [zhol] build OK
echo [zhol] site: http://localhost:5173/  (keep this window open)
call npm run dev -- --open > dev.log 2>&1
type dev.log
pause
