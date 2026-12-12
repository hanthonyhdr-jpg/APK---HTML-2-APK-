@echo off
setlocal enabledelayedexpansion
for %%i in ("%~dp0..\..") do set "ROOT=%%~fi"
set "SDK=%ANDROID_HOME%"
if "%SDK%"=="" set "SDK=%LOCALAPPDATA%\Android\Sdk"
set "ADB=%SDK%\platform-tools\adb.exe"
set "EMULATOR=%SDK%\emulator\emulator.exe"
set "AAPT=%SDK%\build-tools\34.0.0\aapt.exe"
if not exist "%AAPT%" (
    for /d %%b in ("%SDK%\build-tools\*") do (
        if not exist "!AAPT!" set "AAPT=%%b\aapt.exe"
    )
)
set "AVD="
for /f "delims=" %%a in ('"%EMULATOR%" -list-avds 2^>nul') do (
    if not defined AVD set "AVD=%%a"
    if /i "%%a"=="HeroJuvicks_API34" set "AVD=%%a"
)
set "SILENT="
if /i "%~1"=="--silent" (
    set "SILENT=1"
    set "APK="
) else if /i "%~2"=="--silent" (
    set "SILENT=1"
    set "APK=%~1"
) else (
    set "APK=%~1"
)

if not defined AVD (
    echo [ERRO] Nenhum AVD encontrado. Rode INSTALAR.bat para criar o HeroJuvicks_API34.
    if not defined SILENT pause
    exit /b 1
)
rem Usa sempre o JDK 17 instalado mais recente (ignora JAVA_HOME antigo).
set "JDK17="
for /d %%j in ("C:\Program Files\Eclipse Adoptium\jdk-17*") do if exist "%%~j\bin\java.exe" set "JDK17=%%~j"
if defined JDK17 set "JAVA_HOME=%JDK17%"
if defined JAVA_HOME set "PATH=%JAVA_HOME%\bin;%PATH%"

if not exist "%ADB%" (
    echo [ERRO] adb nao encontrado em %ADB%
    if not defined SILENT pause
    exit /b 1
)
if not exist "%EMULATOR%" (
    echo [ERRO] emulator nao encontrado em %EMULATOR%
    if not defined SILENT pause
    exit /b 1
)

if "%APK%"=="" (
    for /f "delims=" %%f in ('dir /b /o-d "%ROOT%\APKpronto\*.apk" 2^>nul') do (
        if not defined APK set "APK=%ROOT%\APKpronto\%%f"
    )
)
if not defined APK (
    echo [ERRO] Nenhum APK encontrado em %ROOT%\APKpronto
    if not defined SILENT pause
    exit /b 1
)

echo ===================================================
echo   TESTE NO EMULADOR
echo   AVD:  %AVD%
echo   APK:  %APK%
echo ===================================================
echo.

"%ADB%" devices | findstr /r /c:"emulator-.*device" >nul
if errorlevel 1 (
    echo Iniciando emulador %AVD% ^(GPU hardware + Quick Boot^)...
    set "AVD_INI=%USERPROFILE%\.android\avd\%AVD%.avd\config.ini"
    if exist "!AVD_INI!" (
        powershell -NoProfile -Command "$p='!AVD_INI!'; $c=Get-Content $p; $c=$c -replace '^hw\.gpu\.enabled\s*=.*','hw.gpu.enabled = yes' -replace '^hw\.gpu\.mode\s*=.*','hw.gpu.mode = auto'; [System.IO.File]::WriteAllLines($p, $c)" >nul 2>&1
    )
    start "" /min "%EMULATOR%" -avd "%AVD%" -gpu auto -no-boot-anim
)
echo Aguardando o dispositivo...
set /a ESPERA=0
:WAITDEV
"%ADB%" devices | findstr /r /c:"emulator-.*device" >nul
if not errorlevel 1 goto DEVOK
set /a ESPERA+=1
if !ESPERA! GEQ 180 (
    echo [ERRO] Timeout aguardando o emulador iniciar.
    if not defined SILENT pause
    exit /b 1
)
ping -n 3 127.0.0.1 >nul
goto WAITDEV

:DEVOK
set /a TENT=0
:BOOT
for /f "delims=" %%b in ('"%ADB%" shell getprop sys.boot_completed 2^>nul') do set "BOOT=%%b"
if not "%BOOT%"=="1" (
    set /a TENT+=1
    if !TENT! GEQ 180 (
        echo [ERRO] Timeout aguardando o boot do emulador.
        if not defined SILENT pause
        exit /b 1
    )
    ping -n 3 127.0.0.1 >nul
    goto BOOT
)

echo Instalando APK...
"%ADB%" install -r "%APK%"
if errorlevel 1 (
    echo [ERRO] Falha ao instalar o APK.
    if not defined SILENT pause
    exit /b 1
)

if exist "%AAPT%" (
    "%AAPT%" dump badging "%APK%" > "%TEMP%\herojuvicks_badging.txt" 2>nul
    findstr /b "package:" "%TEMP%\herojuvicks_badging.txt" > "%TEMP%\herojuvicks_pkg.txt"
    for /f "usebackq tokens=2 delims='" %%p in ("%TEMP%\herojuvicks_pkg.txt") do set "PKG=%%p"
)
if defined PKG (
    echo Abrindo %PKG% ...
    "%ADB%" shell monkey -p %PKG% -c android.intent.category.LAUNCHER 1 >nul 2>&1
) else (
    echo APK instalado. Abra o aplicativo manualmente no emulador.
)

echo.
echo [OK] Teste concluido.
if not defined SILENT pause
exit /b 0
