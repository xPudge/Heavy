@echo off
setlocal
cd /d "%~dp0"
set "SERVICE=demo"
set "ADDR=127.0.0.1:8088"
set "GO=go"
if exist ".tools\go\bin\go.exe" set "GO=.tools\go\bin\go.exe"
echo Heavy demo: http://127.0.0.1:8088
"%GO%" run .
if errorlevel 1 pause
