@echo off
setlocal
title HeroJuvicks WebToAPK - Assistente de Instalacao
set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
set "WEB_SERVER=%ROOT%\setup\SERVIDOR_INSTALADOR.ps1"
set "GUI_SCRIPT=%ROOT%\setup\INSTALADOR_GUI.ps1"
set "CLI_SCRIPT=%ROOT%\setup\INSTALADOR_INTERATIVO.ps1"

rem Padrao (sem argumentos): inicia o micro-servidor nativo Windows e abre docs\GUIA_INSTALACAO.html
rem no navegador, permitindo instalar cada item selecionado com 1 clique direto pelo HTML!
if "%~1"=="" (
    if exist "%WEB_SERVER%" (
        where pwsh >nul 2>&1
        if not errorlevel 1 (
            start "" pwsh -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%WEB_SERVER%"
        ) else (
            start "" powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%WEB_SERVER%"
        )
        exit /b 0
    )
)

if /i "%~1"=="--gui" (
    if exist "%GUI_SCRIPT%" (
        where pwsh >nul 2>&1
        if not errorlevel 1 (
            start "" pwsh -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%GUI_SCRIPT%"
        ) else (
            start "" powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%GUI_SCRIPT%"
        )
        exit /b 0
    )
)

if /i "%~1"=="--cli" shift

if not exist "%CLI_SCRIPT%" (
    echo [ERRO] Instalador nao encontrado em:
    echo   %CLI_SCRIPT%
    pause
    exit /b 1
)

where pwsh >nul 2>&1
if not errorlevel 1 (
    pwsh -NoProfile -ExecutionPolicy Bypass -File "%CLI_SCRIPT%" %*
) else (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%CLI_SCRIPT%" %*
)
set "CODE=%ERRORLEVEL%"
if not "%CODE%"=="0" (
    echo.
    echo [ERRO] O instalador encerrou com codigo %CODE%.
    pause
)
exit /b %CODE%
