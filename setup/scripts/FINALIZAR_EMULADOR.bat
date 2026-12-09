@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

title HeroJuvicks Studio - Finalizar Emulador

echo.
echo +==================================================+
echo ^|       HEROJUVICKS - FINALIZAR EMULADOR           ^|
echo +==================================================+
echo.
echo [*] Encerrando emulador Android imediatamente...

:: Encerramento forcado e instantaneo de toda a arvore de processos do emulador
taskkill /F /T /IM qemu-system-x86_64.exe >nul 2>&1
taskkill /F /T /IM emulator.exe >nul 2>&1
taskkill /F /T /IM crashpad_handler.exe >nul 2>&1

echo.
echo [OK] Emulador Android finalizado com sucesso!
echo.
echo Fechando em 2 segundos...
ping -n 3 127.0.0.1 >nul

endlocal
exit /b 0
