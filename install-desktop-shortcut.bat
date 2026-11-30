@echo off
REM Double-click to put "Lotto Tuner" and "Stop Lotto Tuner" shortcuts on your Desktop.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0create-desktop-shortcut.ps1" %*
pause
