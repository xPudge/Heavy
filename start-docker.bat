@echo off
setlocal
cd /d "%~dp0"
set "PATH=%ProgramFiles%\Docker\Docker\resources\bin;%PATH%"
docker info >nul 2>&1
if not errorlevel 1 goto build
echo Starting Docker Desktop. Complete first-run setup if prompted.
start "" "%ProgramFiles%\Docker\Docker\Docker Desktop.exe"
for /l %%i in (1,1,60) do (
  timeout /t 3 /nobreak >nul
  docker info >nul 2>&1 && goto build
)
echo Docker is not ready. Check SVM Mode in BIOS and WSL 2 in Docker Desktop.
goto failed

:build
docker compose up --build -d --wait || goto failed
docker compose ps
curl.exe -fsS --retry 5 --retry-delay 2 --retry-connrefused "http://127.0.0.1:8080/api/plan?mood=3" >nul || goto failed
start "" "http://127.0.0.1:8080/"
exit /b 0

:failed
pause
exit /b 1
