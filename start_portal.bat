@echo off
title CivicPulse J&K - Road Risk & Early Warning Portal
echo Starting CivicPulse J&K Server (No Cache Mode)...
cd /d "%~dp0"
if exist "..\.venv\Scripts\python.exe" (
  echo Using virtual environment: ..\.venv\Scripts\python.exe
  "..\.venv\Scripts\python.exe" -B server.py --open
) else (
  python -B server.py --open
)
if errorlevel 1 (
  echo.
  echo Failed to start server. Make sure Python 3.9+ and dependencies are installed.
  pause
)
