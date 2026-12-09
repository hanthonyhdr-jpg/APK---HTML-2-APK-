@echo off
setlocal
cd /d "%~dp0"

set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
set "PY_BACKEND=%ROOT%\backend\.venv\Scripts\python.exe"
set "PY_WINDOW=%ROOT%\.venv\Scripts\pythonw.exe"
set "HEALTH=http://127.0.0.1:7777/api/health"
set "LOG_DIR=%ROOT%\desktop\logs"

rem ----- Ambiente de build (mesmo padrao do painel/tray) -----
if not defined WEBTOAPK_BUILD_TIMEOUT set "WEBTOAPK_BUILD_TIMEOUT=1800"

rem JAVA_HOME pode apontar para um JDK removido/atualizado. Usa o JDK 17 mais recente.
set "JDK17="
for /d %%j in ("C:\Program Files\Eclipse Adoptium\jdk-17*") do if exist "%%~j\bin\java.exe" set "JDK17=%%~j"
if defined JDK17 set "JAVA_HOME=%JDK17%"
if not defined JAVA_HOME goto ERRO_JAVA
if not exist "%JAVA_HOME%\bin\java.exe" goto ERRO_JAVA
set "PATH=%JAVA_HOME%\bin;%PATH%"
if not defined ANDROID_HOME if exist "%LOCALAPPDATA%\Android\Sdk" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
if defined ANDROID_HOME set "PATH=%ANDROID_HOME%\platform-tools;%ANDROID_HOME%\emulator;%PATH%"

rem ----- O servidor ja esta rodando? -----
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-WebRequest -Uri '%HEALTH%' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; exit 1"
if not errorlevel 1 goto ABRIR_JANELA

rem ----- Porta 7777 ocupada = servidor ainda iniciando -----
powershell -NoProfile -ExecutionPolicy Bypass -Command "if (Get-NetTCPConnection -LocalPort 7777 -State Listen -ErrorAction SilentlyContinue) { exit 0 }; exit 1"
if not errorlevel 1 (
    echo Servidor ja esta iniciando na porta 7777...
    goto AGUARDAR_SERVIDOR
)

if not exist "%PY_BACKEND%" (
    echo [ERRO] Backend nao encontrado em:
    echo   %PY_BACKEND%
    echo Execute INSTALAR.bat primeiro.
    pause
    exit /b 1
)

if not exist "%LOG_DIR%" mkdir "%LOG_DIR%" >nul 2>&1

echo Iniciando o servidor HeroJuvicks...
wscript //nologo "%ROOT%\desktop\iniciar_servidor.vbs"
if errorlevel 1 (
    echo [ERRO] Nao foi possivel iniciar o servidor.
    echo Verifique se o backend esta instalado em backend\.venv.
    pause
    exit /b 1
)

echo Aguardando o servidor responder...
:AGUARDAR_SERVIDOR
powershell -NoProfile -ExecutionPolicy Bypass -Command "$limite = (Get-Date).AddSeconds(12); while ((Get-Date) -lt $limite) { try { $r = Invoke-WebRequest -Uri '%HEALTH%' -UseBasicParsing -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; Start-Sleep -Milliseconds 500 }; exit 1"
if errorlevel 1 echo [AVISO] O servidor ainda esta iniciando; a janela vai reconectar automaticamente.

:ABRIR_JANELA
if /i "%~1"=="--server-only" exit /b 0

if not exist "%PY_WINDOW%" (
    echo [ERRO] Janela PyQt nao encontrada:
    echo   %PY_WINDOW%
    echo Instale com: .venv\Scripts\python.exe -m pip install -r desktop\requirements.txt
    pause
    exit /b 1
)

if /i "%~1"=="--debug" goto EXECUTAR_DEBUG

wscript //nologo "%ROOT%\desktop\iniciar_janela.vbs"
if errorlevel 1 (
    echo [ERRO] Nao foi possivel abrir a janela PyQt.
    echo Verifique a instalacao em .venv e o arquivo desktop\herojuvicks_qt.py.
    pause
    exit /b 1
)
exit /b 0

:EXECUTAR_DEBUG
"%ROOT%\.venv\Scripts\python.exe" "%ROOT%\desktop\herojuvicks_qt.py"
exit /b

:ERRO_JAVA
echo [ERRO] JDK 17 nao encontrado. Instale o JDK 17 (Temurin) e tente novamente.
pause
exit /b 1
