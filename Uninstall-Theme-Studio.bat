@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel%==0 (
  node "%~dp0tools\uninstall.mjs" %*
  pause
  exit /b 0
)

set "AGY_EXE=%LOCALAPPDATA%\Programs\Antigravity\Antigravity.exe"
if not exist "%AGY_EXE%" set "AGY_EXE=%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe"
if not exist "%AGY_EXE%" set "AGY_EXE=%ProgramFiles%\Antigravity\Antigravity.exe"
if exist "%AGY_EXE%" (
  set ELECTRON_RUN_AS_NODE=1
  "%AGY_EXE%" "%~dp0tools\uninstall.mjs" %*
  pause
  exit /b 0
)

echo 未找到 Node.js 或 Antigravity 运行时。
pause
