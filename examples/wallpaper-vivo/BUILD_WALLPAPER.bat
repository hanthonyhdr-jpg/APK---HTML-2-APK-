@echo off
setlocal
title Wallpaper Vivo - Build (motor index_wallpaper)

for %%i in ("%~dp0..\..") do set "ROOT=%%~fi"
for %%i in ("%~dp0.") do set "INPUT=%%~fi"

set "ENGINE=%ROOT%\bundler\index_wallpaper.js"
set "OUTPUT=%ROOT%\examples\output_wallpaper"
set "WORKDIR=%ROOT%\workspace\build_wallpaper"

if not exist "%ENGINE%" (
    echo [ERRO] Motor novo nao encontrado: %ENGINE%
    pause
    exit /b 1
)

rem Usa sempre o JDK 17 instalado mais recente (ignora JAVA_HOME antigo).
set "JDK17="
for /d %%j in ("C:\Program Files\Eclipse Adoptium\jdk-17*") do if exist "%%~j\bin\java.exe" set "JDK17=%%~j"
if defined JDK17 set "JAVA_HOME=%JDK17%"
if defined JAVA_HOME set "PATH=%JAVA_HOME%\bin;%PATH%"
if not defined ANDROID_HOME if exist "%LOCALAPPDATA%\Android\Sdk" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
if defined ANDROID_HOME set "PATH=%ANDROID_HOME%\platform-tools;%ANDROID_HOME%\emulator;%PATH%"

where node >nul 2>&1
if errorlevel 1 (
    echo [ERRO] Node.js nao encontrado no PATH.
    pause
    exit /b 1
)

if not exist "%INPUT%\index.html" (
    echo [ERRO] index.html nao encontrado em: %INPUT%
    pause
    exit /b 1
)

if not exist "%OUTPUT%" mkdir "%OUTPUT%" >nul 2>&1
if not exist "%WORKDIR%" mkdir "%WORKDIR%" >nul 2>&1

echo ===================================================
echo   WALLPAPER VIVO - BUILD
echo   Motor:   index_wallpaper.js
echo   Entrada: %INPUT%
echo   Saida:   %OUTPUT%
echo ===================================================
echo.

node "%ENGINE%" --input "%INPUT%" --output "%OUTPUT%" --workdir "%WORKDIR%"
set "CODE=%ERRORLEVEL%"
echo.
if "%CODE%"=="0" (
    echo [OK] Build concluida. APK em: %OUTPUT%
) else (
    echo [FALHA] Codigo %CODE%. Veja as mensagens acima.
)
pause
exit /b %CODE%
