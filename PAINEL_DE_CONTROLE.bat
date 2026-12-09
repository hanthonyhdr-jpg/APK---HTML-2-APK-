@echo off
setlocal
title HeroJuvicks Studio - Painel de Controle
if defined WEBTOAPK_ROOT ( set "ROOT=%WEBTOAPK_ROOT%" ) else ( set "ROOT=%~dp0" )
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
set "SETUP=%ROOT%\setup"
set "SCRIPTS=%SETUP%\scripts"

:MENU
cd /d "%ROOT%"
cls
echo ==========================================================
echo    HEROJUVICKS WEBTOAPK STUDIO - PAINEL DE CONTROLE
echo    Pasta: %ROOT%
echo ==========================================================
echo  [1] Instalar / reparar ambiente (Assistente Interativo)
echo  [2] Abrir Interface Desktop (PyQt6) ou Web
echo  [3] Iniciar servidor Web na bandeja (http://localhost:7777)
echo  [4] Compilar HTML em APK (CLI)
echo  [5] Testar APK no emulador Android
echo  [6] Verificar ambiente (Diagnostico)
echo  [7] Abrir Guia de Instalacao Interativo (HTML)
echo  [8] Abrir pasta APKpronto
echo  [9] Finalizar todos os servicos e processos
echo  [0] Sair
echo ==========================================================
set /p OPCAO= Escolha: 

if "%OPCAO%"=="1" goto INSTALAR
if "%OPCAO%"=="2" goto DESKTOP
if "%OPCAO%"=="3" goto WEB
if "%OPCAO%"=="4" goto BUILD
if "%OPCAO%"=="5" goto EMULADOR
if "%OPCAO%"=="6" goto VERIFICAR
if "%OPCAO%"=="7" goto GUIA
if "%OPCAO%"=="8" goto APKS
if "%OPCAO%"=="9" goto FINALIZAR
if "%OPCAO%"=="0" exit /b
goto MENU

:INSTALAR
cls
call "%ROOT%\INSTALAR.bat"
goto MENU

:DESKTOP
cls
if exist "%ROOT%\ABRIR_JANELA.bat" (
    call "%ROOT%\ABRIR_JANELA.bat"
) else (
    echo [ERRO] ABRIR_JANELA.bat nao encontrado.
    pause
)
goto MENU

:WEB
cls
if exist "%SCRIPTS%\run_tray.vbs" (
    start "" wscript //nologo "%SCRIPTS%\run_tray.vbs"
    echo Interface web iniciada na bandeja do sistema.
    echo Abra http://localhost:7777 se o navegador nao abrir sozinho.
) else if exist "%SCRIPTS%\INICIAR_WEB.bat" (
    call "%SCRIPTS%\INICIAR_WEB.bat"
) else (
    echo [ERRO] Arquivos de inicializacao nao encontrados.
)
pause
goto MENU

:BUILD
cls
if exist "%SCRIPTS%\BUILD_CLI.bat" (
    call "%SCRIPTS%\BUILD_CLI.bat"
) else (
    echo [ERRO] BUILD_CLI.bat nao encontrado.
    pause
)
goto MENU

:EMULADOR
cls
if exist "%SCRIPTS%\TESTE_APK_EMULADOR.bat" (
    call "%SCRIPTS%\TESTE_APK_EMULADOR.bat"
) else (
    echo [ERRO] TESTE_APK_EMULADOR.bat nao encontrado.
    pause
)
goto MENU

:VERIFICAR
cls
if exist "%SETUP%\VERIFICAR_AMBIENTE.bat" (
    call "%SETUP%\VERIFICAR_AMBIENTE.bat"
) else (
    echo [ERRO] VERIFICAR_AMBIENTE.bat nao encontrado.
    pause
)
goto MENU

:GUIA
cls
if exist "%ROOT%\LEIA-ME_INSTALACAO.html" (
    start "" "%ROOT%\LEIA-ME_INSTALACAO.html"
) else if exist "%ROOT%\docs\GUIA_INSTALACAO.html" (
    start "" "%ROOT%\docs\GUIA_INSTALACAO.html"
) else (
    echo [ERRO] Guia de instalacao nao encontrado.
    pause
)
goto MENU

:APKS
if not exist "%ROOT%\APKpronto" mkdir "%ROOT%\APKpronto" >nul 2>&1
explorer "%ROOT%\APKpronto"
goto MENU

:FINALIZAR
cls
if exist "%SCRIPTS%\FINALIZAR_TUDO.bat" (
    call "%SCRIPTS%\FINALIZAR_TUDO.bat"
) else (
    echo [ERRO] FINALIZAR_TUDO.bat nao encontrado.
    pause
)
goto MENU
