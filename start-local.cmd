@echo off
setlocal
cd /d "%~dp0"
set "BUN_EXE=%TEMP%\myfinance-capstone-tools\node_modules\bun\bin\bun.exe"
if not exist "%BUN_EXE%" set "BUN_EXE=bun.exe"
"%BUN_EXE%" src/web/start.ts
if errorlevel 1 pause
