@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

title HeroJuvicks Studio - Finalizar Tudo

echo.
echo +==================================================+
echo ^|      HEROJUVICKS STUDIO - FINALIZAR TUDO         ^|
echo +==================================================+
echo.
echo [*] Encerrando todos os servicos e processos em segundo plano...
echo.

:: 1. Finaliza Emulador Android e QEMU imediatamente
echo [1/5] Encerrando Emulador Android...
taskkill /F /T /IM qemu-system-x86_64.exe >nul 2>&1
taskkill /F /T /IM emulator.exe >nul 2>&1
taskkill /F /T /IM crashpad_handler.exe >nul 2>&1
echo       [OK] Emulador encerrado.

:: 2. Finaliza a aplicacao de bandeja (PowerShell tray_app)
echo [2/5] Encerrando icone da bandeja do sistema...
powershell -NoProfile -Command "Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like '*tray_app.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1
echo       [OK] Bandeja finalizada.

:: 3. Libera a porta 7777 e fecha o servidor Web Uvicorn
echo [3/5] Encerrando Servidor Web (porta 7777)...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 7777 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }" >nul 2>&1
powershell -NoProfile -Command "Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like '*uvicorn main:app*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1
echo       [OK] Servidor Web encerrado e porta 7777 liberada.

:: 4. Finaliza processos Python residuais do backend
echo [4/5] Encerrando processos Python do backend...
for %%i in ("%~dp0..\..") do set "ROOT=%%~fi"
powershell -NoProfile -Command "Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.ExecutablePath -like '*backend\.venv*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1
echo       [OK] Processos Python encerrados.

:: 5. Finaliza o servidor ADB
echo [5/5] Encerrando servidor ADB...
taskkill /F /IM adb.exe >nul 2>&1
echo       [OK] Servidor ADB finalizado.

echo.
echo +==================================================+
echo ^|      TODOS OS SERVICOS FORAM FINALIZADOS!        ^|
echo +==================================================+
echo.
echo Fechando em 3 segundos...
ping -n 4 127.0.0.1 >nul

endlocal
exit /b 0
