@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Please install Node.js from nodejs.org & pause & exit /b 1)
node scripts\play.mjs || pause
