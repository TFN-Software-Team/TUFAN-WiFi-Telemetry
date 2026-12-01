@echo off
REM TUFAN Wi-Fi telemetri - Windows'ta cift tikla calistir.
REM Asil is wifi_baslat.ps1 dosyasinda; bu dosya PowerShell'in betik
REM engelini yalniz bu calistirma icin asar (sistem ayarini degistirmez).
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0wifi_baslat.ps1" %*
if errorlevel 1 pause
