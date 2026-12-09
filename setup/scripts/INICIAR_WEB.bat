@echo off
setlocal
for %%i in ("%~dp0..\..") do set "ROOT=%%~fi"
set "PY=%ROOT%\backend\.venv\Scripts\python.exe"
set "WEBTOAPK_BUILD_TIMEOUT=1800"
rem Usa sempre o JDK 17 instalado mais recente (ignora JAVA_HOME antigo).
set "JDK17="
for /d %%j in ("C:\Program Files\Eclipse Adoptium\jdk-17*") do if exist "%%~j\bin\java.exe" set "JDK17=%%~j"
if defined JDK17 set "JAVA_HOME=%JDK17%"
if defined JAVA_HOME set "PATH=%JAVA_HOME%\bin;%PATH%"
if not defined ANDROID_HOME if exist "%LOCALAPPDATA%\Android\Sdk" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
if defined ANDROID_HOME set "PATH=%ANDROID_HOME%\platform-tools;%ANDROID_HOME%\emulator;%PATH%"

if not exist "%PY%" (
    echo [ERRO] Venv do backend nao encontrado:
    echo   %PY%
    echo Execute INSTALAR.bat na raiz do projeto primeiro.
    pause
    exit /b 1
)

if not exist "%ROOT%\INTERFACE PREMIUM\html2apk-premium.html" (
    echo [AVISO] INTERFACE PREMIUM\html2apk-premium.html nao encontrado.
    echo A pagina inicial mostrara um aviso. Rode o instalador completo.
    echo.
)

echo ===================================================
echo   HEROJUVICKS STUDIO - SERVIDOR WEB
echo   http://localhost:7777
echo   Feche esta janela para encerrar o servidor.
echo ===================================================
echo.

start "HeroJuvicks Web" /D "%ROOT%\backend" "%PY%" -m uvicorn main:app --host 0.0.0.0 --port 7777
ping -n 4 127.0.0.1 >nul
start "" "http://localhost:7777"
exit /b 0
