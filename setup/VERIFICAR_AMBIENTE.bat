@echo off
setlocal
set "SCRIPT=%~dp0VERIFICAR_AMBIENTE.ps1"
if not exist "%SCRIPT%" (
    echo [ERRO] VERIFICAR_AMBIENTE.ps1 nao encontrado.
    pause
    exit /b 1
)
where pwsh >nul 2>&1
if not errorlevel 1 (
    pwsh -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT%" %*
) else (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT%" %*
)
echo.
pause
exit /b %ERRORLEVEL%
