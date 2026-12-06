@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo 找不到 Node.js。请安装 Node.js 24 或更高版本。
  echo Node.js 24 or later is required.
  pause
  exit /b 1
)
if not exist "%~dp0dist\index.html" (
  echo 正在构建《暗区跑商市场》前端静态产物...
  call npm run build
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
node "%~dp0serve-local.mjs" %*
if errorlevel 1 (
  pause
  exit /b 1
)
