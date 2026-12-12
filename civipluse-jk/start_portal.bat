@echo off
title CivicPulse J&K - Road Risk & Early Warning Portal
echo Starting CivicPulse J&K Server (No Cache Mode)...
cd /d "%~dp0"
python -B server.py --open
if errorlevel 1 (
  echo.
  echo Failed to start server. Make sure Python 3.8+ is installed and on PATH.
  pause
)
