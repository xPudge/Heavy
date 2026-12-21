@echo off
setlocal
cd /d "%~dp0"
set "SERVICE=demo"
set "ADDR=127.0.0.1:8093"
set "AI_URL=https://opencode.ai/inference/go/openai/v1/chat/completions"
echo Heavy AI - http://127.0.0.1:8093/phone/
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-ai.ps1" %*
if errorlevel 1 pause
